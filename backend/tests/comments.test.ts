// Comments from yt-dlp's info.json, threaded the way YouTube shows them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readComments, threadComments } from '../src/services/comments.js';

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

test('a video without saved comments has none', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yui-comments-test-'));
  try {
    await writeFile(join(dir, 'a [a].info.json'), JSON.stringify({ id: 'a', comments: RAW }));
    await writeFile(join(dir, 'b.info.json'), JSON.stringify({ id: 'b', comment_count: 12 }));
    await writeFile(join(dir, 'fetched.info.json'), JSON.stringify({ id: 'c', comments: RAW.slice(0, 1) }));
    // Beside the video, named after it.
    assert.equal((await readComments(join(dir, 'a [a].webm'))).length, 2);
    assert.deepEqual(await readComments(join(dir, 'b.mp4')), []);
    // No info.json beside it: the one yui fetched, if any.
    assert.equal((await readComments(join(dir, 'c.mkv'), join(dir, 'fetched.info.json'))).length, 1);
    assert.deepEqual(await readComments(join(dir, 'd.mkv')), []);
    assert.deepEqual(await readComments(null), []);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
