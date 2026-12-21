# Missing info stats Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Manage → Missing info shows one stat line per row, a fetch button only when something is left, and counts (never retries) what YouTube no longer has.

**Architecture:** A `gone_from_youtube` flag on `video` and `channel`, set when yt-dlp's error matches `GONE` and not `LIMITED`, excluded from the fetch sets and counted in the stats. Comment stats come from a new endpoint whose expensive part (`missingComments()`) runs once in the background and is kept in memory. The frontend rows render the numbers.

**Tech Stack:** Fastify 5, Prisma 6 + SQLite, node:test via tsx, React + Tailwind.

**Spec:** `docs/superpowers/specs/2026-12-21-missing-info-design.md`

## Global Constraints

- Least code that does the job (AGENTS.md). No new dependencies.
- UI quiet and YouTube-familiar: plain grey text, `·` separators, `toLocaleString()` numbers, no badges/cards/colours beyond the existing red error text.
- A part of a stat line whose number is 0 is left out; a button shows only when its count > 0, otherwise `<Complete />`.
- Gone = yt-dlp error matches `GONE` and does not match `LIMITED` (`backend/src/services/caption-fetcher.ts`). Rate-limited and age-restricted errors never mark gone.
- Data-folder paths only from `backend/src/lib/paths.ts`.
- Do not commit; the user commits. Do not touch `docs/feature/downloader/youtube/` or cookies files.

## Review Focus

- "Video unavailable … rate-limited" (429) during a details/art fetch must not mark the video/channel gone. Test in Task 1 and Task 2.
- A gone video whose thumbnail is generated must also drop out of `toFetch` (both OR branches). Test in Task 1.
- Two status requests arriving while the comment check is running must share one scan, not start two. Test in Task 3.
- After a comment fetch finishes, the cached counts must be recomputed, not stale. Test in Task 3.
- A row with every count 0 except the total shows "Complete" and no empty `·`. Checked in Task 4 (typecheck + browser).

---

### Task 1: Gone flag in the schema, used by the video details fetch

**Files:**
- Modify: `backend/prisma/schema.prisma` (models `Video`, `Channel`)
- Create: `backend/prisma/migrations/20261221120000_add_gone_from_youtube/migration.sql`
- Modify: `backend/src/services/caption-fetcher.ts` (`GONE` gains `this channel does not exist`)
- Modify: `backend/src/services/metadata-fetcher.ts`, `backend/src/routes/metadata.ts`
- Test: `backend/tests/metadata-gone.test.ts`

**Interfaces:**
- Produces: Prisma field `goneFromYoutube Boolean @default(false) @map("gone_from_youtube")` on `Video` and `Channel`.
- Produces: `export const detailsToFetch: Prisma.VideoWhereInput` in `metadata-fetcher.ts` = `{ goneFromYoutube: false, OR: [{ hasCompleteMetadata: false, missingOnDisk: false }, { thumbnailSource: { not: "original" } }] }`, used by both `/stats` (`toFetch`) and the no-ids branch of `POST /fetch`.
- Produces: `GET /api/metadata/stats` adds `gone: number` (videos on disk with `goneFromYoutube: true`).

- [ ] **Step 1: Write the failing test** `tests/metadata-gone.test.ts`, set up like `tests/comments.test.ts` (temp DATA_DIR, `prisma migrate deploy`, fake yt-dlp via `YTDLP_PATH`). Insert three on-disk videos with `hasCompleteMetadata: false`: `goneVid0001` (fake prints `ERROR: [youtube] goneVid0001: Video unavailable. This video has been removed by the uploader` and exits 1), `limitVid001` (prints `ERROR: [youtube] limitVid001: Video unavailable. HTTP Error 429: Too Many Requests`, exit 1), `ageVid00001` (prints `ERROR: Sign in to confirm your age`, exit 1). `goneVid0001` also has `thumbnailSource: "generated"`. Call `fetchForVideo` for each, then assert:
  ```ts
  assert.deepEqual((await prisma.video.findMany({ where: { goneFromYoutube: true }, select: { videoId: true } })).map(v => v.videoId), ['goneVid0001']);
  assert.equal(await prisma.video.count({ where: detailsToFetch }), 2);
  ```
- [ ] **Step 2:** Run `cd backend && node --import tsx --test tests/metadata-gone.test.ts` — expect FAIL (no column / no export).
- [ ] **Step 3:** Add the field to both models, write the migration (`ALTER TABLE "video" ADD COLUMN "gone_from_youtube" BOOLEAN NOT NULL DEFAULT false;` and the same for `"channel"`), run `npx prisma generate`.
- [ ] **Step 4:** In `fetchForVideo`'s catch, when the error message matches `GONE && !LIMITED`, `update` the video's `goneFromYoutube` to true. Export `detailsToFetch`; use it in `/stats` and `POST /fetch`; add `gone` to the stats response and `gone: number` to `MetadataStats` in `frontend/src/types`.
- [ ] **Step 5:** Run the test — PASS. Run all backend tests and `npx tsc --noEmit -p .` — all pass.

### Task 2: Channel art skips and counts gone channels

**Files:**
- Modify: `backend/src/services/channel-image-downloader.ts`
- Test: `backend/tests/channel-images.test.ts` (add a test; extend `tests/fixtures/fake-channel-yt-dlp.mjs` with an id that fails)

**Interfaces:**
- Consumes: `Channel.goneFromYoutube` (Task 1), `GONE`, `LIMITED`.
- Produces: `ChannelImageStatusSummary.gone: number` (eligible channels with the flag); `missingEither`, `missingAvatar`, `missingBanner` and `downloadMissingImages`'s channel list exclude gone channels. Frontend `ChannelImageStatus` gains `gone: number`.

