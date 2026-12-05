import { type Youtube } from "../../models";
import { type AudioFormat } from "../../types/audio";
import { type SpotiOptions } from "../../types/configuration";
import { type RetryHandlers } from "../../types/promise";
import {
  type YoutubeDownloadMetadata,
  type YoutubeDownloadResult,
} from "../../types/youtube";
import { Audio } from "../../utils/audio";
import { cache } from "../../utils/cache";
import { isDebuggingEnabled } from "../../utils/console";
import {
  detectDownloadFormat,
  detectDownloadSize,
  detectDownloadType,
  getDownloadPath,
} from "../../utils/downloads";
import { Library } from "../../utils/library";
import { Progress } from "../../utils/progress";
import { retry } from "../../utils/promise";
import {
  getYoutubeMetadata,
  getYoutubeStream,
  searchYoutubeSongs,
} from "../../utils/ytdlp";
import { PolicyAdapter } from "../adapters";
import chalk from "chalk";
import { get } from "lodash-es";

const YOUTUBE_RATE_LIMIT = {
  limit: 5,
  interval: 1000,
  strict: true,
};

const YOUTUBE_RETRIES = 5;

const RETRYABLE_STATUS_CODES = [408, 429, 500, 502, 503, 504];

const RETRYABLE_NETWORK_CODES = [
  "EAI_AGAIN",
  "ECONNREFUSED",
  "ECONNRESET",
  "ENOTFOUND",
  "ETIMEDOUT",
  "UND_ERR_CONNECT_TIMEOUT",
];

export type YoutubeApiRequestMethod = <
  TResponse extends Record<string, unknown> | unknown[] = Record<
    string,
    unknown
  >,
  TData extends Record<string, unknown> = Record<string, unknown>,
  TOptions extends SpotiOptions = SpotiOptions,
>(
  data?: TData,
  options?: TOptions
) => TResponse;

export interface YoutubeApiOptions {}

class YoutubeApiService {
  options?: YoutubeApiOptions;

  // @ts-expect-error async initialization
  private api: Types.InnerTubeInstance;

  constructor(options?: YoutubeApiOptions) {
    this.options = options;
  }

  private cache = new Map<
    string,
    Promise<{ songs: Youtube.Search[]; videos: Youtube.Search[] }>
  >();

  async searchAll<TOptions extends SpotiOptions = SpotiOptions>(
    query: string,
    options?: TOptions,
    limit = 10
  ): Promise<{
    songs: Youtube.Search[];
    videos: Youtube.Search[];
  }> {
    if (this.cache.has(query)) return this.cache.get(query)!;

    this.cache.set(
      query,
      (async () => {
        const enabled = options?.cache ?? true;

        const cached = enabled
          ? cache.scope("queries").get<{
              songs: Youtube.Search[];
              videos: Youtube.Search[];
            }>(query)
          : undefined;

        if (cached) return cached;

        function groupByType(results: Youtube.Search[]): {
          songs: Youtube.Search[];
          videos: Youtube.Search[];
        } {
          const songs: Youtube.Search[] = [];
          const videos: Youtube.Search[] = [];

          for (const result of results) {
            const channel = (result.channel ?? result.uploader ?? "").trim();
            const topic = /\s-\sTopic$/i.test(channel);
            const track = !!result.track || !result.artists.length;
            const group = topic || track ? songs : videos;
            group.push(result);
          }

          return { songs, videos };
        }

        const results = await searchYoutubeSongs(query, options, limit);
        const grouped = groupByType(results);

        cache.scope("queries").set(query, grouped);

        return grouped;
      })()
    );

    return this.cache.get(query)!;
  }

  /**
   * Creates an `fetch` request policy adapter
   */
  private readonly policy = new PolicyAdapter({
    rateLimit: YOUTUBE_RATE_LIMIT,
  });

  async searchSongs<TOptions extends SpotiOptions = SpotiOptions>(
    query: string,
    options?: TOptions,
    limit = 10
  ): Promise<Youtube.Song[]> {
    const { songs } = await this.searchAll(query, options, limit);
    return songs;
  }

