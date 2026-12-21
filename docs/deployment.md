# Deployment

## Where things live

yui keeps everything it owns in one folder, `/data` in the container:

```
data/
  config.json          your folders and scan schedule (edited on the Manage page)
  yui.db               library index, watch progress, download sources
  thumbnails/          generated thumbnails and channel art
  previews/            seek-bar preview sprites (made in the background)
  metadata/            details fetched from YouTube
  downloads/           downloader archive.txt, cookies and logs
  scan-schedule.json   when the next automatic scan runs
```

Your videos are mounted separately (for example on `/media`) and never written to
unless you remove `:ro` to let yui download.

Settings that belong to the deployment rather than the library are environment
variables: `AUTH_PASSWORD`, `DOWNLOADS_ENABLED`, `SPONSORBLOCK`, `PREVIEWS`, `PORT` and `DATA_DIR`.

## Update

```sh
git pull
docker compose up -d --build
```

Database migrations run on start.

## Back up

Stop the container and copy `data/`:

```sh
docker compose down
cp -a data data-backup
docker compose up -d
```

The database uses SQLite's WAL mode, so copying `yui.db` alone while yui is running
can miss recent changes.

## Moving from the old layout

Before December 2026, yui used four folders (`config/`, `data/`, `thumbnails/`,
`metadata/`). To move:

```sh
docker compose down
cp -a data data-backup && cp -a config config-backup
mv config/config.json data/
mv thumbnails data/thumbnails
mv metadata data/metadata
[ -d config/.downloads ] && mv config/.downloads data/downloads
git pull && docker compose up -d --build
```

On first start yui rewrites the file paths stored in the database to the new
folders. If `config.json` had an `auth.password`, set `AUTH_PASSWORD` in
`docker-compose.yml` instead.

## Development

`make dev` keeps its data in `dev-data/` at the repo root (ignored by git). To run a
second copy alongside it, set `DATA_DIR`, `PORT` and, for the frontend, `API_PORT`.
