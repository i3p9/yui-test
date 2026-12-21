# Handoff

Where the work stands. Read this first in a new session; update it before you stop.
History lives in `git log`; keep this file short (current state and next steps only).

_Last updated: 2026-12-21_

## Now

Branch `missing-info-stats`, not pushed:
- fetchAPI sends `{}` on body-less POSTs: a reverse proxy turned empty POSTs into a 415 (seen on Transcripts → Stop).
- Manage → Missing info shows counts per row (missing / gone / not tried), buttons only when there's work.
- New migration: `gone_from_youtube` on video and channel. Docker runs it on start.

Branch `chapters-watched-installable-gone` (on top of `missing-info-stats`, not pushed), Session A (built in parallel, merged by hand; tests 58/58, both typechecks clean; each part checked in a browser separately, not all together):
- [x] Chapters: read from info.json on each `GET /api/videos/:id` (backend/src/services/chapters.ts), Plyr markers + list under the video (components/Chapters.tsx).
- [x] Watched state: `POST /api/progress/:id/watched` (completed + full position), unwatched = existing DELETE. ⋮ menu on cards (VideoGrid passes `onProgressChange`), WatchedMenu on the watch page, "Hide watched" chip on channel pages (`?hideWatched=1`, localStorage `yui_hide_watched`).
- [x] Installable app: manifest + icons in frontend/public, Media Session hook (hooks/useMediaSession.ts), prev/next = Older/Newer. No service worker.
- [x] Only on yui: `/only-on-yui` page, `GET /api/library/latest?gone=true` (gone video or gone channel). No availability checker: decided against extra YouTube requests.

