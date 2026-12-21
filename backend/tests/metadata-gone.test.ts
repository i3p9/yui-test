// A video YouTube no longer has is marked gone, so the details fetch stops asking for it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chmod, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { useDataDir } from '../src/lib/paths.js';
import { clearConfigCache } from '../src/lib/config.js';
import { disconnectDatabase, getPrismaClient } from '../src/lib/database.js';
import { MigrationService } from '../src/services/migration-service.js';
import { MetadataFetcher, detailsToFetch } from '../src/services/metadata-fetcher.js';

test('only a gone error marks the video; rate limits and age checks leave it to fetch again', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yui-gone-test-'));
  useDataDir(dir);
  clearConfigCache();
  try {
    execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { env: process.env, stdio: 'pipe' });
    await new MigrationService().runMigrations();
    const prisma = getPrismaClient();
    const now = new Date().toISOString();
    const ids = ['goneVid0001', 'limitVid001', 'ageVid00001'];
    for (const id of ids) {
      await prisma.video.create({ data: {
        videoId: id, title: id, mediaType: 'channel_archive', libraryPath: dir, videoPath: join(dir, `${id}.mp4`),
        hasCompleteMetadata: false, metadataSource: 'filename', firstSeenAt: now, lastScannedAt: now,
        ...(id === 'goneVid0001' ? { thumbnailSource: 'generated' } : {}),
      } });
    }
    const fake = join(dir, 'fake-yt-dlp.sh');
    await writeFile(fake, `#!/bin/sh
for last; do :; done
case "$last" in
  *goneVid0001) echo "ERROR: [youtube] goneVid0001: Video unavailable. This video has been removed by the uploader" >&2 ;;
  *limitVid001) echo "ERROR: [youtube] limitVid001: Video unavailable. HTTP Error 429: Too Many Requests" >&2 ;;
  *) echo "ERROR: Sign in to confirm your age" >&2 ;;
esac
exit 1
`);
    await chmod(fake, 0o755);
    process.env.YTDLP_PATH = fake;
    const fetcher = new MetadataFetcher(join(dir, 'metadata'), 1, 'app_data');
    for (const videoId of ids) await fetcher.fetchForVideo({ videoId, videoPath: join(dir, `${videoId}.mp4`) });

    assert.deepEqual((await prisma.video.findMany({ where: { goneFromYoutube: true }, select: { videoId: true } })).map((v) => v.videoId), ['goneVid0001']);
    assert.equal(await prisma.video.count({ where: detailsToFetch }), 2);
  } finally {
    delete process.env.YTDLP_PATH;
    await disconnectDatabase();
    await rm(dir, { recursive: true, force: true });
  }
});
