import { createProcessExitAbort } from "./process"
import { resolveRoot } from "./path";
import { execa, type ResultPromise } from "execa";
import { getPoetryBin } from "./dependencies";
import { getConfigurationKey } from "./configuration";
import { sleep } from './promise';
import { type SpotiApiConfiguration } from "../types/configuration";
import { once, trimEnd } from 'lodash-es';
import fetch from 'node-fetch';
import { isDebuggingEnabled } from "./console";

const API_ENTRY = 'api.main:api';

export const API_ENDPOINT = {
  health: '/health',
  analyze: '/analyze',
} as const;

export const API_DEFAULTS: Required<Omit<SpotiApiConfiguration, 'enabled'>> = {
  host: '127.0.0.1',
  max: 4,
  model: 'maest' as const,
  percentile: 0.66,
  port: 8000,
  sample: 20,
  timeout: 30_000,
};


const { setApiUrl, getApiUrl } = (() => {
  let url: string = `http://${API_DEFAULTS.host}:${API_DEFAULTS.port}`;

  const setApiUrl = (value: string): void => {
    url = value;
  };

  const getApiUrl = (): string => {
    return url;
  }

  return { setApiUrl, getApiUrl };
})();

async function waitForStartup(
  base: string,
  timeout: number,
): Promise<void> {
  const deadline = Date.now() + timeout;
  const health = new URL(`${trimEnd(base, '/')}${API_ENDPOINT.health}`);

  while (Date.now() < deadline) {
    try {
      const response = await fetch(health, {
        signal: AbortSignal.timeout(1_000),
      });

      if (response.ok) return;
    } catch {
      // Server hasn't finished starting yet.
    }

    await sleep(200);
  }

  throw new Error(
    `API failed to start within ${timeout}ms.`,
  );
}

async function catchEarlyExit<TProcess extends ResultPromise<{ stdio?: 'inherit' }>>(api: TProcess): Promise<void> {
  return api.then(
    () => {
      throw new Error('API exited unexpectedly.');
    },
    (error) => {
      throw new Error(
        `API startup failed: ${error.message}`,
        { cause: error },
      );
    },
  );
}

export const startApi = once(async (): Promise<[string, () => boolean]> => {
  const host = getConfigurationKey('api.host') ?? API_DEFAULTS.host;
  const port = getConfigurationKey('api.port') ?? API_DEFAULTS.port;
  const timeout = getConfigurationKey('api.timeout') ?? API_DEFAULTS.timeout;
  const poetry = getPoetryBin();
  const abort = createProcessExitAbort();
  const debugging = isDebuggingEnabled('api');
  const base = `http://${host}:${port}`;

  setApiUrl(base);

  const api = execa(
    poetry,
    [
      'run',
      'uvicorn',
      API_ENTRY,
      '--host',
      host,
      '--port',
      `${port}`,
      '--no-access-log',
    ],
    {
      cleanup: true,
      cancelSignal: abort.signal,
      cwd: resolveRoot(),
      stdio: debugging ? 'inherit' : undefined,
      killDescendants: true,
      windowsHide: true,
    },
  );

  const done = (): boolean => api.kill();

  await Promise.race([
    waitForStartup(base, timeout),
    catchEarlyExit(api),
  ]);

  return [base, done];
});

export { getApiUrl };
