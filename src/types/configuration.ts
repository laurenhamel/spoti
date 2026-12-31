/* eslint-disable @typescript-eslint/no-explicit-any */
import type { SpotiPluginsRegistry } from "../plugins/registry";
import { type ApiModel } from "./api";
import type { Tags } from "node-id3";
import type { CamelCase, PascalCase } from "type-fest";

export interface SpotiOptions {
  [key: string]: any;

  /**
   * Whether to output more information to the console
   */
  verbose: boolean;
}

export interface SpotiConfiguration extends Partial<SpotiOptions> {
  [key: string]: any;

  /**
   * Whether to output debugging information
   * @defaultValue false
   */
  debug?: boolean;
  /**
   * Whether to display progress bars during Spoti operations
   * @defaultValue true
   */
  progress?: boolean;
  /**
   * Toggles all caching on/off or allows selectively toggling caching for different data sources.
   */
  cache?: boolean | SpotiCacheConfiguration;

  api?: SpotiApiConfiguration;
  tags?: SpotiTagsConfiguration;
  sort?: SpotiSortConfiguration;
  spotify?: SpotiSpotifyConfiguration;
  youtube?: SpotiYoutubeConfiguration;
  discogs?: SpotiDiscogsConfiguration;
  lastfm?: SpotiLastfmConfiguration;
  musicbrainz?: SpotiMusicbrainzConfiguration;
  plugins?: SpotiPluginsConfiguration<SpotiPluginsRegistry>;
}

interface AnySpotiPluginsConfiguration {
  [scope: `com.spoti.${CamelCase<string> | PascalCase<string>}`]: any;
}

export type SpotiPluginsConfiguration<
  TPlugins extends AnySpotiPluginsConfiguration = AnySpotiPluginsConfiguration,
> = TPlugins;

export interface SpotiApiConfiguration {
  /**
   * Whether the included Python API should be used for supplemental genre inference and prediction
   * @defaultValue true
   */
  enabled?: boolean;
  /**
   * The preferred Tensorflow API model for genre inference
   * @defaultValue 'maest'
   */
  model?: ApiModel;
  /**
   * The sample size of top genres to include in inference outputs (i.e., top _k_)
   * @defaultValue 20
   */
  sample?: number;
  /**
   * The API hostname to use, excluding a port number.
   * @defaultValue 127.0.0.1
   */
  host?: string;
  /**
   * The API port number to use.
   * @defaultValue 8000
   */
  port?: number;
  /**
   * A timeout in milliseconds for API startup.
   * @defaultValue 30_000
   */
  timeout?: number;
  /**
   * The upper percentile of top genres to include in inference outputs
   * @defaultValue 0.66
   */
  percentile?: number;
  /**
   * The maximum number of genres from the upper percentile to include in inference outputs
   * @defaultValue 4
   */
  max?: number;
}

export interface SpotiCacheConfiguration {
  /**
   * Toggles caching on/off for API inferences.
   * @remarks This will override the global/shared configuration.
   */
  api?: boolean;
  /**
   * Toggles caching on/off for query results.
   * @remarks This will override the global/shared configuration.
   * @defaultValue true
   */
  queries?: boolean;
  /**
   * Toggles caching on/off for search results.
   * @remarks This will override the global/shared configuration.
   * @defaultValue true
   */
  search?: boolean;
  /**
   * Toggles caching on/off for track data.
   * @remarks This will override the global/shared configuration.
   * @defaultValue true
   */
  tracks?: boolean;
}

export interface SpotiTagsConfiguration {
  /**
   * The delimiter used between multiple genre tags
   * @defaultValue ';'
   */
  genreDelimiter?: string;
  /**
   * Merges genres with existing ones (`true`) instead of overwriting them (`false`)
   * @defaultValue true
   */
  mergeGenres?: boolean;
  /**
   * A list of tags to be preserved as is if/when already set
   * @defaultValue ['bpm', 'initialKey']
   */
  preserveTags?: Exclude<
    keyof Tags,
    "userDefinedText" | "uniqueFileIdentifier" | "generalObject"
  >[];
}

export interface SpotiSortConfiguration {
  /**
   * A user-preferred format for sorting music library files into subfolders.
   * @remark This CLI argument will override this value when given.
   */
  format?: string;
}

export interface SpotiSpotifyConfiguration {
  /**
   * Credentials for the Spotify API
   */
  api?: {
    key?: string;
    secret?: string;
  };
}

export interface SpotiYoutubeConfiguration {
  /**
   * Credentials for the YouTube API
   */
  api?: {
    key?: string;
  };
}

export interface SpotiDiscogsConfiguration {
  /**
   * Whether Discogs should be used as a source for tag data
   * @defaultValue true
   */
  enabled?: boolean;
  /**
   * Credentials for the Discogs API
   */
  api?: {
    key?: string;
    secret?: string;
  };
}

export interface SpotiLastfmConfiguration {
  /**
   * Whether Last.fm should be used as a source for tag data
   * @defaultValue true
   */
  enabled?: boolean;
  /**
   * Credentials for the Last.fm API
   */
  api?: {
    key?: string;
    secret?: string;
  };
}

export interface SpotiMusicbrainzConfiguration {
  /**
   * Whether MusicBrainz should be used as a source for tag data
   * @remarks Requires Last.fm also be enabled for sourcing MusicBrainz IDs.
   * @defaultValue true
   */
  enabled?: boolean;
  /**
   * The minimum number of votes a genre must have to be included in tags
   * @defaultValue 3
   */
  genreThreshold?: number;
}

export enum SpotiConfigurationSource {
  /**
   * Spoti defaults
   */
  DEFAULTS = "defaults",
  /**
   * Environment variables
   */
  ENV = "env",
  /**
   * CLI defaults,
   */
  CLI_DEFAULTS = "cli:defaults",
  /**
   * CLI options,
   */
  CLI_OPTIONS = "cli:options",
  /**
   * User-defined
   */
  USER = "user",
}

export interface SpotiConfigurationLayer<
  TConfiguration extends SpotiConfiguration,
> {
  source: SpotiConfigurationSource;
  data: TConfiguration;
}
