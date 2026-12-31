import {
  type Discogs,
  type Lastfm,
  type Musicbrainz,
  Spotify,
  type Youtube,
} from "../models";
import { DiscogsApi } from "../services/providers/DiscogsApi";
import { LastfmApi } from "../services/providers/LastfmApi";
import { MusicbrainzApi } from "../services/providers/MusicbrainzApi";
import { YoutubeApi } from "../services/providers/YoutubeApi";
import { type SpotiOptions } from "../types/configuration";
import { type SearchOf, type SearchResult } from "../types/search";
import { cache } from "./cache";
import { getConfigurationKey } from "./configuration";
import { isDebuggingEnabled } from "./console";
import { Performance } from './performance';
import { Progress } from "./progress";
import { drain, pool } from "./promise";
import chalk from "chalk";
import Fuse from "fuse.js";
import { defaultTo, find, map, sum } from "lodash-es";

export function findBestSearchResult<TOptions extends SpotiOptions>(
  query: string,
  songs: Youtube.Song[],
  item: Spotify.Item,
  _options?: TOptions
): Youtube.Song {
  interface PreparedSearchResult {
    song: Youtube.Song;
    title: string;
    artists: string;
    duration: number;
    index: number;
  }

  const prepared = map<Youtube.Song, PreparedSearchResult>(
    songs,
    (song, index) => {
      const title = song.title;
      const artists = song.artists?.join(", ");
      const duration = song.duration * 1000;

      return {
        song,
        title,
        duration,
        artists,
        index,
      };
    }
  );

  /**
   * Yields a decimal between 0-1 of similarity in duration for each item, where 0 = exact match.
   * @param items - The items to compare
   * @param buffer - The amount of leeway in ms allowed within duration
   * @returns
   */
  const compareDurations = (
    items: PreparedSearchResult[],
    buffer = 10000 // 10s
  ): number[] => {
    return map(items, ({ duration: b }) => {
      const a = item.item.duration_ms;
      const [min, max] = [a - buffer, a + buffer];
      return 1 - (b >= min ? 0.5 : 0) - (b <= max ? 0.5 : 0);
    });
  };

  /**
   * Yields a decimal between 0-1 of similarity of the track's artists + title for each item, where 0 = exact match.
   * @param items - The items to compare
   * @param threshold - The search threshold to use
   * @returns
   */
  const compareQuery = (
    items: PreparedSearchResult[],
    threshold = 0.6
  ): number[] => {
    const fuse = new Fuse(items, {
      isCaseSensitive: false,
      includeScore: true,
      shouldSort: false,
      threshold,
      keys: ["title"],
    });

    const results = fuse.search(query);

    return map(items, ({ index }) => {
      const result = find(results, ["item.index", index]);
      return result?.score ?? 1;
    });
  };

  /**
   * Yields a decimal between 0-1 of similarity of the track's title for each item, where 0 = exact match.
   * @param items - The items to compare
   * @param threshold - The search threshold to use
   * @returns
   */
  const compareTitles = (
    items: PreparedSearchResult[],
    threshold = 0.6
  ): number[] => {
    const title = item.item.name;

    const fuse = new Fuse(items, {
      isCaseSensitive: false,
      includeScore: true,
      shouldSort: false,
      threshold,
      keys: ["title"],
    });

    const results = fuse.search(title);

    return map(items, ({ index }) => {
      const result = find(results, ["item.index", index]);
      return result?.score ?? 1;
    });
  };

  /**
   * Yields a decimal between 0-1 of similarity of the track's artists for each item, where 0 = exact match.
   * @param items - The items to compare
   * @param threshold - The search threshold to use
   * @returns
   */
  const compareArtists = (
    items: PreparedSearchResult[],
    threshold = 0.6
  ): number[] => {
    const artists = map(item.item.artists, "name").join(", ");

    const fuse = new Fuse(items, {
      isCaseSensitive: false,
      includeScore: true,
      shouldSort: false,
      threshold,
      keys: ["artists"],
    });

    const results = fuse.search(artists);

    return map(items, ({ index }) => {
      const result = find(results, ["item.index", index]);
      return result?.score ?? 1;
    });
  };

  interface ScoredSearchResult extends PreparedSearchResult {
    scores: number[];
    score: number;
  }

  const compareSongs = (
    items: PreparedSearchResult[]
  ): ScoredSearchResult[] => {
    const results = [
      compareQuery(items),
      compareDurations(items),
      compareTitles(items),
      compareArtists(items),
    ];

    return map(items, (item, i) => {
      const scores = map(results, i);
      const score = sum(scores);
      return { ...item, scores, score };
    }).sort((a, b) => a.score - b.score);
  };

  const results = compareSongs(prepared);

  return results[0].song;
}

