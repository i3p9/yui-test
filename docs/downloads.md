# Downloads

yui can download channels, playlists, your liked videos and single videos with
yt-dlp. It's optional: set `DOWNLOADS_ENABLED=false` and the Downloads page and its
background worker go away. Browsing and scanning never depend on it.

## Before you start

The folder you download into has to be a library on the Manage page, and yui needs
write access to it. In Docker, that means removing `:ro` from the media mount.

Liked videos, private playlists and age-restricted videos also need your YouTube cookies.
Export a `cookies.txt` (Netscape format) from a browser where you're logged in, and add it
under Manage → YouTube cookies. yui checks the file is signed in and not expired, then asks
YouTube whether it accepts it; **Check** asks again later. One account is supported.

## Adding something

Paste a link into the box on the Downloads page. A video link downloads that video
once. A channel or playlist link becomes a source you can run again later.

For a source you choose the quality (up to 720p, up to 1080p, or best), the folder to
save into, and which videos to fetch: everything, or only uploads since a date.
Changing the quality later only affects new downloads; yui never replaces a file it
already has.

## Running

Use ▶ on a source, or **Run all**. Sources run one at a time, lowest run order first.
To run them automatically, pick an interval under settings → Run sources; it's off
until you do. New videos are scanned into the library when the queued runs finish.

**Stop** cancels the current run and keeps the videos that already finished. Each run
is listed under History, where **Retry** runs it again (skipping videos that are
already done) and **Retry scan** adds its files to the library without downloading
anything.

## archive.txt

Every downloaded video ID is recorded in `data/downloads/archive.txt`, in yt-dlp's
own format, and yui won't download those videos again. You can download the file from
settings, for example to carry it to a new setup.

## Coming from your own yt-dlp scripts

1. Stop yui and back up `data/` and your existing `archive.txt`.
2. Under settings → **Import from yt-dlp lists**, choose the destination folder and
   upload your URL lists (one per quality) and your `archive.txt`. Preview, then
   import. Nothing starts downloading.
3. Stop your own scripts for those channels before running them in yui. Two
   downloaders working on the same channel will download everything twice.

Imported archive entries are merged with yui's, never replaced.

## Liked videos

A liked video that's also in a channel folder is stored once and shows up in both
places, with one watch position. Unliking a video on YouTube doesn't remove anything
from yui.

## How files are written

Downloads go into a hidden `.yui-staging` folder inside the library and move into
place once complete, so a scan never sees half-written files. If that move fails, for
example because of permissions or a name clash, yui pauses downloads and shows why.
Existing files are never overwritten.

The info.json includes the video's top 100 comments and up to 5 replies each, shown under
the video. That's a few extra requests per video; `DOWNLOAD_COMMENTS=false` turns it off.

## yt-dlp

The Docker image updates yt-dlp when it starts and once a day, because YouTube breaks
old versions often. The version in use is shown under settings. Outside Docker, yui
needs `yt-dlp`, `ffmpeg` and Node on your PATH; `YTDLP_PATH` points it at a specific
yt-dlp.
