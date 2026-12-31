export interface PerformanceSummary {
  /** Timer name */
  name: string;
  /** Total number of timer runs (i.e., same as `timers.length`) */
  count: number;
  /** List of timer runs */
  timers: PerformanceTimer[];
  /** Total runtime in milliseconds */
  total: number;
  /** Average runtime in milliseconds */
  average: number;
  /** Minimum runtime in milliseconds */
  min: number;
  /** Maximum runtime in milliseconds */
  max: number;
  /** Latest runtime in milliseconds */
  latest: number;
}

export interface PerformanceMarker {
  /** Unique numeric identifier */
  id: number;
  /** Timer name */
  name: string;
  /** Start time */
  started: number;
}

export interface PerformanceTimer extends PerformanceMarker {
  /** End time */
  ended: number;
  /** Duration in milliseconds */
  duration: number;
}