async function searchYoutube<
  TOptions extends SpotiOptions & { cache?: boolean },
>(item: Spotify.Item, options?: TOptions, progress?: () => void): Promise<Youtube.Song | undefined> {
  const { artists, name } = item.item;
  const artist = artists[0].name;
  const query = [artist, name].join(" ").trim();

  try {
    const songs = await YoutubeApi.searchSongs(query, options);
    const videos = await YoutubeApi.searchVideos(query, options);
    const results = [...songs, ...videos];
    return findBestSearchResult(query, results, item, options);
  } catch (e) {
    // If we cannot acquire search results, then the song may not exist on Youtube
    const error = e as Error;
    isDebuggingEnabled("search", "search:youtube", "youtube") &&
      console.error(chalk.dim(error));
  } finally {
    progress?.();
  }
}

async function searchLastfm<
  TOptions extends SpotiOptions & { cache?: boolean },
>(item: Spotify.Item, options?: TOptions, progress?: () => void): Promise<Lastfm.Track | undefined> {
  const enabled = defaultTo<boolean>(
    getConfigurationKey("lastfm.enabled"),
    true
  );

  if (!enabled) {
    progress?.();
    return;
  }

  const { artists, name: track } = item.item;
  const artist = map(artists, "name").join(", ");

  try {
    const result = await LastfmApi.getTrackInfo<Lastfm.Track>({
      artist,
      track,
    });
    return result;
  } catch (e) {
    // If we cannot acquire search results, then the song may not exist on Last.fm
    const error = e as Error;
    isDebuggingEnabled("search", "search:lastfm", "lastfm") &&
      console.error(chalk.dim(error));
  } finally {
    progress?.();
  }
}

async function searchDiscogs<
  TOptions extends SpotiOptions & { cache?: boolean },
>(
  item: Spotify.Item,
  options?: TOptions,
  progress?: () => void,
): Promise<Discogs.Release | undefined> {
  const enabled = defaultTo<boolean>(
    getConfigurationKey("discogs.enabled"),
    true
  );

  if (!enabled) {
    progress?.();
    return;
  }

  const { artists, name: track } = item.item;
  const artist = map(artists, "name")[0];

  try {
    const { results } = await DiscogsApi.searchTrack<Discogs.ReleaseResults>({
      track,
      artist,
    });

    return results[0];
  } catch (e) {
    // If we cannot acquire search results, then the song may not exist on Discogs
    const error = e as Error;
    isDebuggingEnabled("search", "search:discogs", "discogs") &&
      console.error(chalk.dim(error));
  } finally {
    progress?.();
  }
}

async function searchMusicbrainz<
  TOptions extends SpotiOptions & { cache?: boolean },
>(
  item: Lastfm.Track,
  options?: TOptions,
  progress?: () => void,
): Promise<Musicbrainz.Recording | undefined> {
  const enabled = defaultTo<boolean>(
    getConfigurationKey("musicbrainz.enabled"),
    true
  );

  if (!enabled) {
    progress?.();
    return;
  }

  const { mbid: id } = item?.track ?? {};

  if (id) {
    try {
      const result = await MusicbrainzApi.getRecording<Musicbrainz.Recording>({
        id,
      });
      return result;
    } catch (e) {
      // If we cannot acquire search results, then the recording may not exist on MusicBrainz.org
      const error = e as Error;
      isDebuggingEnabled("search", "search:musicbrainz", "musicbrainz") &&
        console.error(chalk.dim(error));
    } finally {
      progress?.();
    }
  } else {
    progress?.();
  }
}

