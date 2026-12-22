// Transcribes videos that have no captions with whisper.cpp, on this machine.
// Opt-in: the speech model is downloaded the first time a run starts, never before.

import { spawn } from "child_process";
import { createWriteStream, existsSync } from "fs";
import { mkdir, readFile, rename, rm, stat } from "fs/promises";
import { availableParallelism, setPriority, tmpdir } from "os";
import { join } from "path";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { getPrismaClient } from "../lib/database.js";
import { transcriptsDir, whisperDir } from "../lib/paths.js";
import { chunkLines, parseSubtitles } from "../lib/subtitles.js";
import { saveTranscript } from "./caption-fetcher.js";

// English "base" model, quantised: good accuracy at a size and speed an older CPU manages.
const MODEL = { file: "ggml-base.en-q5_1.bin", bytes: 59_721_011 };
const MODEL_URL = `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${MODEL.file}`;
const binary = () => process.env.WHISPER_PATH || "whisper-cli";
const modelPath = () => join(whisperDir(), MODEL.file);
// Leave a core free so playback stays smooth; the work also runs at the lowest priority.
const THREADS = Math.max(1, availableParallelism() - 1);

/** Videos with no text at all: no subtitle file, and nothing from YouTube yet (excludes prior Whisper failures). */
const candidates = {
	missingOnDisk: false,
	subtitles: { none: {} },
	OR: [
		{ transcript: null },
		{ transcript: { source: { in: ["none", "age", "failed"] } } },
	],
};

export interface TranscribeState {
	running: boolean;
	phase?: "model" | "transcribing";
	modelPercent?: number;
	total: number;
	done: number;
	current?: string;
	/** estimate from the speed so far */
	secondsLeft?: number;
	error?: string;
	recentErrors?: Array<{ id: string; reason: string }>;
}

/** Runs a program at the lowest priority; resolves to null on success, else the last line it printed. */
function run(command: string, args: string[], signal: AbortSignal): Promise<string | null> {
	return new Promise((resolve) => {
		let tail = "";
		const child = spawn(command, args, { signal, stdio: ["ignore", "ignore", "pipe"] });
		try { if (child.pid) setPriority(child.pid, 19); } catch { /* not allowed here; runs at normal priority */ }
		child.stderr.on("data", (data) => { tail = (tail + data).slice(-2000); });
		child.on("error", (error) => resolve(error.message));
		child.on("close", (code) => resolve(code === 0 ? null : tail.trim().split("\n").pop() || `exited with ${code}`));
	});
}

class Transcriber {
	state: TranscribeState = { running: false, total: 0, done: 0 };
	private stopper: AbortController | null = null;

	start(): boolean {
		if (this.state.running) return false;
		this.stopper = new AbortController();
		this.state = { running: true, total: 0, done: 0, recentErrors: [] };
		void this.run(this.stopper.signal)
			.catch((error) => { if (!this.stopper?.signal.aborted) this.state.error = error instanceof Error ? error.message : String(error); })
			.finally(() => { this.state = { ...this.state, running: false, phase: undefined, current: undefined, secondsLeft: undefined }; this.stopper = null; });
		return true;
	}

	clearErrors(): void {
		this.state = { ...this.state, error: undefined, recentErrors: [] };
	}

	stop(): void {
		this.stopper?.abort();
	}

	private async downloadModel(signal: AbortSignal): Promise<void> {
		this.state.phase = "model";
		await mkdir(whisperDir(), { recursive: true });
		const response = await fetch(MODEL_URL, { signal });
		if (!response.ok || !response.body) throw new Error(`Could not download the speech model (HTTP ${response.status})`);
		const part = `${modelPath()}.part`;
		let received = 0;
		const body = Readable.fromWeb(response.body as import("stream/web").ReadableStream);
		body.on("data", (chunk: Buffer) => { received += chunk.length; this.state.modelPercent = Math.min(99, Math.floor((received * 100) / MODEL.bytes)); });
		await pipeline(body, createWriteStream(part), { signal });
		await rename(part, modelPath());
		console.log(`Whisper: downloaded ${MODEL.file}`);
	}

	private async run(signal: AbortSignal): Promise<void> {
		if (!existsSync(modelPath())) await this.downloadModel(signal);
		this.state.phase = "transcribing";
		const videos = await getPrismaClient().video.findMany({
			where: candidates,
			select: { videoId: true, title: true, videoPath: true, durationSeconds: true },
			orderBy: { uploadDate: "desc" },
		});
		this.state.total = videos.length;
		const temp = join(tmpdir(), "yui-whisper");
		await mkdir(temp, { recursive: true });
		await mkdir(transcriptsDir(), { recursive: true });
		let audioLeft = videos.reduce((sum, v) => sum + (v.durationSeconds ?? 0), 0);
		let audioDone = 0, workSeconds = 0, failedInARow = 0;

		for (const video of videos) {
			if (signal.aborted) return;
			this.state.current = video.title;
			const began = Date.now();
			const wav = join(temp, `${video.videoId}.wav`);
			const out = join(transcriptsDir(), `${video.videoId}.whisper`);
			// whisper.cpp reads 16 kHz mono WAV.
			let error = await run("ffmpeg", ["-v", "error", "-y", "-i", video.videoPath, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wav], signal);
			if (!error) error = await run(binary(), ["-m", modelPath(), "-f", wav, "-t", String(THREADS), "-np", "-ovtt", "-of", out], signal);
			await rm(wav, { force: true });
			if (signal.aborted) return;

			if (error) {
				console.warn(`Whisper: ${video.videoId} failed, ${error}`);
				this.state.recentErrors = [...(this.state.recentErrors ?? []), { id: video.videoId, reason: error.slice(0, 180) }].slice(-10);
				if (++failedInARow >= 3) { this.state.error = error; return; }
				// Mark isolated failures (e.g. video with no audio stream) so Whisper doesn't loop forever.
				await saveTranscript(video.videoId, { source: "whisper_failed", language: null, path: "", fileSize: null }, []);
			} else {
				const path = `${out}.vtt`;
				const lines = chunkLines(parseSubtitles(await readFile(path, "utf-8")));
				await saveTranscript(video.videoId, { source: "whisper", language: "en", path, fileSize: (await stat(path)).size }, lines);
				failedInARow = 0;
				const took = (Date.now() - began) / 1000;
				audioDone += video.durationSeconds ?? 0;
				workSeconds += took;
				console.log(`Whisper: ${video.videoId} done in ${Math.round(took)}s (${Math.round((video.durationSeconds ?? 0) / 60)} min of video)`);
			}
			audioLeft -= video.durationSeconds ?? 0;
			this.state.done++;
			if (audioDone && workSeconds) this.state.secondsLeft = Math.round(audioLeft / (audioDone / workSeconds));
		}
		console.log(`Whisper: finished, ${this.state.done} of ${this.state.total} done`);
	}
}

export const transcriber = new Transcriber();

let available: Promise<boolean> | null = null;

export async function whisperStatus() {
	// Checked once: whether whisper.cpp is installed at all.
	available ??= run(binary(), ["--help"], new AbortController().signal).then((error) => !error || !/ENOENT/.test(error));
	const prisma = getPrismaClient();
	const [waiting, failed] = await Promise.all([
		prisma.video.count({ where: candidates }),
		prisma.transcript.count({ where: { source: "whisper_failed", video: { missingOnDisk: false } } }),
	]);
	return {
		available: await available,
		modelReady: existsSync(modelPath()),
		modelMB: Math.round(MODEL.bytes / 1_000_000),
		waiting,
		failed,
		state: transcriber.state,
	};
}
