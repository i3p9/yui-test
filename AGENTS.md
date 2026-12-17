# AGENTS.md

Instructions for any coding agent working on yui (Claude Code, Codex, Antigravity, others).
yui is a self-hosted web app for browsing and watching a local YouTube archive (yt-dlp downloads).
Read [README.md](README.md) only if you need the product overview; [docs/development.md](docs/development.md) has setup and layout.

## How to work: one feature per session

Sessions are short and start fresh. The repo carries the memory, not the chat.

1. **Start:** read [docs/handoff.md](docs/handoff.md) and `git log --oneline -10`. Nothing else until the task needs it.
2. **Pick one item** from "Next" in the handoff (or what the user asks). Don't start a second one in the same session.
3. **Plan small:** if it's more than a few files, write the steps as a checklist under "Now" in the handoff before coding.
4. **Build, then verify:** run the tests and typecheck below; for UI, look at it in the browser. Say what you didn't verify.
5. **Check it off:** update docs/handoff.md (move the item to "Done", note anything the next session must know), update user docs if behaviour changed.
6. **Stop:** ask the user before committing. Then tell them it's a good point to start a new session.

If the session gets long or drifts to a second topic, update the handoff and suggest a new session instead of carrying on.

## Saving tokens

- Search before reading: `grep -rn` / `rg` for the symbol, then read only the lines around it (`sed -n 40,90p file`). Don't open whole large files.
- Don't re-read a file you just edited or already read this session.
- Never print big outputs: pipe logs and test runs through `tail`, `grep`, `head`. Test output: just pass/fail lines unless something failed.
- Don't read `node_modules`, `dist`, lock files, `data/`, `dev-data/`, `test-data/`, or images unless the task is about them.
- Don't restate code or plans back to the user at length; short summaries, then the result.
- Durable facts go in this file or docs/handoff.md, not in chat. Per-tool memory isn't shared with the other agents.
- Spawn sub-agents only when the user asks.

## Commands

```sh
cd backend && node --import tsx --test tests/*.test.ts   # backend tests (all must pass)
cd backend && npx tsc --noEmit -p .                       # backend typecheck
cd frontend && npx tsc -b && rm -f tsconfig.tsbuildinfo   # frontend typecheck (remove the build info after)
make dev                                                  # backend :3001, frontend :3000, data in dev-data/
```

A second copy for testing: `cd backend && DATA_DIR=/tmp/yui-test PORT=3011 npx tsx src/index.ts` and
`cd frontend && API_PORT=3011 npx vite --port 3010 --strictPort`.

## Rules

- **Commits:** only when the user asks. Style `type: short lowercase` (feat, fix, chore, docs), one line, no body, no AI attribution. Never commit on `main`; use a branch. The user pushes.
- **Keep code minimal:** the least code that does the job; optional features sit behind an env kill switch (e.g. `DOWNLOAD_COMMENTS=false`).
- **yt-dlp:** never pin its version; it's always latest. Don't add workarounds for YouTube's 429s/rate limits beyond waiting and stopping.
- **UI:** quiet and YouTube-familiar, nothing that looks AI-made, minimal helper text. See Conventions in docs/development.md.
- **Paths:** all data-folder paths come from `backend/src/lib/paths.ts`.
- **Private data:** never read or print `cookies.txt` files, and never touch `docs/feature/downloader/youtube/`. Don't put the user's personal details in requests to outside services.
- **Database:** SQLite in WAL mode; back up only with the container stopped (or copy the -wal/-shm files too).
- **NAS:** the user downloads with their own systemd yt-dlp script on the NAS; yui's built-in downloader is tested locally only. Don't suggest turning it on there unless asked.
