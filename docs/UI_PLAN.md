# UI overhaul plan (public release)

Goal: someone who has never seen YUI can use it without reading anything. It should
feel like YouTube's layout with YUI's own quiet look, and nothing should read as
machine-generated.

Mockups: `docs/mockups/index.html` (open in a browser), also at
https://claude.ai/artifact/LstWjQbDt5zqnf1fEb5XjE.

Decided (2026-12-05): logo B "Shelf"; red accent by default, with red/amber/green
selectable per browser in Manage → Appearance; square corners stay; Config is renamed
**Manage** (library management); download setup stays on the Downloads page, behind a
settings button.

## Design rules

What makes the current UI look generated, and the rule that replaces it:

| Today | Rule |
|---|---|
| Uppercase monospace labels everywhere (`VIDEOS`, `SCAN MODE`) | Sentence case. Monospace only for file paths. |
| Every block is a 2px box with a header bar; boxes inside boxes | One level of grouping: a list of rows with 1px dividers. No nested boxes. |
| Stat tiles (5 at the top of Config, 4 inside Metadata) | A number only where you can act on it, inline in the row ("21 missing · Fetch"). |
| Badges on every row (`ACTIVE`, `COMPLETED` ×8) | Show state only when it's unusual (paused, failed, running). Normal is silent. |
| A hint sentence under most controls | No helper text unless skipping it loses data. Labels and controls should explain themselves. |
| Uppercase buttons, red rule under each title, red header border | Normal-case buttons. Accent only for the one primary action, progress, and the logo. |
| Save buttons for single settings | Selects and toggles save on change. |

Also: square corners stay (YUI's one signature trait), 1px hairlines, system font stack
(no web font download for a self-hosted app), tabular numbers for times and counts.
No indigo/violet, gradients, glass, or emoji in UI chrome.

## Phases

Each phase ships on its own and is checked at 390px and 1440px.

1. **Kit and shell.** ✅ `components/ui` follows the rules above (Button, Section/Row,
   Select, Menu, Drawer). Header loses the red border; Shelf logo and favicon. Config is
   now Manage (`/manage`, `/configure` redirects), at the bottom of the rail.
2. **Manage.** ✅ One column of row groups: Folders, Scanning, Missing info, Appearance,
   Reset. "Scan now" at the top, full rescan in its ⋯ menu. Auto-scan is a select that
   saves on change. Scan history and reset open in drawers.
3. **Downloads.** ✅ One paste box that works out whether the link is a channel,
   playlist or video. Running job on top; sources as rows (run button and ⋯ menu);
   history in a drawer. Schedule, cookies, yt-dlp and import sit behind the settings
   button.
4. **Watch.** ✅ Description as a plain block with the date. Older/newer as arrow
   buttons by the channel. One "More from <channel>" list: the related endpoint only
   returns the same channel, so a second "Related" tab would repeat it.
5. **Library pages.** ✅ Cards without borders, sentence-case headings, channel page
   sort as tabs (Latest / A–Z / Longest), Channels page as an avatar grid.
6. **First run and states.** ✅ With no videos, Home shows an "Add a folder" button.
7. **Branding and README.** Logo, favicon, screenshots, short README rewrite.

## Found while reviewing

- ✅ A scan cut off by a server stop stayed "Running" forever. Startup now marks those
  failed.
- The local dev database has NAS `/media/...` paths, so thumbnails and playback fail
  locally. Use a small fixture library for screenshots.
