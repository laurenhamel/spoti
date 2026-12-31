import { type PerformanceTimer, type PerformanceMarker, type PerformanceSummary } from "../types/performance";
import { performance } from "node:perf_hooks";
import { map, sum, sortBy } from 'lodash-es';
import { isDebuggingEnabled } from "./console";
import chalk from 'chalk';

export class Performance {

  private static readonly markers = new Map<string, PerformanceMarker>();
  private static readonly timers = new Map<string, PerformanceTimer[]>();

  private static __id = 0;

  private static id(): number {
    return ++this.__id;
  }

  private static save(name: string, timer: PerformanceTimer): void {
    const timers = this.timers.get(name) ?? [];
    timers.push(timer);
    this.timers.set(name, timers);
  }

  static start(name: string): () => void {
    const id = this.id();
    const start = `${name}:start:${id}`;
    const started = performance.now();
    performance.mark(start);
    this.markers.set(name, { id, name, started });
    return () => this.stop(name);
  }

  static stop(name: string): void {
    const marker = this.markers.get(name);

    if (!marker) return;

    const { id } = marker;
    const start = `${name}:start:${id}`;
    const end = `${name}:end:${id}`;
    const measure = `${name}:measure:${id}`;
    const ended = performance.now();
    performance.mark(end);
    
    const { duration } = performance.measure(measure, start, end);
    const timer = { ...marker, ended, duration };
    performance.clearMarks(start);
    performance.clearMarks(end);
    performance.clearMeasures(measure);
    this.markers.delete(name);
    this.save(name, timer);
  }

  static kill(): void {
    const ended = performance.now();

    for (const [name, marker] of this.markers.entries()) {
      const { id, started } = marker;
      const start = `${name}:start:${id}`;
      const duration = ended - started;
      performance.clearMarks(start);
      const timer = { ...marker, ended, duration };
      this.save(name, timer);
    }

    this.markers.clear();
  }

  private static summary(): PerformanceSummary[] {
    return Array.from(this.timers.entries()).map(([name, timers]) => {
      const count = timers.length;
      const durations = map(timers, 'duration');
      const total = sum(durations);
      const average = total / count;
      const min = Math.min(...durations);
      const max = Math.max(...durations);
      const latest = durations[durations.length - 1];

      return {
        name,
        count,
        total,
        average,
        min,
        max,
        latest,
        timers,
      };
    });
  }

  static report(sorting: 'name' | 'total' | 'average' = 'total'): string {
    const summaries = this.summary();

    if (!summaries.length) return 'No performance metrics to report.';

    const sorted = sortBy(summaries, sorting);

    return sorted.map((summary) => {
      const { name, count } = summary;
      const calls = count + 'x';
      const total = summary.total.toFixed(3) + 'ms';
      const average = summary.count.toFixed(3) + 'ms';
      const suffix = count > 1 ? ` total (${calls}, average ${average})` : '';
      return `${name}: ${total}${suffix}`;
    }).join('\n');
  }

  static flush(sorting: 'name' | 'total' | 'average' = 'total'): string {
    this.kill();
    const output = this.report(sorting);
    this.reset();
    return output;
  }

  static log(sorting: 'name' | 'total' | 'average' = 'total') {
    if (!isDebuggingEnabled('performance')) return;
    console.log();
    console.log(chalk.dim(this.flush(sorting)));
  }

  static reset(): void {
    for (const [name, marker] of this.markers.entries()) {
      const { id } = marker;
      const start = `${name}:start:${id}`;
      performance.clearMarks(start);
    }

    this.markers.clear();
    this.timers.clear();
  }
}
