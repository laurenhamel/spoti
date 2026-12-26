# `spoti`

> Yet another Spotify music downloader and CLI for music library management

## Overview

Spoti is a CLI tool that allows you to download Spotify tracks and playlists and manage your music library. Use Spoti to download or sync music, get information about a Spotify URL, search YouTube for one or more Spotify tracks, tag or sanitize your music library, and more. See the [usage](#usage) guide for more details. Downloading works by:

1. Retrieving information from Spotify for the desired track(s)
2. Searching for the matching track(s) on YouTube Music
3. Downloading the track(s) from YouTube via `yt-dlp`
4. Converting the track(s) to `*.mp3` file(s) (or your preferred audio format) via `ffmpeg`
5. Adding ID3v2 tags to all track(s) using the Spotify information

## Prerequisites

- `nvm`
- `node` (v26)
- `yarn` (v3.10)
- `pyenv`
- `python`
- `poetry`
- `ffmpeg`
- `ffprobe`
- `yt-dlp`
- `chromium` (for `playwright`)

## Getting Started

1. Install the `npm` package globally:
   ```sh
   npm i -g spoti
   ```
2. Run the `spoti` CLI from anywhere:
   ```sh
   spoti --help
   ```

## Usage

The `spoti` CLI supports the following commands:

### `configure`

Get or set Spoti user configurations.

```sh
spoti configure [options] [key] [value]
```

| Argument  | Description                             |
| --------- | --------------------------------------- |
| `[key]`   | A Spoti configuration key (optional).   |
| `[value]` | A Spoti configuration value (optional). |

| Option        | Description                                 |
| ------------- | ------------------------------------------- |
| `--clean`     | Removes entries from the user configuration |
| `--inspect`   | Removes entries from the user configuration |
| `--help`/`-h` | Display help for command                    |

### `download`

Download tracks from a Spotify URL. Currently, supports `/track/{id}` and `/playlist/{id}` endpoints.

```sh
spoti download [options] <url>
```

| Argument | Description                                       |
| -------- | ------------------------------------------------- |
| `<url>`  | A spotify URL to download tracks from (required). |

| Option          | Description                                       |
| --------------- | ------------------------------------------------- |
| `--force`       | Force download and overwrite existing files       |
| `--format`/`-f` | The output audio file format (default: mp3)       |
| `--verbose`     | Output more information to the console            |
| `--no-cache`    | Disables using cached search results              |
| `--no-convert`  | Skips `ffmpeg` file conversions after downloading |
| `--no-prefixes` | Disallow prefixes in file names                   |
| `--no-suffixes` | Disallow suffixes in file names                   |
| `--no-tag`      | Skips ID3 tagging after downloading               |
| `--help`/`-h`   | Display help for command                          |

### `info`

Retrieve information about a Spotify URL. Currently, supports `/track/{id}` and `/playlist/{id}` endpoints.

```sh
spoti info <url>
```

| Argument | Description                                       |
| -------- | ------------------------------------------------- |
| `<url>`  | A spotify URL to download tracks from (required). |

| Option        | Description                            |
| ------------- | -------------------------------------- |
| `--verbose`   | Output more information to the console |
| `--help`/`-h` | Display help for command               |

### `library`

Retrieve information about your music library.

```sh
spoti library [options] [file]
```

| Argument | Description                                      |
| -------- | ------------------------------------------------ |
| `[file]` | An audio file or Spoti metadata file (optional). |

| Option        | Description                                          |
| ------------- | ---------------------------------------------------- |
| `--more`      | Output ID3 tags and calculate real duration (slower) |
| `--verbose`   | Output more information to the console               |
| `--no-cache`  | Disables using cached search results                 |
| `--help`/`-h` | Display help for command                             |

### `rename`

Renames files in your music library to reflect its Spotify track metadata (e.g., `{artists} - {title}`)

```sh
spoti rename [options] [file]
```

| Argument | Description                                      |
| -------- | ------------------------------------------------ |
| `[file]` | An audio file or Spoti metadata file (optional). |

| Option        | Description                              |
| ------------- | ---------------------------------------- |
| `--dry`       | Perform a dry run without making changes |
| `--verbose`   | Output more information to the console   |
| `--no-cache`  | Disables using cached search results     |
| `--help`/`-h` | Display help for command                 |

### `sanitize`

Sanitizes files in your music library.

```sh
spoti sanitize [options] [file]
```

| Argument | Description                                      |
| -------- | ------------------------------------------------ |
| `[file]` | An audio file or Spoti metadata file (optional). |

| Option        | Description                                      |
| ------------- | ------------------------------------------------ |
| `--clean`     | Clean temporary files instead of sanitizing them |
| `--dry`       | Perform a dry run without making changes         |
| `--verbose`   | Output more information to the console           |
| `--no-cache`  | Disables using cached search results             |
| `--help`/`-h` | Display help for command                         |

### `sort`

Sorts files in your music library into folders using the given format (e.g., `{year}/{genre}/{file}`).

```sh
spoti sort [options] <format> [file]
```

The format's `{placeholder}` values can support:

1. Nested path selection (for objects and arrays)
2. Regular expression pattern filtering (for strings and arrays of strings)

These positional expressions can be passed using the following syntax:

```txt
{<tag>(|<path>)?(|<pattern>)?}
```

For example, to select the first genre in the parsed list of genres, only including genres with word characters (e.g., `House` is valid but `House: Latin` is not):

```txt
{genres|0|^[\w]+$}
```

The supported list of placeholders includes:

- `{album}`
- `{album-artist}`
- `{album-artists}`
- `{artist}`
- `{duration}`
- `{ext}`
- `{genre}`
- `{genres}`
- `{id}`
- `{isrc}`
- `{song}`
- `{track-number}`
- `{year}`
- `{file}`

| Argument   | Description                                      |
| ---------- | ------------------------------------------------ |
| `<format>` | The desired file/folder format (required).       |
| `[file]`   | An audio file or Spoti metadata file (optional). |

| Option        | Description                              |
| ------------- | ---------------------------------------- |
| `--dry`       | Perform a dry run without making changes |
| `--verbose`   | Output more information to the console   |
| `--no-cache`  | Disables using cached search results     |
| `--help`/`-h` | Display help for command                 |

### `search`

Searches tracks in a given Spotify URL on YouTube. Currently supports `/track/{id}` and `/playlist/{id}` endpoints.

```sh
spoti search [options] <url>
```

| Argument | Description                                                     |
| -------- | --------------------------------------------------------------- |
| `<url>`  | An Spotify URL with tracks to search for on YouTube (required). |

| Option        | Description                            |
| ------------- | -------------------------------------- |
| `--verbose`   | Output more information to the console |
| `--no-cache`  | Disables using cached search results   |
| `--help`/`-h` | Display help for command               |

### `sync`

Sync tracks from a Spotify URL to your music library. Currently supports `/track/{id}` and `/playlist/{id}` endpoints.

```sh
spoti sync [options] <query> [file]
```

| Argument  | Description                                                       |
| --------- | ----------------------------------------------------------------- |
| `<query>` | A Spoti metadata file or a Spotify URL (required).                |
| `[file]`  | A Spoti metadata file when `<query>` is a Spotify URL (optional). |

| Option          | Description                                       |
| --------------- | ------------------------------------------------- |
| `--force`       | Force download and overwrite existing files       |
| `--format`/`-f` | The output audio file format (default: mp3)       |
| `--init`        | Initialize the Spoti metadata file only           |
| `--verbose`     | Output more information to the console            |
| `--no-cache`    | Disables using cached search results              |
| `--no-convert`  | Skips `ffmpeg` file conversions after downloading |
| `--no-prefixes` | Disallow prefixes in file names                   |
| `--no-suffixes` | Disallow suffixes in file names                   |
| `--no-tag`      | Skips ID3 tagging after downloading               |
| `--help`/`-h`   | Display help for command                          |

### `tag`

Update the ID3 tags of your music library.

```sh
spoti tag [options] [file]
```

This includes built-in support for Maest (default) and Effnet machine learning models to help identify Discogs genre classifications where genre tags are missing otherwise.

> See [Maest](https://github.com/palonso/MAEST/blob/b667d608380b7e32dde28939fd2f09bbc8cf5e8c/models/discogs_labels.py) labels list.

| Argument | Description                                     |
| -------- | ----------------------------------------------- |
| `[file]` | A audio file or Spoti metadata file (optional). |

| Option        | Description                              |
| ------------- | ---------------------------------------- |
| `--dry`       | Perform a dry run without making changes |
| `--verbose`   | Output more information to the console   |
| `--no-cache`  | Disables using cached search results     |
| `--help`/`-h` | Display help for command                 |

## Contributing

1. Clone the repository:

   ```sh
   git clone https://github.com/laurenhamel/spoti
   ```

2. Use `nvm` to manage `node` version:

   ```sh
   nvm use
   ```

3. Use `pyenv` to manage `python` version:

   ```sh
   pyenv local
   poetry env use $(pyenv which python)
   ```

4. Install dependencies:

   ```sh
   yarn install
   poetry install
   ```

5. Run setup:

   ```sh
   yarn setup
   ```

6. Create a global `npm` link:

   ```sh
   npm link
   ```

7. Happy hacking!