export function findSearchResult<
  TOptions extends SpotiOptions & { cache?: boolean },
>(item: Spotify.Item, options?: TOptions): SearchResult | undefined {
  const uri = item.item.uri;
  const enabled = cache.enabled("search", options);
  return enabled ? cache.scope("search").get<SearchResult>(uri) : undefined;
}

export function cacheSearchResult(
  item: Spotify.Item,
  search: SearchResult
): void {
  item.search = search;
  cache.scope("search").set(item.item.uri, item);
}

export async function searchSong<
  TOptions extends SpotiOptions & { cache?: boolean },
>(
  item: Spotify.Item,
  options?: TOptions,
  progress?: () => void
): Promise<SearchResult> {
  const track = item.item;
  const artist = map(track.artists, 'name').join(', ');
  const title = track.name;
  const label = `${artist} - ${title}`.trim();

  const searching = new Progress({
    label,
    total: 1,
    color: chalk.yellow.dim,
  });

  const cached = findSearchResult(item, options);

  if (cached) {
    searching.increment();
    searching.done();
    searching.remove();
    progress?.();
    return cached;
  }

  searching.total = 4;

  const [youtube, lastfm, discogs] = await drain([
    () => searchYoutube(item, options, () => searching.increment()),
    () => searchLastfm(item, options, () => searching.increment()),
    () => searchDiscogs(item, options, () => searching.increment()),
  ]);

  let musicbrainz: Awaited<ReturnType<typeof searchMusicbrainz>> | undefined;

  if (lastfm) {
  musicbrainz = await searchMusicbrainz(lastfm, options, () => searching.increment());
  } else {
    searching.increment();
  }

  const search = { track, youtube, lastfm, discogs, musicbrainz };

  cacheSearchResult(item, search);
  progress?.();
  searching.done();
  searching.remove();
  return search;
}

export async function searchSongs<TOptions extends SpotiOptions>(
  items: Spotify.Item[],
  options?: TOptions,
  progress?: () => void
): Promise<SearchResult[]> {
  const stop = Performance.start(searchSongs.name);
  
  const dispatch = pool(25);

  const tasks = items.map((item) => () => searchSong(item, options, progress));

  const results = await dispatch(tasks);

  stop();

  return results;
}

const searchNoop: SearchOf<Spotify.Type> = () => Promise.resolve([]);

const searchTrack: SearchOf<Spotify.Type.TRACK> = async (data, options) => {
  const progress = new Progress({
    label: "Searching track…",
    total: 1,
    color: chalk.yellow,
  });

  const result = await searchSong({ item: data } as Spotify.Item, options, () =>
    progress.increment()
  );

  progress.done();

  return [result];
};

const searchPlaylist: SearchOf<Spotify.Type.PLAYLIST> = async (
  data,
  options
) => {
  const tracks = data.items.items;
  const total = tracks.length;

  const progress = new Progress({
    label: "Searching playlist…",
    total,
    color: chalk.yellow,
  });

  const result = await searchSongs(tracks, options, () => progress.increment());

  progress.done();

  return result;
};

export async function searchType<
  TType extends Spotify.Type,
  TOptions extends SpotiOptions,
>(
  type: TType,
  data: Spotify.ModelOf<TType>,
  options?: TOptions
): Promise<SearchResult[]> {
  const callees: { [TType in Spotify.Type]: SearchOf<TType> } = {
    [Spotify.Type.ALBUM]: searchNoop,
    [Spotify.Type.ARTIST]: searchNoop,
    [Spotify.Type.FEATURES]: searchNoop,
    [Spotify.Type.PLAYLIST]: searchPlaylist,
    [Spotify.Type.TRACK]: searchTrack,
    [Spotify.Type.USER]: searchNoop,
  };

  const callee = callees[type];

  return callee<TOptions>(data, options);
}
