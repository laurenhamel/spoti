import { type Spotify } from "../models";
import { AudioFormat } from "../types/audio";
import {
  type SpotiConfiguration,
  type SpotiOptions,
} from "../types/configuration";
import {
  type LibraryItem,
  type LibraryOptions,
  type LibraryMetadata,
  type LibraryManifest,
  type LibraryFile,
  type LibraryIndex,
} from "../types/library";
import { type SpotiMetadata } from "../types/metadata";
import { type ProgressOptions } from "../types/progress";
import { VideoFormat } from "../types/video";
import { globSync } from "../utils/glob";
import { mergeOptions } from "./action";
import { Audio } from "./audio";
import { getConfigurationKey } from "./configuration";
import { createLabel } from "./console";
import { prepareDownloadTargets } from "./downloads";
import { Format } from "./format";
import { mergeAndConcat } from "./helpers";
import { Metadata } from "./metadata";
import { runSync } from "./process";
import { Progress } from "./progress";
import { pool, Deferred } from "./promise";
import { searchType } from "./search";
import {
  getSpotifyTracks,
  getSpotifyType,
  searchSpotifyTracks,
} from "./spotify";
import { generateTrackTag } from "./tags";
import chalk from "chalk";
import { find, get, isNil, noop, uniqBy, set, isObject, map } from "lodash-es";
import id3, { type Tags } from "node-id3";
import {
  createWriteStream,
  existsSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
  utimesSync,
} from "node:fs";
import { basename, extname, join } from "node:path";
import { type Readable } from "node:stream";

const { Promise: ID3 } = id3;

const LIBRARY_DEFAULTS: LibraryOptions = {
  verbose: false,
  prefixes: true,
  suffixes: true,
};

export class Library {
  static dir: string = process.env.PWD ?? "";
  static library: LibraryItem[] = [];
  static files: string[] = [];

  private static __mounted = new Deferred<boolean>();

  static mounted: Promise<boolean> = this.__mounted.promise;

  private static __options: LibraryOptions = { ...LIBRARY_DEFAULTS };

  static get options(): LibraryOptions {
    return this.__options;
  }

  static async opts(options: LibraryOptions): Promise<void> {
    this.__options = await mergeOptions(this.__options, options);
  }

  /**
   * Mount the library to the given directory
   * @param dir - The root directory of the library
   */
  static async mount<TOptions extends SpotiOptions>(
    dir: string,
    options: TOptions = {} as TOptions
  ): Promise<boolean> {
    await this.opts(options as unknown as LibraryOptions);
    this.dir = dir;
    this.files = this.scan();
    this.library = await this.process(this.files);
    this.__mounted.resolve(true);

    if (this.options.verbose) {
      const scope = createLabel("library");
      this.files.forEach((file) => console.log(scope, file));
    }
    return this.mounted;
  }

  /**
   * Scan the given directory for its list of files
   * @param dir - The directory to scan
   * @param format - Filter by audio or video file format
   * @returns
   */
  static scan(format?: AudioFormat | VideoFormat): string[] {
    const patterns: string[] = [];

    const formats = [
      ...Object.values(AudioFormat),
      ...Object.values(VideoFormat),
    ];

    for (const target of formats) {
      if (!format || format === target) {
        patterns.push(basename(this.path("*", target)));
      }
    }

    const files = patterns
      .flatMap((pattern) =>
        globSync(pattern, {
          nodir: true,
          dot: true,
          cwd: this.dir,
        })
      )
      .filter((file) => !file.startsWith("._"));

    return files.map((file) => file.normalize());
  }

  /**
   * Process the metadata for the given list of files
   * @param files - The files to scan
   * @param increment - A progress increment function
   * @returns
   */
  static async process(
    files: string[],
    quiet: boolean = false
  ): Promise<LibraryItem[]> {
    const progress = quiet
      ? {
          increment: noop,
          done: noop,
        }
      : new Progress({
          label: "Mounting…",
          total: files.length,
          color: chalk.blue,
        });

    const dispatch = pool(25);

    const tasks = files.map((file) => async () => {
      const result = this.parse(file);
      progress.increment();
      return result;
    });

    const metadata = await dispatch(tasks);

    progress.done();

    return metadata;
  }

