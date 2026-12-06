# UI overhaul plan (public release)

Goal: someone who has never seen YUI can use it without reading anything. It should
feel like YouTube's layout with YUI's own quiet look, and nothing should read as
machine-generated.

Mockups: https://claude.ai/artifact/LstWjQbDt5zqnf1fEb5XjE (Settings, Watch, Home,
Downloads, logo options).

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

1. **Kit and shell.** Update `components/ui` to the rules above (Button, Row/List,
   Select, Toggle, Menu, Dialog). Header loses the red border; logo per the chosen
   brand option. Rename Config → Settings (`/settings`, redirect `/configure`), and
   move it to the bottom of the rail.
2. **Settings.** One column of row groups: Folders, Scanning, Missing info, Downloads,
   Reset. "Scan now" at the top, with full rescan in its ⋯ menu. Auto-scan is a select
   (Off / 12h / 2 days / weekly). Scan history and reset move into a drawer and dialog.
   Download setup (schedule, cookies, tools) moves here from the Downloads page.
3. **Downloads.** One paste box that works out whether the link is a channel,
   playlist or video. Running job on top; sources as rows (status only when notable,
   run and ⋯ menu); history behind one row. Import stays in the ⋯ menu.
4. **Watch.** Description as a plain block, no border. Previous/next as icon buttons
   by the channel. Up next tabs: "From <channel>" and "Related".
5. **Library pages.** Cards without borders, sentence-case headings, channel page
   sort as tabs (Latest / Oldest / Longest), Channels page as an avatar grid.
6. **First run and states.** With no folders, Home shows a single "Add a folder"
   action. Skeletons match final layout; errors say what to do.
7. **Branding and README.** Logo, favicon, screenshots, short README rewrite.

## Found while reviewing

- A scan from Mar 7 still shows "Running" in scan history: a scan log is never closed
  when the server stops mid-scan. Close stale ones on startup.
- The local dev database has NAS `/media/...` paths, so thumbnails and playback fail
  locally. Use a small fixture library for screenshots.
