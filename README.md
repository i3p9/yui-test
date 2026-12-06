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
- Resume where you left off
- Search titles, channels and descriptions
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
      - ./config:/config
      - ./data:/data
      - ./thumbnails:/app/.thumbnails
      - ./metadata:/app/.metadata
      - /path/to/videos:/media:ro
    environment:
      - CONFIG_PATH=/config/config.json
      - DATABASE_URL=file:/data/yui.db
    restart: unless-stopped
```

```sh
docker compose up -d
```

Open http://localhost:3001 and add `/media` (or a folder inside it) as a library.

## Configuration

| Variable | Default | |
|---|---|---|
| `AUTH_PASSWORD` | | Password for the web UI |
| `DOWNLOADS_ENABLED` | `true` | `false` hides the Downloads page |

## Folder layout

yui finds videos by the ID in brackets, which is how yt-dlp names files by default:

```
Channel Name/20240101 - Title [dQw4w9WgXcQ].mp4
```

Folders starting with `.` or containing a `.ignore` file are skipped.

## Downloads

To let yui download, remove `:ro` from the media mount, add a channel or playlist on the
Downloads page, and run it. Don't point yui and another downloader at the same channel.
If you already use yt-dlp, you can import your URL lists and `archive.txt`. See the
[downloader guide](docs/feature/downloader/README.md).

## Development

Needs Node.js 24, pnpm 10, ffmpeg and yt-dlp.

```sh
make install
make dev    # http://localhost:3000
```

## License

MIT
