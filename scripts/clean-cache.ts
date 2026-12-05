import { resolveRoot } from "../src/utils/path";
import chalk from "chalk";
import { globSync } from "glob";
import { readFileSync, rmSync } from "node:fs";
import { relative } from "node:path";
import yargs from "yargs";
import { hideBin } from "yargs/helpers";

const CACHE = resolveRoot(".spoti/cache");

const { dry = false } = yargs(hideBin(process.argv)).parseSync();

const files = globSync(`${CACHE}/**/*.json`, { nodir: true });

const dirty: string[] = [];

for (const file of files) {
  const raw = readFileSync(file, "utf8");

  // Locates cache files that were not stringified with adequate depth.
  if (/"\[(Object|Array)\]"/.test(raw)) {
    dirty.push(file);
  }
}

console.log(
  `Cleaning ${chalk.magenta(dirty.length)} of ${chalk.blue(files.length)} files...`
);

if (!dry) {
  dirty.forEach((file) => {
    console.log(chalk.dim(`${chalk.red("𐄂")} ${relative(CACHE, file)}`));
    rmSync(file);
  });
} else {
  console.log();
  console.log(chalk.blue("This was a dry run! No changes have been made."));
}
