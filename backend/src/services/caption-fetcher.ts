// Fetches YouTube's own captions for videos that have no subtitle file, so they
// show up in transcript search. One video at a time, newest first, at an easy pace.

import { mkdir, readdir, rename, rm, stat, readFile } from "fs/promises";
import { existsSync } from "fs";
import { join } from "path";
import { getPrismaClient } from "../lib/database.js";
import { downloadsDir, transcriptsDir } from "../lib/paths.js";
import { chunkLines, parseSubtitles } from "../lib/subtitles.js";
import { runYtDlp } from "./yt-dlp-runner.js";

// Captions will never come for these; record that so they aren't asked for again.
const GONE = /video unavailable|private video|has been removed|members-only|account .* terminated|not available in your country|no longer available/i;
const LIMITED = /http error 429|too many requests|sign in to confirm|rate.?limit/i;

export interface CaptionFetchState {
	running: boolean;
	total: number;
	done: number;
	found: number;
	current?: string;
	error?: string;
}

class CaptionFetcher {
	state: CaptionFetchState = { running: false, total: 0, done: 0, found: 0 };
	private stopper: AbortController | null = null;

	start(): boolean {
		if (this.state.running) return false;
		this.stopper = new AbortController();
		this.state = { running: true, total: 0, done: 0, found: 0 };
		void this.run(this.stopper.signal)
			.catch((error) => { this.state.error = error instanceof Error ? error.message : String(error); })
			.finally(() => { this.state.running = false; this.state.current = undefined; this.stopper = null; });
		return true;
	}

	stop(): void {
		this.stopper?.abort();
	}

	private async run(signal: AbortSignal): Promise<void> {
		const prisma = getPrismaClient();
		const videos = await prisma.video.findMany({
			where: { missingOnDisk: false, transcript: null, subtitles: { none: {} } },
			select: { videoId: true, title: true },
			orderBy: { uploadDate: "desc" },
		});
		this.state.total = videos.length;
		const temp = join(transcriptsDir(), ".incoming");
		await mkdir(temp, { recursive: true });
		const cookies = join(downloadsDir(), "cookies.txt");
		let failedInARow = 0;

		for (const { videoId, title } of videos) {
			if (signal.aborted) return;
			this.state.current = title;
			await rm(temp, { recursive: true, force: true });
			await mkdir(temp, { recursive: true });
			const result = await runYtDlp([
				"--skip-download", "--write-subs", "--write-auto-subs",
				// "en" is the auto captions (translated when the video is in another language);
				// en-US/en-GB only exist when someone uploaded captions. Each extra track is another request.
				"--sub-langs", "en,en-US,en-GB", "--sub-format", "vtt",
				"-o", join(temp, "%(id)s.%(ext)s"),
				...(existsSync(cookies) ? ["--cookies", cookies] : []),
				"--", `https://www.youtube.com/watch?v=${videoId}`,
			], { signal, timeoutMs: 120_000 });
			if (signal.aborted) return;

			const files = (await readdir(temp)).filter((f) => f.startsWith(videoId) && f.endsWith(".vtt"));
			// Uploaded captions first, then the auto captions.
			const best = ["en-US", "en-GB", "en"].map((l) => `${videoId}.${l}.vtt`).find((f) => files.includes(f)) ?? files.sort()[0];

			if (best) {
				const language = best.slice(videoId.length + 1, -4);
				const path = join(transcriptsDir(), best);
				await rename(join(temp, best), path);
				const lines = chunkLines(parseSubtitles(await readFile(path, "utf-8")));
				await save(videoId, { source: "youtube", language, path, fileSize: (await stat(path)).size }, lines);
				this.state.found++;
				failedInARow = 0;
			} else if (!result.error || GONE.test(result.error)) {
				await save(videoId, { source: "none", language: null, path: "", fileSize: null }, []);
				failedInARow = 0;
			} else {
				const reason = result.error.trim().split("\n").pop()?.slice(0, 200) || "yt-dlp failed";
				console.warn(`Captions for ${videoId}: ${reason}`);
				// Skipped, so it's tried again next time. YouTube refuses the odd video;
				// several in a row means it's refusing everything for now.
				if (++failedInARow >= 3) {
					this.state.error = LIMITED.test(result.error)
						? "YouTube is limiting requests. Try again later, or add cookies under Downloads → settings."
						: reason;
					return;
				}
			}
			this.state.done++;
			await new Promise((done) => setTimeout(done, Number(process.env.CAPTION_PAUSE_MS ?? 4000)));
		}
		await rm(temp, { recursive: true, force: true });
	}
}

/** Replace a video's transcript; the video may have been removed meanwhile, which is fine. */
async function save(videoId: string, transcript: { source: string; language: string | null; path: string; fileSize: number | null },
	lines: { startMs: number; text: string }[]): Promise<void> {
	const prisma = getPrismaClient();
	const data = { ...transcript, indexedAt: new Date().toISOString() };
	try {
		await prisma.$transaction([
			prisma.transcriptLine.deleteMany({ where: { videoId } }),
			prisma.transcript.upsert({ where: { videoId }, create: { videoId, ...data }, update: data }),
			prisma.transcriptLine.createMany({ data: lines.map((l) => ({ videoId, ...l })) }),
		]);
	} catch (error) {
		if (!(await prisma.video.findUnique({ where: { videoId }, select: { videoId: true } }))) return;
		throw error;
	}
}

export const captionFetcher = new CaptionFetcher();

/** How many videos have searchable text, how many YouTube had nothing for, and how many are left to try. */
export async function transcriptStatus() {
	const prisma = getPrismaClient();
	const [videos, withText, none, untried] = await Promise.all([
		prisma.video.count({ where: { missingOnDisk: false } }),
		prisma.transcript.count({ where: { source: { not: "none" }, video: { missingOnDisk: false } } }),
		prisma.transcript.count({ where: { source: "none", video: { missingOnDisk: false } } }),
		prisma.video.count({ where: { missingOnDisk: false, transcript: null, subtitles: { none: {} } } }),
	]);
	return { videos, withText, none, untried, fetch: captionFetcher.state };
}
