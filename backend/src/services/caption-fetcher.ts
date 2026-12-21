// Fetches YouTube's own captions for videos that have no subtitle file, so they
// show up in transcript search. One video at a time, newest first, at an easy pace.

import {
	mkdir,
	readdir,
	rename,
	rm,
	stat,
	readFile,
} from "fs/promises";
import { existsSync } from "fs";
import { join } from "path";
import { getPrismaClient } from "../lib/database.js";
import { downloadsDir, transcriptsDir } from "../lib/paths.js";
import { chunkLines, parseSubtitles } from "../lib/subtitles.js";
import { runYtDlp, type ProcessResult } from "./yt-dlp-runner.js";

// Captions will never come for these; record that so they aren't asked for again.
export const GONE =
	/video unavailable|private video|has been removed|members-only|account .* terminated|not available in your country|no longer available|this channel does not exist/i;
// Uploaded captions first, then YouTube's own speech captions (en-orig). "en" is uploaded or
// a translation of the auto captions; YouTube has refused translations since Dec 2026.
const CAPTION_LANGS = ["en-orig", "en-US", "en-GB", "en"];
// Checked before GONE: YouTube's rate limit also says "Video unavailable".
export const LIMITED =
	/http error 429|too many requests|not a bot|rate.?limit/i;
// Needs a signed-in, age-verified account: not a refusal, so no waiting. Tried again next run.
export const AGE = /confirm your age|age.?restricted|inappropriate for some users/i;

export interface CaptionFetchState {
	running: boolean;
	total: number;
	done: number;
	found: number;
	current?: string;
	/** e.g. waiting out a YouTube limit */
	note?: string;
	error?: string;
}

class CaptionFetcher {
	state: CaptionFetchState = {
		running: false,
		total: 0,
		done: 0,
		found: 0,
	};
	private stopper: AbortController | null = null;

	start(): boolean {
		if (this.state.running) return false;
		this.stopper = new AbortController();
		this.state = { running: true, total: 0, done: 0, found: 0 };
		void this.run(this.stopper.signal)
			.catch((error) => {
				this.state.error =
					error instanceof Error ? error.message : String(error);
			})
			.finally(() => {
				this.state.running = false;
				this.state.current = undefined;
				this.stopper = null;
			});
		return true;
	}

	stop(): void {
		this.stopper?.abort();
	}

	/** Index a caption file in the transcripts folder, named <id>.<language>.vtt */
	private async index(videoId: string, file: string): Promise<void> {
		const path = join(transcriptsDir(), file);
		const lines = chunkLines(
			parseSubtitles(await readFile(path, "utf-8")),
		);
		await saveTranscript(
			videoId,
			{
				source: "youtube",
				language: file.slice(videoId.length + 1, -4),
				path,
				fileSize: (await stat(path)).size,
			},
			lines,
		);
		this.state.found++;
	}

	/** One yt-dlp call for a video's English captions; returns the best file it wrote, if any. */
	private async download(
		videoId: string,
		temp: string,
		cookies: string,
		signal: AbortSignal,
	) {
		await rm(temp, { recursive: true, force: true });
		await mkdir(temp, { recursive: true });
		const result = await runYtDlp(
			[
				"--skip-download",
				"--write-subs",
				"--write-auto-subs",
				// Only these few tracks: each extra one is another request to YouTube.
				"--sub-langs",
				CAPTION_LANGS.join(","),
				"--sub-format",
				"vtt",
				"-o",
				join(temp, "%(id)s.%(ext)s"),
				...(existsSync(cookies) ? ["--cookies", cookies] : []),
				"--",
				`https://www.youtube.com/watch?v=${videoId}`,
			],
			{ signal, timeoutMs: 120_000 },
		);
		const files = signal.aborted
			? []
			: (await readdir(temp)).filter(
					(f) => f.startsWith(videoId) && f.endsWith(".vtt"),
				);
		const best =
			CAPTION_LANGS.map((l) => `${videoId}.${l}.vtt`).find((f) =>
				files.includes(f),
			) ?? files.sort()[0];
		return { result, best };
	}

