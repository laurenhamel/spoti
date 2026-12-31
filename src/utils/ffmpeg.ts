import { getFfmpegBin } from "./dependencies";
import { getFileName } from "./path";
import { runSync } from "./process";
import { existsSync } from "node:fs";

export function convertFileFormat(
  src: string,
  dest: string,
  cwd?: string,
  type: "audio" | "video" = "audio"
): void {
  if (!existsSync(src)) return;

  const ffmpeg = getFfmpegBin();
  const codec = type === "video" ? "v" : "a";
  const input = getFileName(src, undefined, cwd);
  const output = getFileName(dest, undefined, cwd);

  runSync(
    ffmpeg,
    [
      "-i",
      input,
      "-y",
      ...(type === "audio" ? ["-vn"] : []),
      `-c:${codec}`,
      "libmp3lame",
      "-q:a",
      "0",
      output,
    ],
    {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
    }
  );
}