  /**
   * Parse information about the given file
   * @param target - The target file to collect metadata for
   * @returns
   */
  static parse(target: string): LibraryItem {
    const file = this.file(target);
    const format = Audio.format(file);
    const title = this.title(file);
    const path = this.path(file, format);
    const size = this.size(file);
    const raw = { title, file, path, format, size };
    const hidden = Format.isHidden(file);
    const metadata = this.metadata(file);
    return { title, file, path, format, size, raw, hidden, metadata };
  }

  /**
   * Create an async metadata callback for the given file
   * @param file - The file to create the metadata for
   * @returns
   */
  static metadata(file: string): () => Promise<LibraryMetadata> {
    let cached: LibraryMetadata | undefined;

    return async () => {
      if (!cached) {
        try {
          const tags = await this.readTags(file);
          const duration = this.duration(file, tags);
          const id = this.id(tags);
          cached = { tags, duration, id };
        } catch {
          cached = { tags: {} } as LibraryMetadata;
        }
      }

      return cached;
    };
  }

  private static __tags = new Map<string, Tags>();

  /**
   * Read ID3 tags of the given file
   * @param file - The file to read tags of
   * @param force – Forcefully read ID3 tags without using the cache
   * @returns
   */
  static async readTags(file: string, force: boolean = false): Promise<Tags> {
    const path = this.path(file);

    if (!this.__tags.has(path) || force) {
      const tags = this.exists(path) ? ID3.read(path, { noRaw: true }) : {};
      this.__tags.set(path, tags);
    }

    return this.__tags.get(path)!;
  }

  /**
   * Saves ID3 tags to tag cache
   * @param file - The file to cache tags for
   * @param tags - The tags to cache
   */
  static cacheTags(file: string, tags: Tags): void {
    const path = this.path(file);

    if (this.exists(path)) {
      this.__tags.set(path, tags);
    }
  }

  /**
   * Merges tag patches into existing ID3 tags, preserving the value of any identified tags
   * @param previous - The previous set of tags
   * @param tags - The patch of tags to apply
   * @param preserve - A list of ID3 tags to preserve as is if/when set
   */
  static mergeTags(
    previous: Tags,
    tags: Tags,
    preserve: NonNullable<SpotiConfiguration["tags"]>["preserveTags"] = []
  ): Tags {
    const next = mergeAndConcat({ ...previous }, tags);

    for (const key of preserve) {
      set(next, key, get(previous, key));
    }

    if ("userDefinedText" in next) {
      next.userDefinedText = uniqBy(next.userDefinedText, "description");
    }

    if ("uniqueFileIdentifier" in next) {
      next.uniqueFileIdentifier = uniqBy(
        next.uniqueFileIdentifier,
        "description"
      );
    }

    if ("image" in next) {
      if (isObject(next.image) && "imageBuffer" in next.image) {
        const buffer = next.image.imageBuffer;
        next.image.imageBuffer = Buffer.isBuffer(buffer)
          ? buffer
          : Buffer.from(buffer);
      }
    }

    return next;
  }

  /**
   * Save ID3 tags to the given file by merging them with existing tags
   * @param file - The file to tag
   * @param tags - The tags to save
   * @param id - The Spotify ID if available
   * @param duration - The duration if available
   * @param preserve - A list of ID3 tags to preserve as is if/when set
   * @returns
   */
  static async tag(
    file: string,
    tags: Tags = {},
    id?: string,
    duration?: number,
    preserve: NonNullable<SpotiConfiguration["tags"]>["preserveTags"] = []
  ): Promise<{
    tags?: Tags;
    save: () => Promise<void>;
  }> {
    const item = this.find(file);

    const preserved = [
      ...((await getConfigurationKey("tags.preserveTags")) ?? []),
      ...preserve,
    ];

    if (item) {
      const path = item.raw.path;
      const previous = await this.readTags(path);
      const next = this.mergeTags(previous, tags, preserved);
      this.assignId(next, id);
      this.assignDuration(next, duration);

      return {
        tags: next,
        save: async (): Promise<void> => {
          await ID3.update(next, path);
          const now = new Date();
          utimesSync(path, now, now);
          this.cacheTags(path, next);
          this.set(path, this.parse(path));
        },
      };
    }

    return { save: () => Promise.resolve() };
  }

  /**
   * Find the target file with the given name within the library
   * @param target - The target file to find within the library
   * @returns
   */
  static find(target: string): LibraryItem | undefined {
    let result: LibraryItem | undefined;

    for (const item of this.library) {
      const { file, path } = item;

      if ([file, path].includes(target)) {
        result = item;
      }

      if (result) break;
    }

    return result;
  }

