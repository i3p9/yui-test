// Chapters from yt-dlp's info.json.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseChapters, readChapters } from '../src/services/chapters.js';

test('parses chapters in order and drops malformed ones', () => {
  assert.deepEqual(parseChapters([
    { start_time: 95.5, end_time: 300, title: ' Second ' },
    { start_time: 0, end_time: 95.5, title: 'Intro' },
    { end_time: 10, title: 'no start' },
    { start_time: 'x', title: 'bad start' },
    null,
    { start_time: 300 },
  ]), [{ start: 0, title: 'Intro' }, { start: 95.5, title: 'Second' }, { start: 300, title: '' }]);
  assert.deepEqual(parseChapters(undefined), []);
  assert.deepEqual(parseChapters({}), []);
});

test('reads chapters from the info.json beside the video, else the fetched one', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yui-chapters-'));
  try {
    await writeFile(join(dir, 'a.info.json'), JSON.stringify({ chapters: [{ start_time: 0, end_time: 5, title: 'A' }] }));
    await writeFile(join(dir, 'fetched.json'), JSON.stringify({ chapters: [{ start_time: 0, end_time: 5, title: 'B' }] }));
    assert.deepEqual(await readChapters({ videoPath: join(dir, 'a.mp4') }), [{ start: 0, title: 'A' }]);
    assert.deepEqual(await readChapters({ videoPath: join(dir, 'gone.mp4'), infoJsonPath: join(dir, 'fetched.json') }), [{ start: 0, title: 'B' }]);
    assert.deepEqual(await readChapters({ videoPath: join(dir, 'gone.mp4') }), []);
  } finally {
    await rm(dir, { recursive: true });
  }
});
