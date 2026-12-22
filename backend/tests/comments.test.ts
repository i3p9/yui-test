process.env.PREVIEWS = 'false'; // scans would queue ffmpeg on the fake videos
// Comments from yt-dlp's info.json, threaded the way YouTube shows them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chmod, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { useDataDir } from '../src/lib/paths.js';
import { clearConfigCache, loadConfig } from '../src/lib/config.js';
import { disconnectDatabase, getPrismaClient } from '../src/lib/database.js';
import { MigrationService } from '../src/services/migration-service.js';
import { ScanOrchestrator } from '../src/services/scan-orchestrator.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { clearSkippedComments, commentStatus, forgetCommentStatus, missingComments, readComments, threadComments } from '../src/services/comments.js';
import { commentFetcher } from '../src/services/comment-fetcher.js';

// The shape yt-dlp writes: one flat list, replies pointing at their parent. A reply to a reply
// points at that reply, whose id starts with the thread's id.
const RAW = [
  { id: 'Ugw1', parent: 'root', author: '@first', text: 'top comment', like_count: 25000, timestamp: 1758326400, is_pinned: true, author_is_uploader: true },
  { id: 'Ugw2', parent: 'root', author: '@second', text: 'at 1:23 lol', like_count: 20000, is_favorited: true },
  { id: 'Ugw1.r1', parent: 'Ugw1', author: '@reply', text: '\u200b\u00a0@first a reply ', like_count: 3 },
  { id: 'Ugw1.r2', parent: 'Ugw1.r1', author: '@nested', text: 'reply to the reply' },
  { id: 'Ugx9.r1', parent: 'Ugx9', author: '@orphan', text: 'thread not saved' },
];

test('threads comments in yt-dlp order with replies under their thread', () => {
  const threads = threadComments(RAW);
  assert.deepEqual(threads.map((t) => t.id), ['Ugw1', 'Ugw2']);
  assert.deepEqual(threads[0].replies.map((r) => r.text), ['@first a reply', 'reply to the reply']);
  assert.equal(threads[1].replies.length, 0);
  assert.deepEqual([threads[0].pinned, threads[0].byUploader, threads[1].hearted, threads[0].likes], [true, true, true, 25000]);
  assert.equal(threads[1].timestamp, null);
});

