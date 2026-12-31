export interface RetryHandlers {
  before?: (payload: { attempt: number; retried: boolean }) => void;
  after?: (payload: {
    error?: Error;
    attempt: number;
    retrying: boolean;
  }) => boolean | void;
}

export type PromiseCallback<TReturn = unknown> = (
  signal: AbortSignal
) => Promise<TReturn>;

export type PromiseCallbackReturnType<TCallback extends PromiseCallback> =
  Awaited<ReturnType<TCallback>>;

export type AwaitedPromiseCallbacks<TCallbacks extends readonly PromiseCallback[]> = {
  [TKey in keyof TCallbacks]: TCallbacks[TKey] extends (
    signal: AbortSignal
  ) => infer TReturn
    ? Awaited<TReturn>
    : never;
};
