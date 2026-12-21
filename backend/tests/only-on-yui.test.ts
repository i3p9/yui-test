// "Only on yui": /api/library/latest?gone=true lists videos gone from YouTube, or whose channel is.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { useDataDir } from '../src/lib/paths.js';
import { clearConfigCache } from '../src/lib/config.js';
import { disconnectDatabase, getPrismaClient } from '../src/lib/database.js';
import { MigrationService } from '../src/services/migration-service.js';
import libraryRoutes from '../src/routes/library.js';

test('gone filter lists gone videos and videos of gone channels, newest first', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yui-only-test-'));
  useDataDir(dir);
  clearConfigCache();
  const app = Fastify();
  try {
    execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { env: process.env, stdio: 'pipe' });
    await new MigrationService().runMigrations();
    const prisma = getPrismaClient();
    const now = new Date().toISOString();
    await prisma.channel.create({ data: { uploaderId: 'UCgone', name: 'gone', lastScannedAt: now, goneFromYoutube: true } });
    const videos = [
      { videoId: 'goneVid0001', uploadDate: '20200101', goneFromYoutube: true },
      { videoId: 'chanVid0001', uploadDate: '20210101', uploaderId: 'UCgone' },
      { videoId: 'hereVid0001', uploadDate: '20220101' },
      { videoId: 'lostVid0001', uploadDate: '20230101', goneFromYoutube: true, missingOnDisk: true },
    ];
    for (const v of videos) {
      await prisma.video.create({ data: {
        title: v.videoId, mediaType: 'channel_archive', libraryPath: dir, videoPath: join(dir, `${v.videoId}.mp4`),
        hasCompleteMetadata: true, metadataSource: 'info_json', firstSeenAt: now, lastScannedAt: now, ...v,
      } });
    }
    await app.register(libraryRoutes, { prefix: '/api/library' });

    const gone = (await app.inject('/api/library/latest?gone=true')).json();
    assert.deepEqual(gone.videos.map((v: any) => v.videoId), ['chanVid0001', 'goneVid0001']);
    assert.equal(gone.pagination.total, 2);
    assert.equal((await app.inject('/api/library/latest')).json().pagination.total, 3);
  } finally {
    await app.close();
    await disconnectDatabase();
    await rm(dir, { recursive: true, force: true });
  }
});