  async searchVideos<TOptions extends SpotiOptions = SpotiOptions>(
    query: string,
    options?: TOptions,
    limit = 10
  ): Promise<Youtube.Song[]> {
    const { videos } = await this.searchAll(query, options, limit);
    return videos;
  }
  async getMetadata<
    TOptions extends SpotiOptions & { format?: AudioFormat } = SpotiOptions,
  >(
    title: string,
    song: Youtube.Song,
    options?: TOptions
  ): Promise<YoutubeDownloadMetadata> {
    const metadata = await getYoutubeMetadata(song.id, options);
    const url = metadata.original_url;
    const target = options?.format ?? Audio.DEFAULT_FORMAT;
    const input = getDownloadPath(title, metadata, undefined, true);
    const output = getDownloadPath(title, metadata, target);
    return { title, song, url, metadata, input, output };
  }

  async downloadSong<
    TOptions extends SpotiOptions & { format?: AudioFormat } = SpotiOptions,
  >(
    meta: YoutubeDownloadMetadata,
    options?: TOptions
  ): Promise<YoutubeDownloadResult> {
    const { title, url, input, output, metadata } = meta;

    const progress = new Progress({
      label: title,
      total: 0,
      color: chalk.gray,
    });

    const stream = async (
      path: string,
      metadata: Youtube.Metadata
    ): Promise<void> => {
      const type = detectDownloadType(metadata);
      const format = detectDownloadFormat(type, metadata);
      const size = detectDownloadSize(type, metadata);
      const target = await Library.new(path, size, format);

      let update: ((amount?: number) => void) | undefined;

      if (type === "audio") {
        progress.total = size;
        update = (amount = 1) => progress.update(amount);
      }

      try {
        const { stream, done } = await getYoutubeStream(url, options);
        target.write(stream, update);
        await done;
      } catch (error) {
        target.clean(true);
        throw error;
      }
    };

    const download = async (): Promise<YoutubeDownloadResult> => {
      const { duration, size } = input;

      const ready = {
        output: await Library.ready(output.path, { duration, size }),
        input: await Library.ready(input.path, { duration, size }),
      };

      progress.total = size;

      // Skip when output or input exists
      if (ready.output || ready.input) {
        return { input, output };
      }

      await stream(input.path, metadata);

      return { input, output };
    };

    try {
      const result = await retry(
        download,
        YOUTUBE_RETRIES,
        this.wait,
        this.retry("download", meta, options)
      );

      return result;
    } catch (e) {
      const error = e as Error;
      throw error;
    } finally {
      progress.remove();
    }
  }

  private wait(attempt: number): number {
    return Math.min(1000 * 2 ** (attempt - 1), 30000);
  }

  private retry<TOptions extends SpotiOptions>(
    request: string,
    data?: unknown,
    _options?: TOptions
  ): RetryHandlers {
    const status = (
      error?: Error
    ): { code: number; message: string; retryable: boolean } => {
      if (error) {
        const { stack } = error;
        const info = get(error, "info");
        const code = get(info, "response.status", -1);
        // prettier-ignore
        const cause = get(error, "cause.code", get(error, "code")) as string | undefined;
        const type = get(info, "error_type");

        const message = chalk.dim(
          info ? `${stack}\n${JSON.stringify(info)}` : stack
        );

        switch (true) {
          case error instanceof SyntaxError: {
            return {
              code: 400,
              message: chalk.red(`400 Bad Request\n${message}`),
              retryable: false,
            };
          }
          default:
            return {
              code,
              message: chalk.red(`${code} Error\n${message}`),
              retryable:
                RETRYABLE_STATUS_CODES.includes(code) ||
                RETRYABLE_NETWORK_CODES.includes(cause ?? "") ||
                type === "FETCH_FAILED",
            };
        }
      }

      return { code: 200, message: chalk.green("200 OK"), retryable: false };
    };

    return {
      before: () => {
        if (isDebuggingEnabled("youtube")) {
          console.log("");
          console.log(chalk.bold.dim("Request"));
          console.log(chalk.magenta("GET"), chalk.cyan(request));
          console.log(data);
        }
      },
      after: ({ error }) => {
        const { message, retryable } = status(error);

        if (isDebuggingEnabled("youtube")) {
          console.log("");
          console.log(chalk.bold.dim("Response"));
          console.log(chalk.magenta.dim("GET"), chalk.cyan.dim(request));
          console.log(data);
          console.log(message);
        }

        return retryable;
      },
    };
  }
}

export const YoutubeApi = new YoutubeApiService();