  /**
   * Find the index of the target file with the given name within the library
   * @param target - The target file to find within the library
   * @returns
   */
  static findIndex(target: string): number {
    let result: number = -1;

    for (let i = 0; i < this.library.length; i++) {
      const item = this.library[i];
      const { file, path } = item;

      if ([file, path].includes(target)) {
        result = i;
      }

      if (result > -1) break;
    }

    return result;
  }

  private static normalize(
    item: LibraryItem,
    target: string
  ): {
    prefix?: string;
    suffix?: string;
    base: string;
  } {
    const title = this.title(target);

    let base: string = item.title;
    let prefix: string | undefined;
    let suffix: string | undefined;

    if (base.includes(title)) {
      const start = base.indexOf(title);
      const end = start + title.length;
      prefix = base.slice(0, start);
      suffix = base.slice(end);
      base = base.slice(start, end);
    }

    prefix = prefix?.length === 0 ? undefined : prefix;
    suffix = suffix?.length === 0 ? undefined : suffix;

    if (base !== item.title) {
      item.title = base;
      item.file = this.file(base, item.format);
      item.path = this.path(base, item.format);
    }

    return { base, prefix, suffix };
  }

  /**
   * Get metadata from the library
   * @param target - The target file to get metadata for
   * @returns
   */
  static get(target: string): LibraryItem | undefined {
    return this.find(target);
  }

  /**
   * Set metadata in the library
   * @param file - The file to set metadata for
   * @param value - The metadata to set
   */
  static set(file: string, metadata: LibraryItem): number {
    const index = this.findIndex(file);

    if (index > -1) {
      this.library[index] = metadata;
      return index;
    } else {
      this.library.push(metadata);
      return this.library.length - 1;
    }
  }

  /**
   * Determine if metadata exist in the library
   * @param file - The file to search for
   * @returns
   */
  static has(file: string): boolean {
    return !!this.get(file);
  }

  static readonly ID = "spoti.id" as const;

  /**
   * Add Spotify ID metadata as an ID3 tag
   * @param tags - The tags to assign to
   * @param id - The Spotify ID to assign
   */
  static assignId(tags: Tags, id?: string): void {
    if (id) {
      if (tags.userDefinedText) {
        const meta = find(tags.userDefinedText, { description: this.ID });

        if (meta) {
          meta.value = id;
        } else {
          tags.userDefinedText.push({ description: this.ID, value: id });
        }
      } else {
        tags.userDefinedText = [{ description: this.ID, value: id }];
      }
    }
  }

  static readonly DURATION = "spoti.duration" as const;

  /**
   * Add duration metadata as an ID3 tag
   * @param tags - The tags to assign to
   * @param duration - The duration to assign
   */
  private static assignDuration(tags: Tags, duration?: number): void {
    if (duration) {
      const value = duration.toString();

      if (tags.userDefinedText) {
        const meta = find(tags.userDefinedText, { description: this.DURATION });

        if (meta) {
          meta.value = value;
        } else {
          tags.userDefinedText.push({ description: this.DURATION, value });
        }
      } else {
        tags.userDefinedText = [{ description: this.DURATION, value }];
      }
    }
  }

  /**
   * Get the absolute path of the given file within the library
   * @param file - The file to retrieve an absolute path for
   * @param format - The expected format of the file
   * @returns
   */
  static path(file: string, format?: AudioFormat | VideoFormat): string {
    const ext = extname(file);
    const base = basename(file, ext);
    const extension = format ? `.${format}` : ext;
    const filename = base + extension;
    return join(this.dir, filename);
  }

  /**
   * Get the file name from the given file path
   * @param path - The path to get the file name from
   * @param format - The expected format of the file
   * @returns
   */
  static file(path: string, format?: AudioFormat | VideoFormat): string {
    return basename(this.path(path, format));
  }

  /**
   * Extract the title from the given file
   * @param file - The file to extract the title from
   * @returns
   */
  static title(file: string): string {
    return basename(file, extname(file));
  }

