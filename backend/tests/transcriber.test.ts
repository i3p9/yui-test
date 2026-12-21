process.env.PREVIEWS = 'false'; // scans would queue ffmpeg on the fake videos
import { useDataDir } from '../src/lib/paths.js';
// Whisper transcription, with a stand-in for whisper-cli so no model or heavy work is needed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clearConfigCache, loadConfig } from '../src/lib/config.js';
import { disconnectDatabase, getPrismaClient } from '../src/lib/database.js';
import { MigrationService } from '../src/services/migration-service.js';
import { ScanOrchestrator } from '../src/services/scan-orchestrator.js';
import { SearchService } from '../src/services/search-service.js';
import { transcriber, whisperStatus } from '../src/services/transcriber.js';

// Writes <-of>.vtt the way whisper-cli does, after checking it was given real audio.
const FAKE_WHISPER = `#!/bin/sh
out=""; wav=""; prev=""
for a; do [ "$prev" = "-of" ] && out="$a"; [ "$prev" = "-f" ] && wav="$a"; prev="$a"; done
[ -s "$wav" ] || { echo "no audio" >&2; exit 1; }
printf 'WEBVTT\\n\\n00:00:00.000 --> 00:00:02.000\\n (upbeat music)\\n\\n00:00:02.000 --> 00:00:04.000\\n the sourdough starter needs feeding\\n' > "$out.vtt"
`;

test('transcribes videos without any text and makes them searchable', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yui-whisper-test-'));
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
      execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=d=1', '-c:a', 'aac', join(folder, `${base}.mp4`)]);
      await writeFile(join(folder, `${base}.info.json`), JSON.stringify({ id, title: `Video ${id}`, uploader: 'Chan', channel_id: 'UC0000000000000000000001', upload_date: '20200101', duration: 60 }));
      if (subtitle) await writeFile(join(folder, `${base}.en.vtt`), subtitle);
    };
    await add('aaaaaaaaaaa');
    await add('bbbbbbbbbbb', 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nalready has subtitles\n');
    await new ScanOrchestrator().scan({ mode: 'full' });

    const fake = join(dir, 'whisper-cli');
    await writeFile(fake, FAKE_WHISPER);
    await chmod(fake, 0o755);
    process.env.WHISPER_PATH = fake;
    // The model is in place already, so nothing is downloaded.
    await mkdir(join(dir, 'whisper'));
    await writeFile(join(dir, 'whisper', 'ggml-base.en-q5_1.bin'), 'model');

    const before = await whisperStatus();
    assert.deepEqual([before.available, before.modelReady, before.waiting], [true, true, 1]);
    assert.equal(transcriber.start(), true);
    while (transcriber.state.running) await new Promise((r) => setTimeout(r, 50));
    assert.equal(transcriber.state.error, undefined);
    assert.equal(transcriber.state.done, 1);

    const transcript = await getPrismaClient().transcript.findUniqueOrThrow({ where: { videoId: 'aaaaaaaaaaa' }, include: { lines: true } });
    assert.equal(transcript.source, 'whisper');
    assert.deepEqual(transcript.lines.map((l) => [l.startMs, l.text]), [[2000, 'the sourdough starter needs feeding']], 'sound labels are left out');
    assert.equal((await new SearchService().searchTranscripts('sourdough')).items[0]?.video.videoId, 'aaaaaaaaaaa');
    assert.equal((await whisperStatus()).waiting, 0);
  } finally {
    delete process.env.WHISPER_PATH;
    await disconnectDatabase();
    await rm(dir, { recursive: true, force: true });
  }
});
