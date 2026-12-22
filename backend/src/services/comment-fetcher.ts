// Fetches comments for videos saved without them, into data/comments/<id>.json (see comments.ts).
// The same as the yt-dlp backfill command in docs/development.md, one video at a time, newest first.
import { existsSync } from "fs";
import { mkdir, readFile, rename, rm, stat, writeFile } from "fs/promises";
import { join } from "path";
import { getPrismaClient } from "../lib/database.js";
import { commentsDir } from "../lib/paths.js";
import { classifyYtDlpError, compactYtDlpError, LIMITED, RATE_LIMIT_MESSAGE } from "../lib/youtube-errors.js";
import { forgetCommentStatus, missingComments } from "./comments.js";
import { cookieFile } from "./download-storage.js";
import { runYtDlp, type ProcessResult } from "./yt-dlp-runner.js";

export interface CommentFetchState {
	running: boolean;
	total: number;
	done: number;
	found: number;
	note?: string;
	error?: string;
	recentErrors?: Array<{ id: string; reason: string }>;
}

class CommentFetcher {
	state: CommentFetchState = { running: false, total: 0, done: 0, found: 0 };
	private stopper: AbortController | null = null;

	start(): boolean {
		if (this.state.running) return false;
		this.stopper = new AbortController();
		this.state = { running: true, total: 0, done: 0, found: 0, recentErrors: [] };
		void this.run(this.stopper.signal)
			.catch((error) => { this.state.error = error instanceof Error ? error.message : String(error); })
			.finally(() => { forgetCommentStatus(); this.state.running = false; this.state.note = undefined; this.stopper = null; });
		return true;
	}

	stop(): void { this.stopper?.abort(); }

	clearErrors(): void {
		this.state = { ...this.state, error: undefined, recentErrors: [] };
	}

	private async run(signal: AbortSignal): Promise<void> {
		const prisma = getPrismaClient();
		const pause = Number(process.env.COMMENT_PAUSE_MS ?? 10_000);
		const sleep = (ms: number) => new Promise<void>((done) => {
			const timer = setTimeout(done, ms);
			signal.addEventListener("abort", () => { clearTimeout(timer); done(); }, { once: true });
		});
		this.state.note = "Checking every video…";
		const ids = await missingComments();
		this.state.note = undefined;
		this.state.total = ids.length;
		await mkdir(commentsDir(), { recursive: true });
		let failedInARow = 0;

		for (const id of ids) {
			if (signal.aborted) return;
			// Written beside the final file and moved in only when yt-dlp finished, so a failure leaves nothing.
			const temp = join(commentsDir(), `.${id}.json`);
			let result: ProcessResult | undefined;
			// When YouTube refuses, wait and ask again: about a minute, then five.
			for (const wait of [0, 60_000, 300_000]) {
				if (wait) {
					this.state.note = `YouTube is limiting requests, waiting ${wait / 60_000} min`;
					console.log(`Comments: ${this.state.note}`);
					await sleep(wait);
					this.state.note = undefined;
				}
				if (signal.aborted) return;
				result = await runYtDlp([
					"--skip-download", "--no-write-info-json", "--write-comments",
					"--extractor-args", "youtube:max_comments=200,100,100,5;comment_sort=top",
					// A short gap between the pages of comments, as yt-dlp's -t sleep does.
					"--sleep-requests", "0.75",
					"--print-to-file", "%(comments)j", temp,
					...(existsSync(cookieFile()) ? ["--cookies", cookieFile()] : []),
					"--", `https://www.youtube.com/watch?v=${id}`,
				], { signal, timeoutMs: 600_000 });
				if (signal.aborted) { await rm(temp, { force: true }); return; }
				if (!result.error || !LIMITED.test(result.error)) break;
			}
			const error = result!.error;
			if (!error && existsSync(temp)) {
				const dest = join(commentsDir(), `${id}.json`);
				await rename(temp, dest);
				const size = (await stat(dest).catch(() => null))?.size ?? 0;
				const empty = size < 16 && ["null", "[]"].includes((await readFile(dest, "utf-8").catch(() => "")).trim());
				if (!empty) this.state.found++;
				failedInARow = 0;
				console.log(`Comments for ${id}: ${empty ? "none" : "saved"}`);
			} else {
				const kind = classifyYtDlpError(error);
				const reason = compactYtDlpError(error, "yt-dlp wrote nothing");
				if (kind === "gone") {
					await prisma.video.update({ where: { videoId: id }, data: { goneFromYoutube: true } }).catch(() => {});
					await writeFile(join(commentsDir(), `${id}.json`), "null\n");
					failedInARow = 0;
					console.log(`Comments for ${id}: video is gone from YouTube`);
				} else if (kind === "age") {
					await writeFile(join(commentsDir(), `${id}.json`), JSON.stringify({ skipped: "age" }) + "\n");
					console.log(`Comments for ${id}: skipped, age-restricted`);
				} else if (kind === "limited") {
					console.warn(`Comments for ${id}: rate-limited, ${reason}`);
					if (++failedInARow >= 3) {
						this.state.error = RATE_LIMIT_MESSAGE;
						console.warn(`Comments: stopped, ${this.state.error}`);
						await rm(temp, { force: true });
						return;
					}
				} else {
					console.warn(`Comments for ${id}: failed, ${reason}`);
					this.state.recentErrors = [...(this.state.recentErrors ?? []), { id, reason }].slice(-10);
					if (++failedInARow >= 3) {
						this.state.error = reason;
						console.warn(`Comments: stopped, ${this.state.error}`);
						await rm(temp, { force: true });
						return;
					}
					await writeFile(join(commentsDir(), `${id}.json`), JSON.stringify({ skipped: "failed", reason }) + "\n");
				}
			}
			await rm(temp, { force: true });
			this.state.done++;
			await sleep(pause);
		}
		console.log(`Comments: done, ${this.state.found} saved`);
	}
}

export const commentFetcher = new CommentFetcher();
