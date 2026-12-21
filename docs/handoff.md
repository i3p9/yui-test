# Handoff

Where the work stands. Read this first in a new session; update it before you stop.
History lives in `git log`; keep this file short (current state and next steps only).

_Last updated: 2026-12-21_

## Now

Branch `missing-info-stats`, not pushed:
- fetchAPI sends `{}` on body-less POSTs: a reverse proxy turned empty POSTs into a 415 (seen on Transcripts → Stop).
- Manage → Missing info shows counts per row (missing / gone / not tried), buttons only when there's work.
- New migration: `gone_from_youtube` on video and channel. Docker runs it on start.

## In progress on the NAS (user's side)

- [ ] Push `missing-info-stats`, merge into main, deploy on the NAS (`git pull && docker compose up -d --build`).
- [ ] Comments backfill: Fetch from YouTube was started; it reads every info.json first ("Checking every video…", a few minutes). If it stops with "YouTube is limiting requests", use Save list for yt-dlp and the Mac command in docs/development.md, then copy the `<id>.json` files into `data/comments/`.
- [ ] Captions: Whisper stopped with ~144 left (cause unknown, check `docker compose logs | grep -i whisper`). Try Transcripts → Fetch from YouTube first (after deploying, so the rate-limit fix is in). Don't run the caption and comment fetches at the same time.
- [ ] NAS download script (`download_videos.service`, daily 02:00): captions options are in (`--write-subs --write-auto-subs --sub-langs "en.*" --ignore-errors`). Confirm `--write-comments --extractor-args "youtube:max_comments=200,100,100,5;comment_sort=top"` is in COMMON_OPTS, then test on a new video (`sudo systemctl start --no-block download_videos.service`) and check its folder for `.en-orig.vtt` and comments in the `.info.json`.

## Landing page

- Merged (PR #20). [ ] User: Settings → Pages → Source: GitHub Actions, then run the workflow once.
- Repo URL `i3p9/yui-test` is hard-coded in `docs/site/index.html`; change it if the repo is renamed.

## Next

- [ ] If the comment count check is slow on the NAS: read only the start of each info.json in `missingComments()` (backend/src/services/comments.ts).
- [ ] docs/deployment.md: a short "what's in data/ and moving to another machine" section (stop container, copy `data/`, keep the same mount paths).
- [ ] Maybe: show the data folder's size in Manage.

## Notes for the next session

- Comments aren't in the database. Sources, first non-empty wins: `<video>.info.json` beside the video, `data/comments/<id>.json` (`null` = none on YouTube, never asked again), the info.json yui fetched.
- YouTube refuses the translated "en" auto-caption track (429); yui asks for `en-orig` first. An "en" subtitle error in yt-dlp logs is expected.
- Rate-limit errors say "Video unavailable … rate-limited", so LIMITED is checked before GONE (backend/src/services/caption-fetcher.ts).
- Behind a reverse proxy, a body-less POST can reach Fastify with body headers and no Content-Type, which returns 415. `fetchAPI` now sends `{}` as JSON on every non-GET without a body (frontend/src/lib/api.ts).
- Videos and channels carry `gone_from_youtube`, set only when yt-dlp's error matches GONE and not LIMITED (caption-fetcher.ts). Gone items are counted in Manage → Missing info and never fetched again; to retry one, set the column back to 0.
- Comment counts in Missing info come from a check over every info.json, kept in memory (comments.ts `commentStatus`) and dropped after a comment fetch or a scan.
