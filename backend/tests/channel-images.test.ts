import { useDataDir } from '../src/lib/paths.js';
// Channel image downloads run two at a time and still store every image.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { clearConfigCache, loadConfig } from '../src/lib/config.js';
import { disconnectDatabase, getPrismaClient } from '../src/lib/database.js';
import { MigrationService } from '../src/services/migration-service.js';
import { ChannelImageDownloader } from '../src/services/channel-image-downloader.js';

test('channel images download two at a time and are stored per channel', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yui-channel-images-test-'));
  useDataDir(dir);
  process.env.YTDLP_PATH = resolve('tests/fixtures/fake-channel-yt-dlp.mjs');
  process.env.FAKE_CHANNEL_LOG = join(dir, 'runs.log');
  clearConfigCache();
  try {
    execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { env: process.env, stdio: 'pipe' });
    await new MigrationService().runMigrations();
    await writeFile(join(process.env.DATA_DIR!, 'config.json'), JSON.stringify({ ...(await loadConfig()), libraries: [] }));
    clearConfigCache();
    const prisma = getPrismaClient();
    const ids = Array.from({ length: 5 }, (_, i) => `UC${String(i).padStart(22, '0')}`);
    for (const id of ids) await prisma.channel.create({ data: { uploaderId: id, name: id, videoCount: 5, lastScannedAt: new Date().toISOString() } });
    await prisma.channel.create({ data: { uploaderId: 'UC_small_channel_000000', name: 'small', videoCount: 1, lastScannedAt: new Date().toISOString() } });

    await new ChannelImageDownloader().downloadMissingImages();

    const stored = await prisma.channel.findMany({ where: { uploaderId: { in: ids } } });
    assert.ok(stored.every(c => c.avatarPath?.endsWith('avatar.jpg') && c.bannerPath?.endsWith('banner.jpg')));
    assert.equal((await prisma.channel.findUniqueOrThrow({ where: { uploaderId: 'UC_small_channel_000000' } })).avatarPath, null, 'below the 5-video default');

    // Replay the start/end log to find the most runs in flight at once.
    let live = 0, peak = 0;
    const events = (await readFile(process.env.FAKE_CHANNEL_LOG, 'utf8')).trim().split('\n').map(l => l.split(' '))
      .sort((a, b) => Number(a[1]) - Number(b[1]) || (a[0] === 'end' ? -1 : 1));
    for (const [kind] of events) { live += kind === 'start' ? 1 : -1; peak = Math.max(peak, live); }
    assert.equal(events.length, 10);
    assert.equal(peak, 2);
  } finally {
    await disconnectDatabase();
    await rm(dir, { recursive: true, force: true });
  }
});

test('gone channels are flagged, skipped and counted; rate limits do not flag', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yui-channel-gone-test-'));
  useDataDir(dir);
  process.env.YTDLP_PATH = resolve('tests/fixtures/fake-channel-yt-dlp.mjs');
  process.env.FAKE_CHANNEL_LOG = join(dir, 'runs.log');
  clearConfigCache();
  try {
    execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { env: process.env, stdio: 'pipe' });
    await new MigrationService().runMigrations();
    const prisma = getPrismaClient();
    for (const id of ['UCgone', 'UClimited']) await prisma.channel.create({ data: { uploaderId: id, name: id, videoCount: 5, lastScannedAt: new Date().toISOString() } });
    const downloader = new ChannelImageDownloader();
    await downloader.downloadMissingImages();
    const s = await downloader.getStatusSummary();
    assert.equal(s.gone, 1);
    assert.equal(s.missingEither, 1);
    assert.equal(s.missingAvatar, 1);
    assert.equal(s.missingBanner, 1);
    assert.equal((await prisma.channel.findUnique({ where: { uploaderId: 'UClimited' } }))!.goneFromYoutube, false);
    assert.equal((await prisma.channel.findUnique({ where: { uploaderId: 'UCgone' } }))!.goneFromYoutube, true);
  } finally {
    await disconnectDatabase();
    await rm(dir, { recursive: true, force: true });
  }
});

test('banner-less channels are marked checked and stop retrying; 404 is gone and isolated failures mark failed', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yui-channel-nobanner-test-'));
  useDataDir(dir);
  process.env.YTDLP_PATH = resolve('tests/fixtures/fake-channel-yt-dlp.mjs');
  process.env.FAKE_CHANNEL_LOG = join(dir, 'runs.log');
  clearConfigCache();
  try {
    execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { env: process.env, stdio: 'pipe' });
    await new MigrationService().runMigrations();
    const prisma = getPrismaClient();
    for (const id of ['UCnobanner', 'UC404', 'UCbroken']) {
      await prisma.channel.create({ data: { uploaderId: id, name: id, videoCount: 5, lastScannedAt: new Date().toISOString() } });
    }
    const downloader = new ChannelImageDownloader();
    await downloader.downloadMissingImages();
    const s = await downloader.getStatusSummary();
    assert.equal(s.completeChannels, 1, 'banner-less channel counts as complete once checked');
    assert.equal(s.missingEither, 0, 'nothing left to retry');
    assert.equal(s.gone, 1, '404 channel flagged gone');
    assert.equal(s.failed, 1, 'isolated failure flagged failed instead of looping');
    const nobanner = await prisma.channel.findUniqueOrThrow({ where: { uploaderId: 'UCnobanner' } });
    assert.ok(nobanner.avatarPath?.endsWith('avatar.jpg'));
    assert.equal(nobanner.bannerPath, null);
    assert.equal(nobanner.artStatus, 'checked');
  } finally {
    await disconnectDatabase();
    await rm(dir, { recursive: true, force: true });
  }
});
