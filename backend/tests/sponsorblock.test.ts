// SponsorBlock lookups by hash prefix, with fetch mocked.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { createHash } from 'node:crypto';
import { getSegments } from '../src/services/sponsorblock.js';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; delete process.env.SPONSORBLOCK; });

function mockFetch(respond: (url: string) => Response) {
  const urls: string[] = [];
  globalThis.fetch = (async (input: any) => { urls.push(String(input)); return respond(String(input)); }) as typeof fetch;
  return urls;
}

test('asks by hash prefix and picks the matching video', async () => {
  const id = 'aaaaaaaaaa1';
  const urls = mockFetch(() => Response.json([
    { videoID: 'other', segments: [{ category: 'sponsor', actionType: 'skip', segment: [1, 2] }] },
    { videoID: id, segments: [
      { category: 'sponsor', actionType: 'skip', segment: [60, 90.5] },
      { category: 'sponsor', actionType: 'skip', segment: [10, 20] },
      { category: 'sponsor', actionType: 'mute', segment: [30, 40] },
      { category: 'sponsor', actionType: 'skip', segment: [50, 50] },
    ] },
  ]));
  assert.deepEqual(await getSegments(id), [
    { start: 10, end: 20, category: 'sponsor' },
    { start: 60, end: 90.5, category: 'sponsor' },
  ]);
  const prefix = createHash('sha256').update(id).digest('hex').slice(0, 4);
  assert.equal(urls.length, 1);
  assert.ok(urls[0].includes(`/skipSegments/${prefix}?`));
  assert.ok(!urls[0].includes(id));

  await getSegments(id); // cached
  assert.equal(urls.length, 1);
});

test('no segments, errors and failures are an empty list', async () => {
  mockFetch(() => new Response('Not Found', { status: 404 }));
  assert.deepEqual(await getSegments('aaaaaaaaaa2'), []);
  mockFetch(() => new Response('oops', { status: 500 }));
  assert.deepEqual(await getSegments('aaaaaaaaaa3'), []);
  globalThis.fetch = (async () => { throw new Error('offline'); }) as typeof fetch;
  assert.deepEqual(await getSegments('aaaaaaaaaa4'), []);
});

test('SPONSORBLOCK=false makes no request', async () => {
  process.env.SPONSORBLOCK = 'false';
  const urls = mockFetch(() => Response.json([]));
  assert.deepEqual(await getSegments('aaaaaaaaaa5'), []);
  assert.equal(urls.length, 0);
});