	private async run(signal: AbortSignal): Promise<void> {
		const prisma = getPrismaClient();
		let videos = await missingVideos();
		this.state.total = videos.length;
		const temp = join(transcriptsDir(), ".incoming");
		await mkdir(temp, { recursive: true });

		// Caption files already in the folder (e.g. fetched on another machine) go in first.
		const present = new Set(await readdir(transcriptsDir()));
		const local = new Map<string, string>();
		for (const { videoId } of videos) {
			const file = CAPTION_LANGS.map(
				(l) => `${videoId}.${l}.vtt`,
			).find((f) => present.has(f));
			if (file) local.set(videoId, file);
		}
		for (const [videoId, file] of local) {
			if (signal.aborted) return;
			await this.index(videoId, file);
			this.state.done++;
		}
		if (local.size)
			console.log(
				`Captions: imported ${local.size} from ${transcriptsDir()}`,
			);
		videos = videos.filter((v) => !local.has(v.videoId));
		const cookies = join(downloadsDir(), "cookies.txt");
		let failedInARow = 0;

		const pause = Number(process.env.CAPTION_PAUSE_MS ?? 4000);
		const sleep = (ms: number) =>
			new Promise<void>((done) => {
				const timer = setTimeout(done, ms);
				signal.addEventListener(
					"abort",
					() => {
						clearTimeout(timer);
						done();
					},
					{ once: true },
				);
			});

		for (const { videoId, title } of videos) {
			if (signal.aborted) return;
			this.state.current = title;
			let result: ProcessResult | undefined, best: string | undefined;
			// When YouTube refuses, wait and ask again: about a minute, then five.
			for (const wait of [0, pause * 15, pause * 75]) {
				if (wait) {
					this.state.note = `YouTube is limiting requests, waiting ${Math.round(wait / 60_000) || 1} min`;
					console.log(`Captions: ${this.state.note}`);
					await sleep(wait);
					this.state.note = undefined;
				}
				if (signal.aborted) return;
				({ result, best } = await this.download(
					videoId,
					temp,
					cookies,
					signal,
				));
				if (signal.aborted) return;
				if (best || !result.error || !LIMITED.test(result.error))
					break;
			}

			if (best) {
				await rename(join(temp, best), join(transcriptsDir(), best));
				await this.index(videoId, best);
				failedInARow = 0;
				console.log(
					`Captions for ${videoId}: found (${best.slice(videoId.length + 1, -4)})`,
				);
			} else if (!result!.error || (GONE.test(result!.error) && !LIMITED.test(result!.error))) {
				await saveTranscript(
					videoId,
					{
						source: "none",
						language: null,
						path: "",
						fileSize: null,
					},
					[],
				);
				failedInARow = 0;
				console.log(`Captions for ${videoId}: none on YouTube`);
			} else if (AGE.test(result!.error)) {
				console.log(
					`Captions for ${videoId}: skipped, age-restricted (needs cookies from a signed-in account)`,
				);
			} else {
				const reason =
					result!.error.trim().split("\n").pop()?.slice(0, 200) ||
					"yt-dlp failed";
				console.warn(`Captions for ${videoId}: skipped, ${reason}`);
				// Skipped, so it's tried again next time. Several in a row means YouTube
				// is refusing everything for now.
				if (++failedInARow >= 3) {
					this.state.error = LIMITED.test(result!.error)
						? "YouTube is limiting requests. Try again later, or add YouTube cookies in Manage."
						: reason;
					console.warn(`Captions: stopped, ${this.state.error}`);
					return;
				}
			}
			this.state.done++;
			await sleep(pause);
		}
		console.log(`Captions: done, ${this.state.found} found`);
		await rm(temp, { recursive: true, force: true });
	}
}

/** Replace a video's transcript; the video may have been removed meanwhile, which is fine. */
export async function saveTranscript(
	videoId: string,
	transcript: {
		source: string;
		language: string | null;
		path: string;
		fileSize: number | null;
	},
	lines: { startMs: number; text: string }[],
): Promise<void> {
	const prisma = getPrismaClient();
	const data = { ...transcript, indexedAt: new Date().toISOString() };
	try {
		await prisma.$transaction([
			prisma.transcriptLine.deleteMany({ where: { videoId } }),
			prisma.transcript.upsert({
				where: { videoId },
				create: { videoId, ...data },
				update: data,
			}),
			prisma.transcriptLine.createMany({
				data: lines.map((l) => ({ videoId, ...l })),
			}),
		]);
	} catch (error) {
		if (
			!(await prisma.video.findUnique({
				where: { videoId },
				select: { videoId: true },
			}))
		)
			return;
		throw error;
	}
}

export const captionFetcher = new CaptionFetcher();

/** Videos with neither a subtitle file nor a transcript yet, newest first. */
export function missingVideos() {
	return getPrismaClient().video.findMany({
		where: {
			missingOnDisk: false,
			transcript: null,
			subtitles: { none: {} },
		},
		select: { videoId: true, title: true },
		orderBy: { uploadDate: "desc" },
	});
}

/** How many videos have searchable text, how many YouTube had nothing for, and how many are left to try. */
export async function transcriptStatus() {
	const prisma = getPrismaClient();
	const [videos, withText, none, untried] = await Promise.all([
		prisma.video.count({ where: { missingOnDisk: false } }),
		prisma.transcript.count({
			where: {
				lines: { some: {} },
				video: { missingOnDisk: false },
			},
		}),
		prisma.transcript.count({
			where: { source: "none", video: { missingOnDisk: false } },
		}),
		prisma.video.count({
			where: {
				missingOnDisk: false,
				transcript: null,
				subtitles: { none: {} },
			},
		}),
	]);
	return {
		videos,
		withText,
		none,
		untried,
		fetch: captionFetcher.state,
	};
}
