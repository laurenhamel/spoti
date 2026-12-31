import { type Discogs, type Lastfm, type Musicbrainz } from "../models";
import { invokePlugins } from "../plugins";
import {
  type ApiGenre,
  type ApiGenreSelection,
  type ApiResult,
  type ApiModel,
} from "../types/api";
import { AudioFormat } from "../types/audio";
import { type SpotiOptions } from "../types/configuration";
import { type DownloadTarget, type DownloadResult } from "../types/download";
import { type TaggingResult } from "../types/tag";
import { createLabel, isDebuggingEnabled } from "../utils/console";
import { Library } from "../utils/library";
import { runSync } from "../utils/process";
import { pool } from "../utils/promise";
import { API_DEFAULTS, API_ENDPOINT, startApi } from "./api";
import { cache } from "./cache";
import { getConfigurationKey } from "./configuration";
import { getDiscogsGenres } from "./discogs";
import { mergeAndConcat } from "./helpers";
import { Performance } from "./performance";
import { Progress } from "./progress";
import chalk from "chalk";
import {
  compact,
  castArray,
  includes,
  isBoolean,
  map,
  merge,
  trimEnd,
  trimStart,
  defaultTo,
  uniq,
  upperFirst,
} from "lodash-es";
import fetch from "node-fetch";
import { type Tags, TagConstants } from "node-id3";
import { readFile } from "node:fs/promises";
import { platform } from "node:os";
import { basename, extname } from "node:path";
import qs from "qs";

export const DEFAULT_GENRE_DELIMITER = ";";

export const DEFAULT_MUSICBRAINZ_GENRE_THRESHOLD = 3;

async function generateImageTag(
  url: string,
  description = "Front Cover"
): Promise<Tags["image"]> {
  try {
    const image = await fetch(url);
    const buffer = Buffer.from(await image.arrayBuffer());

    return {
      description,
      mime: image.headers.get("Content-Type") ?? "image/jpeg",
      type: { id: TagConstants.AttachedPicture.PictureType.FRONT_COVER },
      imageBuffer: buffer,
    };
  } catch (_) {
    // Image cannot be added to track ID3 tags
  }
}

export function capitalizeGenre(value: string): string {
  const capitalizeAfter = (value: string, separator: string): string => {
    return value.trim().split(separator).map(upperFirst).join(separator);
  };

  const capitalizeWhere = (value: string, ...separators: string[]): string => {
    return separators.reduce(
      (value, separator) => capitalizeAfter(value, separator),
      value
    );
  };

  return capitalizeWhere(value, " ", "&", "-");
}

export function parseGenres(
  genres?: string | string[],
  delimiter: string = DEFAULT_GENRE_DELIMITER
): string[] {
  return uniq(
    compact(castArray(genres)).flatMap((genre) =>
      uniq(genre.split(delimiter).map(capitalizeGenre))
    )
  );
}

export function parseMusicbrainzGenres(
  musicbrainz?: Musicbrainz.Recording,
  delimiter: string = DEFAULT_GENRE_DELIMITER
): string[] {
  const enabled = defaultTo<boolean>(
    getConfigurationKey("musicbrainz.enabled"),
    true
  );

  if (!enabled) return [];

  const threshold = defaultTo<number>(
    getConfigurationKey("musicbrainz.genreThreshold"),
    DEFAULT_MUSICBRAINZ_GENRE_THRESHOLD
  );

  const recording = musicbrainz?.genres ?? [];
  const artist = musicbrainz?.["artist-credit"][0]?.artist?.genres ?? [];

  const filterThreshold = (genre: Musicbrainz.Genre): boolean => {
    return genre.count >= threshold;
  };

  return [
    ...parseGenres(map(recording.filter(filterThreshold), "name"), delimiter),
    ...parseGenres(map(artist.filter(filterThreshold), "name"), delimiter),
  ];
}

export function parseDiscogsGenres(
  discogs?: Discogs.Release,
  delimiter: string = DEFAULT_GENRE_DELIMITER
): string[] {
  const enabled = defaultTo<boolean>(
    getConfigurationKey("discogs.enabled"),
    true
  );

  if (!enabled) return [];

  const genres = discogs?.genre ?? [];
  const styles = discogs?.style ?? [];
  const qualified = getDiscogsGenres(genres, styles);

  return [...parseGenres(qualified, delimiter)];
}

