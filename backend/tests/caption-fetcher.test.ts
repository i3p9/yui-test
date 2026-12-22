process.env.PREVIEWS = 'false'; // scans would queue ffmpeg on the fake videos
import { useDataDir } from '../src/lib/paths.js';
// Fetching YouTube captions, with a stand-in for yt-dlp so no network is needed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { clearConfigCache, loadConfig } from '../src/lib/config.js';
import { disconnectDatabase, getPrismaClient } from '../src/lib/database.js';
import { MigrationService } from '../src/services/migration-service.js';
import { ScanOrchestrator } from '../src/services/scan-orchestrator.js';
import { SearchService } from '../src/services/search-service.js';
import { captionFetcher, transcriptStatus } from '../src/services/caption-fetcher.js';

// aaa has auto captions (YouTube refuses the "en" translation of them), bbb is gone
// from YouTube, ccc is refused this time, ddd's captions were fetched elsewhere and are already in the folder,
// eee, fff and ggg (newest, so asked for first) are age-restricted, which isn't YouTube refusing,
// and hhh is YouTube's rate limit worded as "Video unavailable", so it's not gone.
const FAKE_YTDLP = `#!/bin/sh
for last; do :; done
out=""; prev=""
for a; do [ "$prev" = "-o" ] && out="$a"; prev="$a"; done
dir=$(dirname "$out")
case "$last" in
  *aaaaaaaaaaa) printf 'WEBVTT\\n\\n00:00:05.000 --> 00:00:07.000\\nthe quarterly earnings call\\n' > "$dir/aaaaaaaaaaa.en-orig.vtt"
    echo "ERROR: Unable to download video subtitles for 'en': HTTP Error 429: Too Many Requests" >&2; exit 1 ;;
  *bbbbbbbbbbb) echo "ERROR: [youtube] bbbbbbbbbbb: Video unavailable" >&2; exit 1 ;;
  *eeeeeeeeeee|*fffffffffff|*ggggggggggg) echo "ERROR: [youtube] $last: Sign in to confirm your age. This video may be inappropriate for some users. Use --cookies-from-browser or --cookies for the authentication." >&2; exit 1 ;;
  *hhhhhhhhhhh) echo "ERROR: [youtube] hhhhhhhhhhh: Video unavailable. This content isn't available, try again later. The current session has been rate-limited by YouTube for up to an hour." >&2; exit 1 ;;
  *ddddddddddd) touch "$dir/../asked-for-ddd"; exit 1 ;;
  *) echo "ERROR: Unable to download video subtitles for 'en': HTTP Error 429: Too Many Requests" >&2; exit 1 ;;
esac
`;

test('fetches captions, imports ones already in the folder, remembers videos without any, and retries refused ones later', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yui-captions-test-'));
  useDataDir(dir);
  clearConfigCache();
  const previous = process.env.YTDLP_PATH;
  try {
    execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { env: process.env, stdio: 'pipe' });
    await new MigrationService().runMigrations();
    const library = join(dir, 'channels');
    await writeFile(join(dir, 'config.json'), JSON.stringify({ ...(await loadConfig()), libraries: [{ name: 'Channels', path: library, mediaType: 'channel_archive', skip: false }] }));
    clearConfigCache();
    for (const [i, id] of ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc', 'ddddddddddd', 'eeeeeeeeeee', 'fffffffffff', 'ggggggggggg', 'hhhhhhhhhhh'].entries()) {
      const base = `2020010${i + 1} - Video ${id} [${id}]`, folder = join(library, 'Chan', base);
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, `${base}.mp4`), Buffer.alloc(100));
      await writeFile(join(folder, `${base}.info.json`), JSON.stringify({ id, title: `Video ${id}`, uploader: 'Chan', channel_id: 'UC0000000000000000000001', upload_date: `2020010${i + 1}`, duration: 100 }));
    }
    await new ScanOrchestrator().scan({ mode: 'full' });
    const fake = join(dir, 'yt-dlp');
    await writeFile(fake, FAKE_YTDLP);
    await chmod(fake, 0o755);
    process.env.YTDLP_PATH = fake;
    process.env.CAPTION_PAUSE_MS = '0';
    await mkdir(join(dir, 'transcripts'), { recursive: true });
    await writeFile(join(dir, 'transcripts', 'ddddddddddd.en.vtt'), 'WEBVTT\n\n00:01:00.000 --> 00:01:02.000\nbrought over from another machine\n');

    assert.equal(captionFetcher.start(), true);
    assert.equal(captionFetcher.start(), false, 'only one run at a time');
    while (captionFetcher.state.running) await new Promise((r) => setTimeout(r, 100));

    assert.equal(captionFetcher.state.error, undefined);
    assert.equal(captionFetcher.state.found, 2);
    const status = await transcriptStatus();
    assert.deepEqual([status.withText, status.none, status.gone, status.ageRestricted, status.untried], [2, 0, 1, 3, 2]);
    assert.equal((await getPrismaClient().video.findUniqueOrThrow({ where: { videoId: 'bbbbbbbbbbb' } })).goneFromYoutube, true);
    assert.equal((await new SearchService().searchTranscripts('another machine')).items[0]?.video.videoId, 'ddddddddddd');
    assert.equal(existsSync(join(dir, 'asked-for-ddd')), false, 'YouTube is not asked for captions already in the folder');
    const found = await new SearchService().searchTranscripts('earnings');
    assert.equal(found.items[0]?.video.videoId, 'aaaaaaaaaaa');
    assert.equal(found.items[0].source, 'youtube');
    assert.equal(found.items[0].matches[0].startMs, 5000);
    assert.equal((await getPrismaClient().transcript.findUniqueOrThrow({ where: { videoId: 'bbbbbbbbbbb' } })).source, 'none');
  } finally {
    delete process.env.CAPTION_PAUSE_MS;
    if (previous === undefined) delete process.env.YTDLP_PATH; else process.env.YTDLP_PATH = previous;
    await disconnectDatabase();
    await rm(dir, { recursive: true, force: true });
  }
});
