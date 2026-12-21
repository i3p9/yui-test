// Mark watched / unwatched, and hiding watched videos on a channel page.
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
import progressRoutes from '../src/routes/progress.js';
import libraryRoutes from '../src/routes/library.js';

test('marking watched fills the bar, unwatched clears it, and hideWatched filters the channel page', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yui-watched-test-'));
  useDataDir(dir);
  clearConfigCache();
  const app = Fastify();
  try {
    execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { env: process.env, stdio: 'pipe' });
    await new MigrationService().runMigrations();
    const prisma = getPrismaClient();
    const now = new Date().toISOString();
    await prisma.channel.create({ data: { uploaderId: 'UCchan', name: 'Chan', lastScannedAt: now } });
    const ids = ['vid00000001', 'vid00000002', 'vid00000003'];
    for (const [i, id] of ids.entries()) {
      await prisma.video.create({ data: {
        videoId: id, title: id, uploaderId: 'UCchan', uploadDate: `2020010${i + 1}`, durationSeconds: 100,
        mediaType: 'channel_archive', libraryPath: dir, videoPath: join(dir, `${id}.mp4`),
        hasCompleteMetadata: true, metadataSource: 'info_json', firstSeenAt: now, lastScannedAt: now,
      } });
    }
    await app.register(progressRoutes, { prefix: '/api/progress' });
    await app.register(libraryRoutes, { prefix: '/api/library' });

    assert.equal((await app.inject({ method: 'POST', url: '/api/progress/vid00000001/watched' })).statusCode, 200);
    assert.equal((await app.inject({ method: 'POST', url: '/api/progress/nope/watched' })).statusCode, 404);
    // Half-watched stays visible when watched videos are hidden.
    await app.inject({ method: 'POST', url: '/api/progress/vid00000002', payload: { positionSeconds: 50 } });

    const batch = await app.inject(`/api/progress/batch?ids=${ids.join(',')}`);
    assert.deepEqual(batch.json().progress, { vid00000001: 100, vid00000002: 50 });

    const hidden = (await app.inject('/api/library/channels/UCchan/videos?hideWatched=1&limit=1')).json();
    assert.equal(hidden.pagination.total, 2);
    assert.equal(hidden.pagination.pages, 2);
    assert.equal((await app.inject('/api/library/channels/UCchan/videos')).json().pagination.total, 3);

    // History: watched and started videos, last watched first, searchable.
    const history = (await app.inject('/api/progress/history')).json();
    assert.deepEqual(history.videos.map((v: any) => v.videoId), ['vid00000002', 'vid00000001']);
    assert.equal(history.pagination.total, 2);
    assert.deepEqual((await app.inject('/api/progress/history?q=00002')).json().videos.map((v: any) => v.videoId), ['vid00000002']);

    assert.equal((await app.inject({ method: 'DELETE', url: '/api/progress/vid00000001' })).statusCode, 200);
    assert.equal((await app.inject('/api/progress/history')).json().pagination.total, 1);
    assert.equal(await prisma.watchProgress.count({ where: { videoId: 'vid00000001' } }), 0);
    assert.equal((await app.inject('/api/library/channels/UCchan/videos?hideWatched=1')).json().pagination.total, 3);
  } finally {
    await app.close();
    await disconnectDatabase();
    await rm(dir, { recursive: true, force: true });
  }
});
