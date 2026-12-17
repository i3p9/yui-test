# Handoff

Where the work stands. Read this first in a new session; update it before you stop.
History lives in `git log`; keep this file short (current state and next steps only).

_Last updated: 2026-12-17_

## Now

Branch `comments` (6faffaf), not yet pushed or merged. It holds:
- a276a6b: rate-limited videos are no longer marked "no captions"
- b403b62: comments shown under each video, read from the video's info.json; yui's downloader saves them
- 5a11cbe: comments backfill from another machine (`data/comments/<id>.json`, Manage → Missing info → Comments → Save list for yt-dlp)
- 6faffaf: Manage → Missing info → Comments → Fetch from YouTube (on the server, ~35 s a video, stops after 3 refusals in a row)


## In progress on the NAS (user's side)

- [ ] Push `comments`, merge into main, deploy on the NAS (`git pull && docker compose up -d --build`).
- [ ] Comments backfill: Fetch from YouTube was started; it reads every info.json first ("Checking every video…", a few minutes). If it stops with "YouTube is limiting requests", use Save list for yt-dlp and the Mac command in docs/development.md, then copy the `<id>.json` files into `data/comments/`.
- [ ] Captions: Whisper stopped with ~144 left (cause unknown, check `docker compose logs | grep -i whisper`). Try Transcripts → Fetch from YouTube first (after deploying, so the rate-limit fix is in). Don't run the caption and comment fetches at the same time.
- [ ] NAS download script (`download_videos.service`, daily 02:00): captions options are in (`--write-subs --write-auto-subs --sub-langs "en.*" --ignore-errors`). Confirm `--write-comments --extractor-args "youtube:max_comments=200,100,100,5;comment_sort=top"` is in COMMON_OPTS, then test on a new video (`sudo systemctl start --no-block download_videos.service`) and check its folder for `.en-orig.vtt` and comments in the `.info.json`.

## Landing page (uncommitted)

- `docs/site/` (index.html, style.css, home.webp, favicon.svg): static page in the app's dark look, published by `.github/workflows/pages.yml` on pushes to main that touch `docs/site/`.
- [ ] User: Settings → Pages → Source: GitHub Actions, then run the workflow once.
- Repo URL `i3p9/yui-test` is hard-coded in index.html (5 places); change it if the repo is renamed.
- `home.webp` is `docs/screenshots/home.png` resized; regenerate with `cwebp -q 82 -resize 1600 0` if the screenshot changes.

## Next

- [ ] If the comment check is slow on the NAS: read only the start of each info.json in `missingComments()` (backend/src/services/comments.ts).
- [ ] docs/deployment.md: a short "what's in data/ and moving to another machine" section (stop container, copy `data/`, keep the same mount paths).
- [ ] Maybe: show the data folder's size in Manage.

## Notes for the next session

- Comments aren't in the database. Sources, first non-empty wins: `<video>.info.json` beside the video, `data/comments/<id>.json` (`null` = none on YouTube, never asked again), the info.json yui fetched.
- YouTube refuses the translated "en" auto-caption track (429); yui asks for `en-orig` first. An "en" subtitle error in yt-dlp logs is expected.
- Rate-limit errors say "Video unavailable … rate-limited", so LIMITED is checked before GONE (backend/src/services/caption-fetcher.ts).