export function parseLastfmGenres(
  lastfm?: Lastfm.Track,
  delimiter: string = DEFAULT_GENRE_DELIMITER
): string[] {
  const enabled = defaultTo<boolean>(
    getConfigurationKey("lastfm.enabled"),
    true
  );

  if (!enabled) return [];

  const track = lastfm?.track?.toptags.tag ?? [];

  return [...parseGenres(map(track, "name"), delimiter)];
}

export function stringifyGenres(
  genres: string[],
  delimiter: string = DEFAULT_GENRE_DELIMITER
): string {
  return genres.join(`${delimiter} `);
}

export async function inferGenres<TOptions extends SpotiOptions>(
  path: string,
  options?: TOptions
): Promise<string[]> {
  const enabled = getConfigurationKey("api.enabled") ?? true;

  if (!enabled) return [];

  const inferences = await fetchGenreInferences(path, options);

  if (!inferences) return [];

  const { selected } = selectGenreInferences(path, inferences?.top_genres);

  return map(selected, "label");
}

export function selectGenreInferences(
  path: string,
  predictions: ApiGenre[]
): ApiGenreSelection {
  const percentile =
    getConfigurationKey("api.percentile") ?? API_DEFAULTS.percentile;
  const max = getConfigurationKey("api.max") ?? API_DEFAULTS.max;

  if (
    !Number.isFinite(percentile) ||
    percentile < 0 ||
    percentile > 1 ||
    !Number.isInteger(max) ||
    max < 1
  ) {
    // Options are invalid
    return {
      selected: [],
      candidates: [],
      threshold: 0,
    };
  }

  // No genre predictions
  if (predictions.length === 0) {
    return {
      selected: [],
      candidates: [],
      threshold: 0,
    };
  }

  const score = (a: ApiGenre, b: ApiGenre) => b.score - a.score;
  const ranked = [...predictions].sort(score);
  const index = Math.floor((1 - percentile) * (ranked.length - 1));
  const threshold = ranked[index].score;
  const candidates = ranked.filter((genre) => genre.score >= threshold);

  return {
    selected: candidates.slice(0, max),
    candidates,
    threshold,
  };
}

async function fetchGenreInferences<TOptions extends SpotiOptions>(
  path: string,
  options?: TOptions
): Promise<ApiResult | undefined> {
  const [api] = await startApi();
  const file = basename(path);
  const audio = await readFile(path);
  const form = new FormData();

  form.append("file", new Blob([new Uint8Array(audio)]), file);

  const caching = cache.enabled("api", options);
  const model: ApiModel =
    getConfigurationKey("api.model") ?? API_DEFAULTS.model;
  const sample: number =
    getConfigurationKey("api.sample") ?? API_DEFAULTS.sample;

  const params =
    "?" +
    qs.stringify({
      model,
      top_k: `${sample}`,
      include_embedding: "true",
      use_cache: `${caching}`,
    });

  const url = `${trimEnd(api, "/")}${API_ENDPOINT.analyze}${params}`;

  const response = await fetch(url, {
    method: "POST",
    body: form,
  });

  if (!response.ok) {
    if (isDebuggingEnabled("api")) {
      const status = response.status;
      const message = await response.text();
      const error = new Error(`[${status}] ${message}`);
      console.error(
        chalk.red(`API genre inference failed for track: '${file}'.`)
      );
      console.error(chalk.red.dim(error));
    }

    // Broken response
    return;
  }

  return (await response.json()) as ApiResult;
}

async function generateGenreTag<TOptions extends SpotiOptions>(
  item: DownloadTarget,
  options?: TOptions
): Promise<string | undefined> {
  const delimiter = defaultTo<string>(
    getConfigurationKey("tags.genreDelimiter"),
    DEFAULT_GENRE_DELIMITER
  );

  const merging = getConfigurationKey("tags.mergeGenres") ?? true;
  const inferences = getConfigurationKey("api.enabled") ?? true;
  const path = item.download.output?.path ?? item.download.path;
  const previous = merging ? (await Library.readTags(path))?.genre : undefined;
  const { item: track, search } = item;
  const { artists } = track;
  const { lastfm, musicbrainz, discogs } = search;

  const genres = [
    ...parseGenres(previous, delimiter),
    ...parseGenres(artists[0].genres?.[0], delimiter),
    ...parseLastfmGenres(lastfm, delimiter),
    ...parseDiscogsGenres(discogs, delimiter),
    ...parseMusicbrainzGenres(musicbrainz, delimiter),
  ];

  if (!genres.length && inferences) {
    genres.push(...(await inferGenres(path, options)));
  }

  return genres.length ? stringifyGenres(genres) : undefined;
}