test('comments come from beside the video or data/comments, and the rest are listed as missing', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yui-comments-test-'));
  useDataDir(dir);
  clearConfigCache();
  try {
    execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { env: process.env, stdio: 'pipe' });
    await new MigrationService().runMigrations();
    const library = join(dir, 'channels');
    await writeFile(join(dir, 'config.json'), JSON.stringify({ ...(await loadConfig()), libraries: [{ name: 'Channels', path: library, mediaType: 'channel_archive', skip: false }] }));
    clearConfigCache();
    // a: comments in its own info.json. b: fetched later into data/comments. c: none yet.
    // d: fetched later, but comments are off on YouTube (yt-dlp writes null), so it's not asked for again.
    // e: gone from YouTube. f: age-restricted, so it's tried again next time.
    const ids = ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc', 'ddddddddddd', 'eeeeeeeeeee', 'fffffffffff'];
    for (const [i, id] of ids.entries()) {
      const base = `2020010${i + 1} - Video ${id} [${id}]`, folder = join(library, 'Chan', base);
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, `${base}.mp4`), Buffer.alloc(100));
      await writeFile(join(folder, `${base}.info.json`), JSON.stringify({ id, title: `Video ${id}`, uploader: 'Chan', channel_id: 'UC0000000000000000000001', upload_date: `2020010${i + 1}`, duration: 100, ...(i === 0 ? { comments: RAW } : {}) }));
    }
    await mkdir(join(dir, 'comments'));
    await writeFile(join(dir, 'comments', 'bbbbbbbbbbb.json'), JSON.stringify(RAW.slice(0, 1)));
    await writeFile(join(dir, 'comments', 'ddddddddddd.json'), 'null');
    await new ScanOrchestrator().scan({ mode: 'full' });

    const video = (id: string) => getPrismaClient().video.findUniqueOrThrow({ where: { videoId: id } });
    assert.equal((await readComments(await video('aaaaaaaaaaa'))).length, 2);
    assert.equal((await readComments(await video('bbbbbbbbbbb')))[0].text, 'top comment');
    assert.deepEqual(await readComments(await video('ccccccccccc')), []);
    assert.deepEqual(await readComments(await video('ddddddddddd')), []);
    assert.deepEqual(await missingComments(), ['fffffffffff', 'eeeeeeeeeee', 'ccccccccccc']);

    // The stats: one shared in-memory check that never blocks the caller.
    const waitFor = async (done: () => Promise<boolean>) => {
      for (let i = 0; i < 100; i++) { if (await done()) return; await sleep(20); }
      assert.fail('timed out');
    };
    forgetCommentStatus();
    assert.equal((await commentStatus()).checking, true);
    assert.equal((await commentStatus()).checking, true);
    await waitFor(async () => !(await commentStatus()).checking);
    assert.deepEqual(await commentStatus(), { videos: 6, saved: 2, none: 1, gone: 0, ageRestricted: 0, failed: 0, missing: 3, checking: false });
    await writeFile(join(dir, 'comments', 'ccccccccccc.json'), 'null\n');
    forgetCommentStatus();
    await waitFor(async () => !(await commentStatus()).checking);
    assert.deepEqual(await commentStatus(), { videos: 6, saved: 2, none: 2, gone: 0, ageRestricted: 0, failed: 0, missing: 2, checking: false });
    // Forgetting while a check runs: the old result is dropped and the numbers end up fresh.
    forgetCommentStatus();
    assert.equal((await commentStatus()).checking, true);
    await rm(join(dir, 'comments', 'ccccccccccc.json'));
    forgetCommentStatus();
    await waitFor(async () => !(await commentStatus()).checking);
    assert.deepEqual(await commentStatus(), { videos: 6, saved: 2, none: 1, gone: 0, ageRestricted: 0, failed: 0, missing: 3, checking: false });
    forgetCommentStatus();

    // Fetching them, with a stand-in for yt-dlp that writes where --print-to-file says.
    const fake = join(dir, 'yt-dlp');
    await writeFile(fake, `#!/bin/sh
for last; do :; done
out=""; prev=""
for a; do [ "$prev" = "%(comments)j" ] && out="$a"; prev="$a"; done
case "$last" in
  *ccccccccccc) echo '${JSON.stringify(RAW)}' > "$out" ;;
  *eeeeeeeeeee) echo "ERROR: [youtube] eeeeeeeeeee: Video unavailable" >&2; exit 1 ;;
  *) echo "ERROR: [youtube] $last: Sign in to confirm your age" >&2; exit 1 ;;
esac
`);
    await chmod(fake, 0o755);
    process.env.YTDLP_PATH = fake;
    process.env.COMMENT_PAUSE_MS = '0';
    assert.ok(commentFetcher.start());
    while (commentFetcher.state.running) await new Promise((done) => setTimeout(done, 20));
    assert.deepEqual([commentFetcher.state.found, commentFetcher.state.done, commentFetcher.state.error], [1, 3, undefined]);
    assert.equal((await readComments(await video('ccccccccccc'))).length, 2);
    assert.equal((await video('eeeeeeeeeee')).goneFromYoutube, true, 'gone video marked on video table too');
    assert.deepEqual(await missingComments(), [], 'age-restricted video is skipped rather than looping forever');
    forgetCommentStatus();
    await waitFor(async () => !(await commentStatus()).checking);
    assert.deepEqual(await commentStatus(), { videos: 6, saved: 3, none: 1, gone: 1, ageRestricted: 1, failed: 0, missing: 0, checking: false });
    // Retrying skipped markers brings the age-restricted video back into missingComments.
    assert.equal(await clearSkippedComments(['age']), 1);
    assert.deepEqual(await missingComments(), ['fffffffffff']);
  } finally {
    delete process.env.YTDLP_PATH;
    await disconnectDatabase();
    await rm(dir, { recursive: true, force: true });
  }
});