  /**
   * Create a new writable file audio/video stream using the given filename
   * @param file - The filename to use for the write stream
   * @param size - The expected content size if known
   * @param format - The expected format of the file
   * @returns
   */
  static new(
    dest: string,
    length?: number,
    format: AudioFormat | VideoFormat = Audio.format(dest)
  ): Promise<{
    path: string;
    file: string;
    title: string;
    format: AudioFormat | VideoFormat;
    write: (source: Readable, progress?: (amount?: number) => void) => void;
    clean: (force?: boolean) => void;
    save: () => void;
  }> {
    return new Promise((resolve) => {
      const file = this.file(dest, format);
      const path = this.path(dest, format);
      const size = length ?? 1;

      const stream = createWriteStream(path, {
        flags: "w",
        encoding: "binary",
      });

      const write = (
        source: Readable,
        progress?: (amount?: number) => void
      ): void => {
        source.on("data", (chunk) => {
          Library.set(path, Library.parse(path));
          progress?.(chunk.length);
        });

        source.on("open", () => {
          Library.set(path, Library.parse(path));
        });

        source.on("error", () => {
          clean();
        });

        source.pipe(stream);
      };

      const clean = (force: boolean = false): void => {
        if (force ? true : Library.size(file) < size) {
          Library.remove(file);
        }
      };

      const save = (): void => {
        stream.end();
        Library.set(path, Library.parse(path));
      };

      stream.on("open", () => {
        resolve({
          file,
          path,
          title: this.title(file),
          format,
          write,
          clean,
          save,
        });
      });

      stream.on("error", () => void clean());

      // @FIXME Why does this not work?
      process.on("SIGINT", () => void clean());
      process.on("SIGQUIT", () => void clean());
      process.on("SIGTERM", () => void clean());
    });
  }

  /**
   * Read a file
   * @param file - The file to read from
   * @returns
   */
  static read(file: string): string {
    return readFileSync(this.path(file), { encoding: "utf-8" });
  }

  /**
   * Save a file
   * @param file - The file to write to
   * @param data - The contents to save to the file
   */
  static save(file: string, data: Buffer | string): void {
    const path = this.path(file);
    writeFileSync(path, data);
    this.set(path, this.parse(path));
  }

  /**
   * Delete a file
   * @param file - The file to delete
   */
  static remove(file: string): void {
    const path = this.path(file);
    const index = this.findIndex(path);
    existsSync(path) && rmSync(path);

    if (index > -1) {
      this.library.splice(index, 1);
    }
  }

  /**
   * Determine if the given file exists
   * @param file - The file to search for
   * @returns
   */
  static exists(file: string): boolean {
    return !!this.find(file);
  }

  /**
   * Determine if the given collection of files exists
   * @param files - The files to search for
   * @returns
   */
  static contains(files: string[], condition: "OR" | "AND" = "OR"): boolean {
    const exists = files.map((file) => this.exists(file));
    return condition === "OR" ? exists.some(Boolean) : exists.every(Boolean);
  }

  /**
   * Get the size of a file in bytes
   * @param file - The file to retrieve the size of
   * @returns
   */
  static size(file: string): number {
    const path = this.path(file);
    return existsSync(file) ? statSync(path).size : 0;
  }

