# Development

You need Node.js 24, pnpm 10, ffmpeg and yt-dlp.

```sh
make install
make dev      # backend on :3001, frontend on http://localhost:3000
```

`make dev` applies database migrations, then starts both servers. Its data (config,
database, thumbnails) lives in `dev-data/` at the repo root, which git ignores.

To run a second copy next to it, for example against a test library:

```sh
cd backend && DATA_DIR=/tmp/yui-test PORT=3011 pnpm dev
cd frontend && API_PORT=3011 pnpm dev --port 3010
```

## Layout

```
backend/    Fastify API, scanner, downloader (TypeScript, Prisma, SQLite)
frontend/   React 19, Vite, Tailwind 4
docs/       Guides
```

All file locations come from `backend/src/lib/paths.ts`. Nothing else should build a
path into the data folder.

## How a scan works

The scanner walks each library and treats every top-level folder as a channel. It
picks up video files (`.mp4`, `.mkv`, `.webm` and a few others) whose name contains a
YouTube ID in brackets, and reads titles, dates and channels from the `.info.json`
beside them. Folders starting with `.` or containing a `.ignore` file are skipped.

A channel folder can hold an `overrides.txt` for videos without an `.info.json`:

```json
{ "force_channel_name": "Some Channel", "force_channel_id": "UC..." }
```

After walking, the scan reads subtitle files (`.vtt`, `.srt`) into the transcript
search index and makes thumbnails with ffmpeg for new videos. Unchanged files are
skipped, so repeat scans are fast.

Videos without a subtitle file can get YouTube's captions from Manage → Missing info →
Transcripts. They're saved in `data/transcripts/`, never next to the media, which may be
read-only. Videos YouTube has no captions for (or that are gone from YouTube) are remembered
and not asked for again. If YouTube refuses the server, expand the row's details and use
**Save list for yt-dlp** for `yt-dlp -a`; `<id>.en-orig.vtt` (or `.en.vtt`) files copied into
`data/transcripts/` are imported on the next Fetch without asking YouTube. Age-restricted videos
are skipped until YouTube cookies are added (Manage → YouTube cookies), which clears them to try
again, or you can reset skipped items from the row's details.

Comments. yt-dlp's `--write-comments` puts them in the video's `.info.json`; the watch page reads
them from there when it opens (`GET /api/videos/:id/comments`), so nothing is stored or scanned.
For your own scripts: `--write-comments --extractor-args "youtube:max_comments=200,100,100,5;comment_sort=top"`.
Videos saved without them: Manage → Missing info → Comments → **Fetch** does it on the server,
one video about every 30 seconds, and stops if YouTube keeps refusing. To do it elsewhere, expand
the row's details and use **Save list for yt-dlp**, then run
`yt-dlp --skip-download --no-write-info-json --write-comments --print-to-file "%(comments)j" "%(id)s.json" -a missing-comments.txt`
(with the extractor args above) and copy the `<id>.json` files into `data/comments/`. They're read
when the info.json beside the video has no comments; a file is never asked for again.

Videos still without text can be transcribed on the server with whisper.cpp from Manage →
Missing info → Transcripts (shown as the primary action once captions are fetched, or inside the
row's details). The image includes the program; the English model (about 60 MB) is downloaded into
`data/whisper/` on the first run. It works through one video at a time at low priority. For local
development, `brew install whisper-cpp`.

## Database

The schema is in `backend/prisma/schema.prisma`. To change it:

```sh
cd backend && pnpm prisma migrate dev --name what_changed
```

Commit the generated migration. `make dev` and the Docker image apply pending
migrations on start.

## Checks

```sh
cd backend && pnpm test
cd frontend && pnpm build
```

## Conventions

- Keep code small. An optional feature gets a switch to turn it off.
- UI: sentence case, no helper text unless leaving it out loses data, one level of
  grouping, numbers only where you can act on them.
- Commit messages are one line: `type: short lowercase summary`
  (`feat`, `fix`, `docs`, `refactor`).
