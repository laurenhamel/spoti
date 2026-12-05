/* eslint-disable @typescript-eslint/no-explicit-any */
import { type CacheScope } from "../types/cache";
import { type SpotiOptions } from "../types/configuration";
import { getConfigurationKey } from "./configuration";
import { resolveRoot } from "./path";
import {
  trimStart,
  zip,
  zipObject,
  merge,
  isArray,
  isBoolean,
  isObject,
} from "lodash-es";
import {
  readdirSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";
import { stringify } from "safe-stable-stringify";

const DEFAULT_CACHE_DIR = resolveRoot(".spoti/cache");

export class Cache {
  readonly dir: string;
  readonly ext: string;

  constructor(dir: string = DEFAULT_CACHE_DIR, ext: string = "json") {
    this.dir = dir;
    this.ext = trimStart(ext.toLowerCase(), ".");
    !existsSync(this.dir) && mkdirSync(this.dir, { recursive: true });
  }

  private get parse(): (value: string) => string {
    return this.ext === "json" ? JSON.parse : (value: string) => value;
  }

  private get stringify(): (value: unknown) => string {
    return this.ext === "json"
      ? (stringify as (value: unknown) => string)
      : (value: unknown) => `${value}`;
  }

  private merge(value: any, data: any): any {
    return isArray(value)
      ? [...value, ...data]
      : isObject(value)
        ? merge({}, value, data)
        : value + data;
  }

  private sanitize(key: string): string {
    return key.replace(/[:]/g, "__");
  }

  private read(key: string): any {
    return this.parse(readFileSync(this.path(key), { encoding: "utf-8" }));
  }

  private save(key: string, value: any): void {
    writeFileSync(this.path(key), this.stringify(value));
  }

  path(key: string): string {
    return join(this.dir, `${this.sanitize(key)}.${this.ext}`);
  }

  get keys(): string[] {
    const files = readdirSync(this.dir, { encoding: "utf-8" });
    return files.map((file) => basename(file, `.${this.ext}`));
  }

  get values(): any[] {
    return this.keys.map((key) => this.read(key));
  }

  get entries(): [string, any][] {
    return zip(this.keys, this.values) as [string, any][];
  }

  get data(): Record<string, any> {
    return zipObject(this.keys, this.values);
  }

  has(key: string): boolean {
    return this.keys.includes(this.sanitize(key));
  }

  get<TType = any>(key: string): TType | undefined {
    return this.has(key) ? this.read(key) : undefined;
  }

  set(key: string, value: any): void {
    this.save(key, value);
  }

  update(key: string, value: any): void {
    this.save(key, this.merge(this.get(key), value));
  }

  scope(scope: CacheScope): InstanceType<typeof Cache> {
    const dir = resolve(DEFAULT_CACHE_DIR, scope);
    return new Cache(dir);
  }

  enabled<TOptions extends SpotiOptions & { cache?: boolean }>(
    scope?: CacheScope,
    options?: TOptions
  ): boolean {
    const global = getConfigurationKey("cache");
    const setting = scope ? getConfigurationKey(`cache.${scope}`) : undefined;
    const configuration = isBoolean(global) ? global : undefined;
    const option = isBoolean(options?.cache) ? options.cache : undefined;
    return setting ?? option ?? configuration ?? true;
  }
}

export const cache = new Cache();
