<p align="center">
  <img src="frontend/public/favicon.svg" width="64" alt="">
</p>

<h1 align="center">yui</h1>

<p align="center">Watch your yt-dlp archive like it's YouTube.</p>

<p align="center">
  <img src="docs/screenshots/home.png" alt="Home" width="800">
</p>

## Features

- Channels, liked videos and the latest uploads, with thumbnails and channel art
- Only on yui: the videos YouTube no longer has
- Resume where you left off, mark videos watched, and a searchable watch history
- Installs as an app (Add to Home Screen / Install), with lock screen and media key controls
- Search titles, channels and descriptions, and what's said in videos: from your subtitle files, captions fetched from YouTube, or transcribed on your server with Whisper
- Scans on demand or on a schedule, reading yt-dlp's `.info.json` files
- Optional downloader for channels, playlists and single videos
- Optional password

## Install

```yaml
# docker-compose.yml
services:
  yui:
    build: https://github.com/i3p9/yui-test.git
    ports:
      - "3001:3001"
    volumes:
      - ./data:/data
      - /path/to/videos:/media:ro
    restart: unless-stopped
```

```sh
docker compose up -d
```

Open http://localhost:3001 and add `/media` (or a folder inside it) as a library.
Updating and backups are in [docs/deployment.md](docs/deployment.md).

## Configuration

| Variable            | Default |                                                     |
| ------------------- | ------- | --------------------------------------------------- |
| `AUTH_PASSWORD`     |         | Password for the web UI                             |
| `DOWNLOADS_ENABLED` | `true`  | `false` hides the Downloads page                    |
| `DOWNLOAD_COMMENTS` | `true`  | `false` stops saving comments with downloads        |
| `SPONSORBLOCK`      | `true`  | `false` stops skipping sponsor segments             |
| `PREVIEWS`          | `true`  | `false` stops making seek-bar preview thumbnails    |
| `DATA_DIR`          | `/data` | Where yui keeps its config, database and thumbnails |

## Folder layout

yui expects one folder per channel and finds videos by the ID in brackets, which is
how yt-dlp names files by default:

```
Channel Name/20240101 - Title [dQw4w9WgXcQ].mp4
Channel Name/20240101 - Title [dQw4w9WgXcQ].info.json
```

Titles and dates come from the `.info.json`. For videos without one, Manage can fetch
the details from YouTube. Folders starting with `.` or containing a `.ignore` file are
skipped.

## Downloads

To let yui download, remove `:ro` from the media mount, then paste a channel, playlist
or video link on the Downloads page. If you already download with yt-dlp, you can
import your URL lists and `archive.txt`. See [docs/downloads.md](docs/downloads.md).

## Development

Needs Node.js 24, pnpm 10, ffmpeg and yt-dlp.

```sh
make install
make dev    # http://localhost:3000
```

More in [docs/development.md](docs/development.md).

## License

MIT
