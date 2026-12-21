# Missing info: real stats, no pointless buttons

## Why
Manage → Missing info should be a quick health check: what is missing per kind of data, what can still be fetched, and what YouTube no longer has. Today buttons show even when nothing is left (comments), counts are hidden (transcripts, comments), and deleted videos/channels are retried forever (details, art).

## Goals
- One stat line per row; a fetch button only when its count > 0, else "Complete".
- Gone-from-YouTube counted, shown quietly, never retried.
- Counts only. No lists of gone items (non-goal).

## Anti-goals
Helper paragraphs, coloured badges, cards, progress bars: the UI stays quiet and YouTube-familiar (docs/development.md Conventions).

## Approaches
1. **Chosen:** remember "gone" per item (DB flag for videos and channels, as comments/captions already do with files/rows), cache the expensive comment scan in memory.
2. Count only, keep retrying gone items: fewer changes, but "Fetch N" never reaches 0 for deleted videos.
3. Store a has-comments flag at scan time: fastest counts, but touches the scanner and info.json parsing; too broad.

## Design
Rows and lines (numbers illustrative):
```
Video details   5,008 complete · 12 gone from YouTube            Complete
Channel art     212 of 230 · 15 missing · 3 gone                 [Get 15 from YouTube]
Transcripts     4,100 searchable · 600 none on YouTube · 320 not tried  [Save list] [Fetch 320]
  Transcribe    920 videos without any text                      [Transcribe 920]
Comments        4,812 saved · 140 off or gone · 68 missing       [Save list] [Fetch 68]
Liked order     unchanged
```
- Running jobs keep their current progress line in place of the stats.
- Zero parts of a line are left out ("· 0 gone" never shows).

Backend:
- `video.gone_from_youtube` and `channel.gone_from_youtube` (BOOLEAN DEFAULT 0), added in migration-service like the other ALTER TABLEs and in schema.prisma.
- Details fetch: a yt-dlp error matching GONE and not LIMITED (caption-fetcher.ts) sets the video flag; gone videos are excluded from `toFetch` and the fetch job; stats add `gone`.
- Channel art: same for a channel (terminated / does not exist); excluded from `missingEither`; summary adds `gone`.
- Comments: `GET /api/videos/comments/status` → `{ videos, saved, none, missing, checking }`. `missing` from `missingComments()`, computed in the background on first request and kept in memory; cleared after a comment fetch finishes and after a library scan. `none` = `null` files for videos on disk.
- Transcripts: no backend change; the UI shows `none` and `untried`.

## Left to the builder
Exact wording within the style rules; GONE regex coverage for channel errors (extend only if a channel error clearly isn't matched).
