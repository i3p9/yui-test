#!/usr/bin/env node
// Fake yt-dlp for channel image tests: writes avatar/banner into cwd after a short
// delay and logs start/end times so tests can check how many ran at once.
import { appendFileSync, writeFileSync } from 'node:fs';
const url = process.argv.at(-1), id = url.split('/').pop();
if (id === 'UCgone') { console.error('ERROR: [youtube:tab] This channel does not exist.'); process.exit(1); }
if (id === 'UC404') { console.error('ERROR: [youtube:tab] HTTP Error 404: Not Found'); process.exit(1); }
if (id === 'UCbroken') { console.error('ERROR: [youtube:tab] Unexpected extractor parse error'); process.exit(1); }
if (id === 'UClimited') { console.error('HTTP Error 429: Too Many Requests'); process.exit(1); }
appendFileSync(process.env.FAKE_CHANNEL_LOG, `start ${Date.now()}\n`);
await new Promise(r => setTimeout(r, 300));
writeFileSync(`${id} - Videos [${id}].avatar_uncropped.jpg`, 'a');
if (id !== 'UCnobanner') writeFileSync(`${id} - Videos [${id}].banner_uncropped.jpg`, 'b');
appendFileSync(process.env.FAKE_CHANNEL_LOG, `end ${Date.now()}\n`);
