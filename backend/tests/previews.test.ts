// Seek-bar previews: tile layout, the VTT, the route and the PREVIEWS=false switch.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { useDataDir } from '../src/lib/paths.js';
import previewRoutes from '../src/routes/previews.js';
import { generatePreviews, hasPreviews, previewFiles, previewLayout, previewVtt } from '../src/services/previews.js';

test('layout keeps at most 100 tiles, at least 2 seconds apart', () => {
  assert.deepEqual(previewLayout(30), { interval: 2, count: 15, columns: 10, rows: 2, width: 160, height: 90 });
  assert.deepEqual(previewLayout(7), { interval: 2, count: 4, columns: 4, rows: 1, width: 160, height: 90 });
  const long = previewLayout(3 * 3600);
  assert.equal(long.interval, 108);
  assert.equal(long.count, 100);
  assert.equal(long.rows, 10);
});

test('the VTT points each stretch of time at its tile', () => {
  const vtt = previewVtt(25);
  assert.ok(vtt.startsWith('WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nsprite.jpg#xywh=0,0,160,90\n'));
  assert.match(vtt, /00:00:20\.000 --> 00:00:22\.000\nsprite\.jpg#xywh=0,90,160,90/);
  assert.match(vtt, /00:00:24\.000 --> 00:00:25\.000\nsprite\.jpg#xywh=320,90,160,90\n$/);
});

test('the route serves the VTT with the token on sprite links, and PREVIEWS=false hides it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yui-previews-test-'));
  useDataDir(dir);
  const app = Fastify();
  try {
    await app.register(previewRoutes, { prefix: '/api/previews' });
    assert.equal((await app.inject('/api/previews/abc/thumbs.vtt')).statusCode, 404);
    const files = previewFiles('abc');
    await mkdir(join(dir, 'previews', 'abc'), { recursive: true });
    await writeFile(files.sprite, 'jpg');
    await writeFile(files.vtt, previewVtt(4));
    assert.ok(hasPreviews('abc'));
    const vtt = await app.inject('/api/previews/abc/thumbs.vtt?token=a/b');
    assert.equal(vtt.statusCode, 200);
    assert.match(vtt.body, /sprite\.jpg\?token=a%2Fb#xywh=0,0,160,90/);
    assert.equal((await app.inject('/api/previews/abc/sprite.jpg')).body, 'jpg');

    process.env.PREVIEWS = 'false';
    assert.equal(hasPreviews('abc'), false);
    assert.equal((await app.inject('/api/previews/abc/thumbs.vtt')).statusCode, 404);
    assert.equal((await app.inject('/api/previews/abc/sprite.jpg')).statusCode, 404);
  } finally {
    delete process.env.PREVIEWS;
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});

const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();

test('ffmpeg makes one sprite sheet', { skip: !hasFfmpeg && 'ffmpeg not installed' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yui-previews-gen-'));
  useDataDir(dir);
  try {
    const video = join(dir, 'clip.mp4');
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=12:size=320x240:rate=10', '-g', '10', video]);
    await generatePreviews('clip', video, 12);
    const files = previewFiles('clip');
    assert.ok(existsSync(files.sprite) && existsSync(files.vtt));
    const size = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', files.sprite]).toString().trim();
    assert.equal(size, '960,90'); // 6 tiles of 160x90 in one row
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