export function generateMusicbrainzTags(
  musicbrainz?: Musicbrainz.Recording
): Tags {
  return musicbrainz
    ? {
        uniqueFileIdentifier: [
          {
            ownerIdentifier: "http://musicbrainz.org",
            identifier: Buffer.from(musicbrainz.id),
          },
        ],
      }
    : {};
}

export async function generateTrackTag<TOptions extends SpotiOptions>(
  item: DownloadTarget,
  options?: TOptions
): Promise<Tags> {
  const result = item as DownloadTarget & { tags: Tags };

  const { item: track, download, search } = item;
  const { id } = track;
  const { file } = download;
  const { musicbrainz } = search;

  const format =
    (download.result as DownloadResult)?.item.download.format ??
    trimStart(extname(file), ".");

  if (includes(Object.values(AudioFormat), format)) {
    const image = await generateImageTag(
      track.album.images[0].url,
      track.album.name
    );

    const tags: Tags = mergeAndConcat(
      {
        title: track.name,
        artist: map(track.artists, "name").join(", "),
        album: track.album.name,
        genre: await generateGenreTag(item, options),
        year: track.album.release_date.split("-")[0],
        fileUrl: track.href,
        trackNumber: track.track_number.toString(),
        image,
        // @TODO Use essentia.js for `initialKey` detection
        // @TODO Use essentia.js for `bpm` detection
      },
      generateMusicbrainzTags(musicbrainz)
    );

    Library.assignId(tags, id);

    const merged = merge({}, result.tags, tags);

    await invokePlugins("transformTags", [item, merged]);

    result.tags = merged;
  }

  result.tags = result.tags ?? {};

  return result.tags;
}

export async function getTrackTag<
  TOptions extends SpotiOptions & { convert?: boolean },
>(
  input: DownloadTarget | DownloadResult,
  options?: TOptions,
  progress?: () => void
): Promise<{ id: string; path: string; tags?: Tags }> {
  const item =
    "search" in input || "download" in input
      ? (input as DownloadTarget)
      : input.item;

  const converted = isBoolean(options?.convert) ? options.convert : true;

  const path = converted
    ? (item.download.result?.item.download.output.path ??
      item.download.output?.path ??
      item.download.path)
    : (item.download.result?.item.download.input.path ??
      item.download.input?.path ??
      item.download.path);

  const id = item.item.id;
  const tags = Library.exists(path)
    ? await generateTrackTag(item, options)
    : undefined;

  progress?.();
  return { id, path, tags };
}

function refreshTrackTags<TOptions extends SpotiOptions & { dry?: boolean }>(
  _options?: TOptions
): void {
  // Only applicable on macOS to see updates immediately in Finder
  if (platform() !== "darwin") return;

  // Ask Spotlight to recursively reimport all files
  runSync("mdimport", ["-i", Library.dir]);

  // Reset Quick Look's thumbnail cache
  runSync("qlmanage", ["-r", "cache"]);
}

export async function addTrackTag<
  TSource extends DownloadTarget | DownloadResult,
  TOptions extends SpotiOptions & { dry?: boolean },
>(
  source: TSource,
  options?: TOptions,
  progress?: () => void
): Promise<TaggingResult<TSource>> {
  const item =
    "search" in source || "download" in source
      ? (source as DownloadTarget)
      : source.item;

  const { title } = item.download;
  const scope = createLabel("tag");
  const { id, path, tags: patch } = await getTrackTag(source, options);
  const { tags, save } = await Library.tag(path, patch, id);

  if (tags && !options?.dry) {
    try {
      await save();
      refreshTrackTags();
      console.log(scope, chalk.green("✓"), title);
      return { source, tags, status: "passed" };
    } catch (e) {
      const error = e as Error;
      console.log(scope, chalk.red("𐄂"), title);
      return { source, tags, status: "failed", error };
    } finally {
      progress?.();
    }
  }

  progress?.();
  console.log(scope, chalk.gray("✓"), title);
  return { source, tags, status: "skipped" };
}

export async function addTrackTags<
  TSource extends DownloadTarget | DownloadResult,
  TOptions extends SpotiOptions & { dry?: boolean },
>(items: TSource[], options?: TOptions): Promise<TaggingResult<TSource>[]> {
  const stop = Performance.start(addTrackTags.name);
  
  const progress = new Progress({
    label: "Tagging your music library…",
    total: items.length,
    color: chalk.blue,
  });

  const tasks = items.map(
    (item) => () => addTrackTag(item, options, () => progress.increment())
  );

  const dispatch = pool(25);
  const conversions = await dispatch(tasks);
  progress.done();
  progress.remove();
  stop();

  return conversions;
}