  /**
   * Get the duration of a file in milliseconds (ms)
   * @param file - The file to retrieve the duration for
   * @param tags - The ID3 tags of the file if available
   * @param duration - The precomputed duration if available
   * @returns
   */
  static duration(file: string, tags?: Tags, value = 0): number {
    // prettier-ignore
    const name = '"' + this.file(file).replace(/"/g, '\\"') + '"';

    let duration = value;

    if (!duration && tags) {
      const data = get(tags, "userDefinedText", []);
      const value = find(data, { description: this.DURATION })?.value;
      duration = value ? parseFloat(value) : duration;
    }

    if (!duration && this.exists(file)) {
      const stdout = runSync(
        "ffprobe" +
          " " +
          [
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            `${name}`,
          ].join(" "),
        {
          cwd: this.dir,
          shell: true,
        }
      );

      duration = parseFloat(stdout.trim()) * 1000;
    }

    return duration;
  }

  /**
   * Extract a Spotify ID from ID3 tags if available
   * @param tags - The ID3 tags of the file
   * @returns
   */
  static id(tags: Tags): string | undefined {
    const data = get(tags, "userDefinedText", []);
    return find(data, { description: this.ID })?.value;
  }

  /**
   * Find the M4A/MP4 source file for an MP3 file
   * @param file - The file to use to look for a source file
   * @returns
   */
  static source(file: string): string {
    const files = [
      Format.hide(this.file(file, AudioFormat.M4A)),
      Format.hide(this.file(file, VideoFormat.MP4)),
    ];

    for (const file of files) {
      if (this.exists(file)) {
        return file;
      }
    }

    return files[0];
  }

  /**
   * Determine if a file with the given filename is already ready to use, meaning
   * the file exists and, optionally, the file size and/or duration reflects the given value.
   * @param file - The file to search for
   * @param criteria - The conditions to meet
   */
  static async ready(
    file: string,
    criteria?: { size?: number; duration?: number; comparator?: "AND" | "OR" }
  ): Promise<boolean> {
    const item = this.get(file);

    if (item) {
      const comparator = criteria?.comparator ?? "OR";
      const size = await this.assertSize(item, criteria?.size);
      const duration = await this.assertDuration(item, criteria?.duration);
      return comparator === "AND" ? size && duration : size || duration;
    }

    return false;
  }

  private static async assertSize(
    item: LibraryItem,
    expected?: number
  ): Promise<boolean> {
    return !isNil(expected) ? item.size >= expected : false;
  }

  private static async assertDuration(
    item: LibraryItem,
    expected?: number,
    buffer = 2000
  ): Promise<boolean> {
    if (!isNil(expected)) {
      const { duration } = await item.metadata();
      const [min, max] = [expected - buffer, expected + buffer];
      return duration >= min && duration <= max;
    }

    return false;
  }

  /**
   * Generates a manifest of library information
   * @param file - An optional MP3 file or Spoti metadata file to use as an entrypoint
   * @returns
   */
  static async manifest<TOptions extends SpotiOptions>(
    file?: string,
    options?: TOptions
  ): Promise<LibraryManifest> {
    const files: LibraryFile[] = [];

    // MP3 file
    if (file && Library.exists(file)) {
      files.push(Library.parse(file));
    }

    // Spoti metadata file (`*.spoti`)
    else if (file && Metadata.has(file)) {
      const { id, type } = Metadata.read<SpotiMetadata>(file);
      const data = await getSpotifyType(id, type, options);
      const results = await searchType(type, data, options);
      const targets = prepareDownloadTargets(type, data, results, options);

      for (const target of targets) {
        const id = target.item.id;
        const duration = target.item.duration_ms;
        const tags = await generateTrackTag(target);

        files.push({
          ...Library.parse(target.download.file),
          item: target,
          id,
          tags,
          duration,
        });
      }
    }

    // No file, defaults to using library as is
    else {
      files.push(...Library.library);
    }

    return { files };
  }

  /**
   * Indexes the user's music library, gathering track information
   * @param file - An optional MP3 file or Spoti metadata file to use as an entrypoint
   * @returns
   */
  static async index<TOptions extends SpotiOptions>(
    file?: string,
    options?: TOptions,
    progress?: Omit<ProgressOptions, "value" | "total">
  ): Promise<{ index: LibraryIndex; manifest: LibraryManifest }> {
    const manifest = await Library.manifest(file, options);

    const scanning = progress
      ? new Progress({
          ...progress,
          total: manifest.files.length,
        })
      : undefined;

    const index: LibraryIndex = [];

    const ids: {
      file: LibraryFile;
      id: string;
    }[] = [];

    const files: LibraryFile[] = [];
    const dispatch = pool(25);

    const tasks = manifest.files.map(file => async () => {
      const label = Library.title(file.file);

      const progress = new Progress({
        label,
        color: chalk.cyan.dim,
        total: 1,
      }) 

      if (file.item) {
        const track = file.item.item;
        const id = track.id;
        track.library = file;
        index.push({ file, track, id });
      } else {
        const { id } = await file.metadata();
        id ? ids.push({ file, id }) : files.push(file);
      }

      scanning?.increment();
      progress.increment();
      progress.done();
      setTimeout(() => progress.remove(), 250);
    });

    await dispatch(tasks);
    scanning?.done();

    const known = await getSpotifyTracks(map(ids, "id"), options);

    known.forEach((track, i) => {
      const { id, file } = ids[i];
      file.item = { item: track } as Spotify.Item;
      track.library = file;
      index.push({ file, track, id });
    });

    const unknown = await searchSpotifyTracks(files, options);

    unknown.forEach((track, i) => {
      const id = track.id;
      const file = files[i];
      file.item = { item: track } as Spotify.Item;
      track.library = file;
      index.push({ file, track, id });
    });

    return { index, manifest };
  }
}
