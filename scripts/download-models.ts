
import {
  mkdir,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { resolveRoot } from "../src/utils/path";
import yargs from 'yargs';
import { hideBin } from 'yargs/helpers';

import {  resolve } from "node:path";

interface Asset {
  filename: string;
  url: string;
}

const MODELS = resolveRoot('models/');

const ASSETS: Asset[] = [
  {
    filename: "discogs-effnet-bs64-1.pb",
    url: "https://essentia.upf.edu/models/feature-extractors/discogs-effnet/discogs-effnet-bs64-1.pb",
  },
  {
    filename: "genre_discogs400-discogs-effnet-1.pb",
    url: "https://essentia.upf.edu/models/classification-heads/genre_discogs400/genre_discogs400-discogs-effnet-1.pb",
  },
  {
    filename: "genre_discogs400-discogs-effnet-1.json",
    url: "https://essentia.upf.edu/models/classification-heads/genre_discogs400/genre_discogs400-discogs-effnet-1.json",
  },
  {
    filename: "discogs-maest-30s-pw-2.pb",
    url: "https://essentia.upf.edu/models/feature-extractors/maest/discogs-maest-30s-pw-2.pb",
  },
  {
    filename: "genre_discogs400-discogs-maest-30s-pw-1.pb",
    url: "https://essentia.upf.edu/models/classification-heads/genre_discogs400/genre_discogs400-discogs-maest-30s-pw-1.pb",
  },
  {
    filename: "genre_discogs400-discogs-maest-30s-pw-1.json",
    url: "https://essentia.upf.edu/models/classification-heads/genre_discogs400/genre_discogs400-discogs-maest-30s-pw-1.json",
  },
  {
    filename: "discogs-maest-30s-pw-2.pb",
    url: "https://essentia.upf.edu/models/feature-extractors/maest/discogs-maest-30s-pw-2.pb",
  },
  {
    filename: "genre_discogs400-discogs-maest-30s-pw-1.pb",
    url: "https://essentia.upf.edu/models/classification-heads/genre_discogs400/genre_discogs400-discogs-maest-30s-pw-1.pb",
  },
  {
    filename: "genre_discogs400-discogs-maest-30s-pw-1.json",
    url: "https://essentia.upf.edu/models/classification-heads/genre_discogs400/genre_discogs400-discogs-maest-30s-pw-1.json",
  },
];

const { force = false } = yargs(hideBin(process.argv)).parseSync();

async function fileExists(path: string): Promise<boolean> {
  try {
    const file = await stat(path);
    return file.isFile() && file.size > 0;
  } catch {
    return false;
  }
}

async function downloadAsset(asset: Asset): Promise<void> {
  const destination = resolve(MODELS, asset.filename);
  const temporaryFile = `${destination}.download`;

  if (!force && await fileExists(destination)) {
    console.log(`Already downloaded: ${asset.filename}`);
    return;
  }

  console.log(`Downloading: ${asset.filename}`);

  try {
    const response = await fetch(asset.url);

    if (!response.ok) {
      throw new Error(
        `HTTP ${response.status}: ${response.statusText}`,
      );
    }

    const data = Buffer.from(await response.arrayBuffer());

    if (data.length === 0) {
      throw new Error("Downloaded file is empty.");
    }

    await writeFile(temporaryFile, data);
    await rename(temporaryFile, destination);

    const sizeMB = (data.length / 1024 / 1024).toFixed(2);

    console.log(`Downloaded: ${asset.filename} (${sizeMB} MB)`);
  } catch (error) {
    await rm(temporaryFile, { force: true });

    throw new Error(
      `Failed to download ${asset.filename}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}

async function main(): Promise<void> {
  console.log("Spoti model asset setup");
  console.log("=======================\n");

  await mkdir(MODELS, { recursive: true });

  for (const asset of ASSETS) {
    await downloadAsset(asset);
  }

  console.log("\nAll model assets are ready.");
  console.log(`Model directory: ${MODELS}`);
}

main().catch((error: unknown) => {
  console.error("\nModel download failed:");
  console.error(error);
  process.exitCode = 1;
});
