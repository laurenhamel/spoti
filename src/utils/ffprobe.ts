import { getFfprobeBin } from "./dependencies";
import { getFileName } from "./path";
import { runSync } from "./process";
import { existsSync } from "node:fs";

export function getFileDuration(path: string, cwd?: string): number {
  if (!existsSync(path)) return 0;

  const ffprobe = getFfprobeBin();
  const name = getFileName(path, undefined, cwd);

  const stdout = runSync(
    ffprobe,
    [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      `${name}`,
    ],
    {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
    }
  );

  return parseFloat(stdout.trim()) * 1000;
}
