import pkg from "../../../package.json";
import { getConfigurationKey } from "../../utils/configuration";
import { PolicyAdapter, RetryAdapter, HeaderAdapter } from "../adapters";
import {
  RestApi,
  RestApiMethod,
  type RestApiInstance,
  type RestApiRequestMethod,
} from "../factories";

const DISCOGS_USER_AGENT = `${pkg.name}/${pkg.version} +${pkg.homepage}`;

export type DiscogsApiRequestMethod = RestApiRequestMethod;

const DiscogsApiService = new RestApi({
  api: "	https://api.discogs.com",
  debug: "discogs",
  endpoints: {
    searchQuery: {
      method: RestApiMethod.GET,
      path: "/database/search?type=release&q={q}",
    },
    searchTrack: {
      method: RestApiMethod.GET,
      path: "/database/search?type=release&track={track}&artist={artist}",
    },
  },
  adapters: {
    policy: new PolicyAdapter({
      rateLimit: {
        limit: 60,
        interval: 60_000,
      }
    }),
    retry: new RetryAdapter(),
    headers: new HeaderAdapter({
      headers: () => {
        const key = getConfigurationKey('discogs.api.key');
        const secret = getConfigurationKey('discogs.api.secret');

        return {
          "User-Agent": DISCOGS_USER_AGENT,
          "Authorization": `Discogs key=${key}, secret=${secret}`,
        };
      },
    }),
  },
});

export const DiscogsApi = DiscogsApiService as RestApiInstance<
  typeof DiscogsApiService
>;
