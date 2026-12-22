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

test('classifies gone, age-restricted, rate-limited, and jpg thumbnail fetches without endless retries', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yui-gone-test-'));
  useDataDir(dir);
  clearConfigCache();
  try {
    execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { env: process.env, stdio: 'pipe' });
    await new MigrationService().runMigrations();
    const prisma = getPrismaClient();
    const now = new Date().toISOString();
    const ids = ['goneVid0001', 'limitVid001', 'ageVid00001', 'jpgVid00001', 'failVid0001'];
    for (const id of ids) {
      await prisma.video.create({ data: {
        videoId: id, title: id, mediaType: 'channel_archive', libraryPath: dir, videoPath: join(dir, `${id}.mp4`),
        hasCompleteMetadata: false, metadataSource: 'filename', firstSeenAt: now, lastScannedAt: now,
        ...(id === 'goneVid0001' || id === 'jpgVid00001' ? { thumbnailSource: 'extracted' } : {}),
      } });
    }
    const fake = join(dir, 'fake-yt-dlp.sh');
    await writeFile(fake, `#!/bin/sh
out=""; prev=""
for a; do [ "$prev" = "-o" ] && out="$a"; prev="$a"; done
for last; do :; done
dir=$(dirname "$out")
case "$last" in
  *goneVid0001) echo "ERROR: [youtube] goneVid0001: Video unavailable. This video has been removed by the uploader" >&2; exit 1 ;;
  *limitVid001) echo "ERROR: [youtube] limitVid001: Video unavailable. HTTP Error 429: Too Many Requests" >&2; exit 1 ;;
  *ageVid00001) echo "ERROR: Sign in to confirm your age" >&2; exit 1 ;;
  *failVid0001) echo "ERROR: [youtube] failVid0001: Unable to extract player response" >&2; exit 1 ;;
  *jpgVid00001)
    echo '{"title":"JPG Vid","uploader":"Chan","upload_date":"20250101","duration":60}' > "$dir/jpgVid00001.info.json"
    echo 'fakejpg' > "$dir/jpgVid00001.jpg"
    exit 0 ;;
esac
exit 1
`);
    await chmod(fake, 0o755);
    process.env.YTDLP_PATH = fake;
    const fetcher = new MetadataFetcher(join(dir, 'metadata'), 1, 'app_data');
    const fetched = await fetcher.fetchForVideo({ videoId: 'jpgVid00001', videoPath: join(dir, 'jpgVid00001.mp4'), thumbnailSource: 'extracted' });
    assert.ok(fetched?.thumbnailPath?.endsWith('jpgVid00001.jpg'), 'picks up .jpg thumbnails, not only .webp');
    await prisma.video.update({ where: { videoId: 'jpgVid00001' }, data: { detailsStatus: 'checked', thumbnailSource: 'original' } });

    for (const videoId of ['goneVid0001', 'limitVid001', 'ageVid00001', 'failVid0001']) {
      await fetcher.fetchForVideo({ videoId, videoPath: join(dir, `${videoId}.mp4`) });
    }

    assert.deepEqual((await prisma.video.findMany({ where: { goneFromYoutube: true }, select: { videoId: true } })).map((v) => v.videoId), ['goneVid0001']);
    assert.equal((await prisma.video.findUniqueOrThrow({ where: { videoId: 'ageVid00001' } })).detailsStatus, 'age');
    assert.equal((await prisma.video.findUniqueOrThrow({ where: { videoId: 'failVid0001' } })).detailsStatus, 'failed');
    assert.equal((await prisma.video.findUniqueOrThrow({ where: { videoId: 'limitVid001' } })).detailsStatus, null);
    // Only the rate-limited video remains in detailsToFetch.
    assert.equal(await prisma.video.count({ where: detailsToFetch }), 1);
  } finally {
    delete process.env.YTDLP_PATH;
    await disconnectDatabase();
    await rm(dir, { recursive: true, force: true });
  }
});