- [ ] **Step 1: Write the failing test:** fake yt-dlp prints `ERROR: [youtube:tab] This channel does not exist.` (exit 1) for `UCgone`, and `HTTP Error 429: Too Many Requests` for `UClimited`; both channels have `videoCount` ≥ 5. After `downloadMissingImages()`:
  ```ts
  const s = await downloader.getStatusSummary();
  assert.equal(s.gone, 1);
  assert.equal((await prisma.channel.findUnique({ where: { uploaderId: 'UClimited' } }))!.goneFromYoutube, false);
  ```
  and `missingEither` no longer counts `UCgone`.
- [ ] **Step 2:** Run it — FAIL.
- [ ] **Step 3:** When `downloadForChannel` returns an error matching `GONE && !LIMITED`, set the flag. Add `goneFromYoutube: false` to the eligible filter used for the channel list and the three missing counts; add `gone`.
- [ ] **Step 4:** Run all backend tests and typecheck — PASS.

### Task 3: Comment stats endpoint with an in-memory check

**Files:**
- Modify: `backend/src/services/comments.ts`, `backend/src/services/comment-fetcher.ts`, `backend/src/routes/videos.ts`, `backend/src/services/scan-orchestrator.ts`
- Test: `backend/tests/comments.test.ts` (add a test)

**Interfaces:**
- Produces in `comments.ts`:
  - `export interface CommentStatus { videos: number; saved: number; none: number; missing: number; checking: boolean }`
  - `export async function commentStatus(): Promise<CommentStatus>` — `videos` = on-disk videos; `none` = `data/comments/<id>.json` files containing `null` for on-disk videos; `missing` = last finished `missingComments()` length (0 while `checking`); `saved = videos - none - missing`. Starts the check if none is cached and none is running; never awaits it.
  - `export function forgetCommentStatus(): void` — drops the cache (a running check's result is discarded too).
  - Concurrency: one in-flight promise shared by all callers.
- Produces: `GET /api/videos/comments/status` → `CommentStatus`. Frontend: `export interface CommentStatus` (same shape) and `getCommentStatus()` in `frontend/src/lib/api.ts`.
- `forgetCommentStatus()` is called in the comment fetcher's `finally` and after a library scan completes (next to `scanState.complete()` in `scan-orchestrator.ts`).

- [ ] **Step 1: Write the failing test** in `comments.test.ts`, reusing its fixture setup (one video with comments beside it, one with a `null` file, one with nothing):
  ```ts
  const first = await commentStatus();
  assert.equal(first.checking, true);
  const second = await commentStatus();          // same in-flight check, not a new one
  await waitFor(async () => !(await commentStatus()).checking);
  assert.deepEqual(await commentStatus(), { videos: 3, saved: 1, none: 1, missing: 1, checking: false });
  // a new null file, then forget: recomputed
  await writeFile(join(commentsDir(), '<missing id>.json'), 'null\n'); forgetCommentStatus();
  await waitFor(async () => !(await commentStatus()).checking);
  assert.deepEqual((await commentStatus()).missing, 0);
  ```
  (`waitFor` = poll every 20 ms, fail after 2 s; define it in the test file.) Also assert `second.checking` is true: the second call joins the running check.
- [ ] **Step 2:** Run it — FAIL.
- [ ] **Step 3:** Implement `commentStatus`, `forgetCommentStatus`, the route, the two `forgetCommentStatus()` calls, and the frontend type + `getCommentStatus`.
- [ ] **Step 4:** All backend tests and typecheck — PASS.

### Task 4: Missing info rows show the stats

**Files:**
- Modify: `frontend/src/components/MissingInfoSection.tsx` (only this file plus the types named above)

**Interfaces:**
- Consumes: `MetadataStats.gone`, `ChannelImageStatus.gone`, `TranscriptStatus` (`withText`, `none`, `untried`, `whisper.waiting`), `getCommentStatus(): Promise<CommentStatus>`.

Lines when idle (running jobs keep today's progress text; errors keep today's red text):
- Video details: `{toFetch} missing · {gone} gone from YouTube`. Button `Fetch {toFetch} from YouTube` only if `toFetch > 0`.
- Channel avatars and banners: `{completeChannels} of {eligibleChannels} · {missingEither} missing · {gone} gone`, the existing "Include channels with under 5 videos" checkbox stays below. Button only if `missingEither > 0`.
- Transcripts: `{withText} searchable · {none} none on YouTube · {untried} not tried`. Buttons only if `untried > 0`.
- Transcribe the rest: `{waiting} videos without any text`, keeping the model-download hint when the model isn't ready. Button only if `waiting > 0`.
- Comments: while `checking`, `Checking…`; else `{saved} saved · {none} off or gone · {missing} missing`. Buttons ("Save list for yt-dlp", "Fetch {missing} from YouTube") only if `missing > 0`. Re-fetch the status every 2 s while `checking` or a fetch runs, and once when a fetch stops.
- A helper `const stats = (...parts: [number, string][]) => parts.filter(([n]) => n > 0).map(([n, s]) => `${n.toLocaleString()} ${s}`).join(' · ')` builds every line.

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** `cd frontend && npx tsc -b && rm -f tsconfig.tsbuildinfo` — PASS.
- [ ] **Step 3:** Look at Manage in the browser against `make dev` data: every row shows numbers, a complete row shows only "Complete", no stray `·`.

### Task 5: Handoff

- [ ] Add to `docs/handoff.md` Notes: videos and channels carry `gone_from_youtube`, set only on a GONE-not-LIMITED error, never retried; to retry one, set the column back to 0. Comment counts are cached in memory and dropped after a comment fetch or a scan.
