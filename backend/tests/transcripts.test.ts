process.env.PREVIEWS = 'false'; // scans would queue ffmpeg on the fake videos
import { useDataDir } from '../src/lib/paths.js';
// Transcript search: reading subtitle files, indexing them during scans, and searching.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clearConfigCache, loadConfig } from '../src/lib/config.js';
import { disconnectDatabase } from '../src/lib/database.js';
import { chunkLines, parseSubtitles } from '../src/lib/subtitles.js';
import { MigrationService } from '../src/services/migration-service.js';
import { ScanOrchestrator } from '../src/services/scan-orchestrator.js';
import { SearchService } from '../src/services/search-service.js';

// The shape of YouTube's auto captions: each line is shown again as the next one scrolls in.
const YOUTUBE_VTT = `WEBVTT
Kind: captions
Language: en

00:00:02.040 --> 00:00:04.270 align:start position:0%
 
Hello<00:00:02.440><c> from</c><00:00:02.680><c> Bosnia.</c>

00:00:04.270 --> 00:00:04.280 align:start position:0%
Hello from Bosnia.
 

00:00:04.280 --> 00:00:06.070 align:start position:0%
Hello from Bosnia.
&gt;&gt; Google<c> Street</c><c> View</c> car

00:01:05.500 --> 00:01:07.000
Back &amp; forth
`;

test('reads YouTube captions without the repeated lines', () => {
  const lines = parseSubtitles(YOUTUBE_VTT);
  assert.deepEqual(lines.map((l) => l.text), ['Hello from Bosnia.', 'Google Street View car', 'Back & forth']);
  assert.deepEqual(lines.map((l) => l.startMs), [2040, 4280, 65500]);
  // Lines join into passages, but not across a long gap.
  assert.deepEqual(chunkLines(lines).map((c) => c.text), ['Hello from Bosnia. Google Street View car', 'Back & forth']);
});

test('reads SRT', () => {
  const srt = '1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>First line</i>\r\n\r\n2\r\n01:00:00,000 --> 01:00:02,000\r\nAn hour in\r\n';
  assert.deepEqual(parseSubtitles(srt), [{ startMs: 1500, text: 'First line' }, { startMs: 3_600_000, text: 'An hour in' }]);
});

test('scans index subtitle files, including ones added later, and search finds the spoken words', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yui-transcripts-test-'));
  useDataDir(dir);
  clearConfigCache();
  try {
    execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { env: process.env, stdio: 'pipe' });
    await new MigrationService().runMigrations();
    const library = join(dir, 'channels');
    await writeFile(join(dir, 'config.json'), JSON.stringify({ ...(await loadConfig()), libraries: [{ name: 'Channels', path: library, mediaType: 'channel_archive', skip: false }] }));
    clearConfigCache();

    const add = async (id: string, subtitle?: string) => {
      const base = `20200101 - Video ${id} [${id}]`, folder = join(library, 'Chan', base);
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, `${base}.mp4`), Buffer.alloc(100));
      await writeFile(join(folder, `${base}.info.json`), JSON.stringify({ id, title: `Video ${id}`, uploader: 'Chan', channel_id: 'UC0000000000000000000001', upload_date: '20200101', duration: 100 }));
      if (subtitle) await writeFile(join(folder, `${base}.en.vtt`), subtitle);
      return { folder, base };
    };
    await add('aaaaaaaaaaa', YOUTUBE_VTT);
    const later = await add('bbbbbbbbbbb');
    const scan = (mode: 'full' | 'incremental' = 'incremental') => new ScanOrchestrator().scan({ mode });
    const search = new SearchService();

    await scan('full');
    let found = await search.searchTranscripts('street view');
    assert.equal(found.total, 1);
    assert.equal(found.items[0].video.videoId, 'aaaaaaaaaaa');
    assert.equal(found.items[0].matches[0].startMs, 2040);
    assert.match(found.items[0].matches[0].snippet, /\u0001Street\u0002 \u0001View\u0002/);

    // A subtitle file dropped next to an already-indexed video is picked up by a quick scan.
    await writeFile(join(later.folder, `${later.base}.en.vtt`), 'WEBVTT\n\n00:00:10.000 --> 00:00:12.000\nstreet view again\n');
    await scan();
    found = await search.searchTranscripts('street view');
    assert.deepEqual(found.items.map((i) => i.video.videoId).sort(), ['aaaaaaaaaaa', 'bbbbbbbbbbb']);
    assert.equal((await search.searchTranscripts('nothing like this')).total, 0);
  } finally {
    await disconnectDatabase();
    await rm(dir, { recursive: true, force: true });
  }
});
