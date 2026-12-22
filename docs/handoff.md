# Handoff

Where the work stands. Read this first in a new session; update it before you stop.
History lives in `git log`; keep this file short (current state and next steps only).

_Last updated: 2026-12-22_

## Now

Watch page video-switch crash fix (committed on `missing-info-ux`):
- [x] Fixed blank screen when switching videos from the watch page (Older/Newer buttons or sidebar videos) in `frontend/src/pages/WatchPage.tsx`:
  - Root cause: `setVideo(null)` on `videoId` change unmounted `<Plyr />` inside `playerBox` before `plyr.destroy()` could unwrap `<video>` from `.plyr`, causing React to throw `NotFoundError: removeChild`.
  - Wrapped `<Plyr />` in its own keyed `<div>` (`key="player"` vs `key="skeleton"`) so React always removes a container it owns.
  - Stopped nulling `video` on video-to-video switch (pauses the outgoing player and updates in place when the next video arrives; clears `video` on fetch error; `saveProgress` uses `video?.videoId` so pausing the outgoing video saves under its own ID).
- [x] Verified: frontend `tsc -b` clean, backend `tsc --noEmit` clean, 66/66 backend tests passing, headless Chrome checked switching via sidebar, Older, Newer, rapid double-switch, Home -> Back, and 404 -> Back with 0 errors and screenshot checked.
- [ ] Not verified: live playback audio pause/resume with real playable video files on disk (dev-data sample stream was metadata-only in headless Chrome).

UX polish Pass 1 (committed on `missing-info-ux` as `5b7884b`):
- [x] Motion tokens, `prefers-reduced-motion`, browser surface polish (`index.css`), animated `Drawer` (with scroll lock + focus trap), viewport-aware animated `Menu`, animated `Toast`, `FadeImg`, `InlineConfirm`, and `ChipRow` / `ScrollShelf` horizontal overflow cues (`ui/index.tsx`).
- [x] Search UX (clear button, `/` shortcut hint, keyboard scroll-into-view, 16px mobile input) + single-line mobile bottom nav (`Layout.tsx`) + `VideoCard` / `ChannelAvatar` subtle hover & image fade-in.
- [x] Consistency & hardening: Undo toast on History, `HomePage` calm filter switching & Continue watching scroll cues, `ChannelVideosPage` & `LikedVideosPage` race guards + "Hide watched" empty-state & live removal, inline removal confirmation replacing `window.confirm()` (`LibraryManager`, `DownloadsPage`), Manage details expand motion, `CookiesRow` accent focus ring.

UX polish Pass 2 (committed on `missing-info-ux`):
- [x] Watch page (`WatchPage.tsx`, `Chapters.tsx`, `WatchedMenu.tsx`, `Comments.tsx`, `useSponsorSkip.tsx`): immediate loading state + stale-request guards on video-to-video switches, live active chapter highlight & current chapter title during playback, "Up next" sidebar watched progress bars + `⋮` watched menu with Undo toast, Undo toast on `WatchedMenu`, square SponsorBlock skip notice with entrance motion, consistent `"Show more"` / `"Show less"` description toggle, and collapsible mobile comments (`Hide` button + expand motion).
- [x] Layout-matched skeleton loaders on `ChannelsPage`, `ChannelVideosPage` initial load, and `SearchPage` (+ stale-request guard on `SearchPage`).
- [x] Verified: frontend typecheck (`tsc -b`) & production build (`vite build`) clean, 66/66 backend tests passing, headless Chrome screenshots checked on Watch (desktop dark/light, mobile dark), Channels, and Search (including skeleton state and clear button) with zero console/page errors.
- [ ] Not verified: live playback crossing chapter boundaries, live SponsorBlock skip pill in fullscreen, mobile comments expand/collapse on a video with comments, real iOS Safari tap/zoom, and OS `prefers-reduced-motion` toggle.

Previous work on branch `missing-info-ux` (off `main`, uncommitted):
- [x] Shared YouTube error classification (`backend/src/lib/youtube-errors.ts`) + DB migration (`video.details_status`, `channel.art_status`, safety-net in `MigrationService`).
- [x] Stopped retry loops and unified controls across all Missing info fetchers:
  - Video details: picks up `.jpg`/`.jpeg`/`.png` thumbnails (not only `.webp`), adds `missingOnDisk: false` to both branches, passes cookies, stops on 3 consecutive rate-limits/unknown errors, adds `POST /api/metadata/stop` & `/retry`.
  - Channel art: marks banner-less channels `artStatus = 'checked'` when yt-dlp succeeds (no more endless retries or fake missing-banner errors), adds cookies, rate-limit stop, `POST /api/config/channel-images/stop` & `/retry`.
  - Transcripts/Whisper & Comments: share `video.goneFromYoutube` (skipping already-gone videos and surfacing them on `/only-on-yui`), persist `age` / `failed` / `whisper_failed` markers with `POST /retry` endpoints, and auto-clear `age` markers when cookies are uploaded (`PUT /api/cookies`).
- [x] Overhauled `MissingInfoSection.tsx`: calm 1-line rows at rest, unified inline `ProgressBar` + `Stop` button across all jobs, expandable inline details panel (full breakdown, `Only on yui` link, cookies hint, recent failure reasons, secondary actions), Whisper folded into `Transcripts`.
- [x] Verified: 66/66 backend tests, backend & frontend typechecks clean, Chrome screenshots checked for dark/light/mobile (resting & expanded).
- [ ] Not verified: live running `ProgressBar` / `Stop` mid-fetch against real YouTube, and real NAS migration on an existing production DB.

Recent merges to `main`:
- `missing-info-stats`, `chapters-watched-installable-gone`, `history-page`, and `sponsorblock-previews` are all merged on `main`.
- Not yet checked from `sponsorblock-previews`: native browser fullscreen on a real display; preview generation time on the NAS.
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