Branch `sponsorblock-previews` (off `chapters-watched-installable-gone`, not pushed), Session B, two agents merged by hand; tests 65/65, both typechecks clean:
- [x] SponsorBlock: `GET /api/videos/:id/segments` (services/sponsorblock.ts, sha256 4-char prefix, 3s timeout, 6h memory cache, `SPONSORBLOCK=false`). hooks/useSponsorSkip.tsx skips "sponsor" only, "Skipped sponsor · Undo" pill. Checked in headless Chromium (desktop with controls showing/hidden, fullscreen layout, light theme, mobile 390px/360px; fixed light-theme colours to stay dark over video and tightened mobile bottom offset to `bottom-13 sm:bottom-16`).
- [x] Seek-bar previews: services/previews.ts + routes/previews.ts, `data/previews/<id>/sprite.jpg` + `thumbs.vtt`, nice 19, one at a time, filled at startup and after scans, open video jumps the queue; `failed` marker stops retries; `PREVIEWS=false`. Scan tests set PREVIEWS=false (fake mp4s raced temp-dir cleanup). Hover popup checked in headless Chrome (25% and 75% on the seek bar, distinct frames and timestamps).
- [ ] Not checked: native browser fullscreen on a real display (headless Chrome denies `requestFullscreen`; tested with Plyr's fullscreen layout class and confirmed the portal mounts inside `.plyr`, which Plyr takes fullscreen on desktop/Android, not iOS native AVPlayer); generation time on the NAS (~5-7s per 6 min 1080p VP9 on the Mac). Previews appear on the second visit (no polling). One unexplained test failure seen once right after the fix, then 6 clean runs.
Branch `history-page` (on top of `chapters-watched-installable-gone`, not pushed), Session B:
- [x] History page `/history` (nav item after Only on yui): `GET /api/progress/history?page&limit&q` lists every watch_progress row (started or finished, not missing on disk), last watched first; q matches title or channel. Card ⋮ → "Remove from watch history" = existing DELETE. Test in watched.test.ts; checked headless at 1280 and 390 wide.

## In progress on the NAS (user's side)

- [ ] Push `missing-info-stats` and `chapters-watched-installable-gone`, merge into main, deploy on the NAS (`git pull && docker compose up -d --build`).
- [ ] Comments backfill: Fetch from YouTube was started; it reads every info.json first ("Checking every video…", a few minutes). If it stops with "YouTube is limiting requests", use Save list for yt-dlp and the Mac command in docs/development.md, then copy the `<id>.json` files into `data/comments/`.
- [ ] Captions: Whisper stopped with ~144 left (cause unknown, check `docker compose logs | grep -i whisper`). Try Transcripts → Fetch from YouTube first (after deploying, so the rate-limit fix is in). Don't run the caption and comment fetches at the same time.
- [ ] NAS download script (`download_videos.service`, daily 02:00): captions options are in (`--write-subs --write-auto-subs --sub-langs "en.*" --ignore-errors`). Confirm `--write-comments --extractor-args "youtube:max_comments=200,100,100,5;comment_sort=top"` is in COMMON_OPTS, then test on a new video (`sudo systemctl start --no-block download_videos.service`) and check its folder for `.en-orig.vtt` and comments in the `.info.json`.

## Landing page

- Merged (PR #20). [ ] User: Settings → Pages → Source: GitHub Actions, then run the workflow once.
- Repo URL `i3p9/yui-test` is hard-coded in `docs/site/index.html`; change it if the repo is renamed.

## Next

Session A and the History page: done 2026-12-21 (see Now). Next: SponsorBlock.

Session B
- [x] History page: watched videos newest first, search, remove. Needs watched state.
- [x] SponsorBlock and seek-bar previews (see Now).

Later

- [ ] If the comment count check is slow on the NAS: read only the start of each info.json in `missingComments()` (backend/src/services/comments.ts).
- [ ] docs/deployment.md: a short "what's in data/ and moving to another machine" section (stop container, copy `data/`, keep the same mount paths).
- [ ] Maybe: show the data folder's size in Manage.

## Notes for the next session

- History: the mobile bottom nav now has 5 items (Home, Channels, Liked, Only on yui, History); fits at 390 wide, not checked narrower. No "clear all history" button.

- Session A loose ends: chapter title only shows in Plyr's tooltip on the exact start second (YouTube-style needs an overlay); no current-chapter highlight; marks are Plyr's faint ticks. "Up next" sidebar and Continue watching row have no watched menu/bars. iOS likely pauses video in the background (no workaround). Not tested on a real phone. The nav now has "Only on yui" (label wraps to two lines on desktop; check mobile bottom nav).
- Watched/History: marking watched sets `lastWatchedAt` to now; unwatched deletes the row; replaying a watched video recomputes `completed` (>95%) on the next save, so it can turn unwatched again.
- Test copy DB: run `DATA_DIR=/tmp/x npx prisma migrate deploy` first; without DATA_DIR, prisma.config.ts writes to `dev-data/`. Library entries in config.json need `"skip": false`.
- Comments aren't in the database. Sources, first non-empty wins: `<video>.info.json` beside the video, `data/comments/<id>.json` (`null` = none on YouTube, never asked again), the info.json yui fetched.
- YouTube refuses the translated "en" auto-caption track (429); yui asks for `en-orig` first. An "en" subtitle error in yt-dlp logs is expected.
- Rate-limit errors say "Video unavailable … rate-limited", so LIMITED is checked before GONE (backend/src/services/caption-fetcher.ts).
- Behind a reverse proxy, a body-less POST can reach Fastify with body headers and no Content-Type, which returns 415. `fetchAPI` now sends `{}` as JSON on every non-GET without a body (frontend/src/lib/api.ts).
- Videos and channels carry `gone_from_youtube`, set only when yt-dlp's error matches GONE and not LIMITED (caption-fetcher.ts). Gone items are counted in Manage → Missing info and never fetched again; to retry one, set the column back to 0.
- Comment counts in Missing info come from a check over every info.json, kept in memory (comments.ts `commentStatus`) and dropped after a comment fetch or a scan.
