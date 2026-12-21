// Seek-bar previews: one sprite sheet of small frames per video plus a WebVTT file that
// tells the player which tile shows which time, in data/previews/<id>/. Made in the
// background, one video at a time at the lowest CPU priority. PREVIEWS=false turns it off.
import { execFile } from "child_process";
import { existsSync } from "fs";
import { mkdir, rename, rm, writeFile } from "fs/promises";
import { join } from "path";
import { promisify } from "util";
import { getPrismaClient } from "../lib/database.js";
import { previewsDir } from "../lib/paths.js";

const execFileAsync = promisify(execFile);
const TILE = { width: 160, height: 90 };
const COLUMNS = 10;
const MAX_TILES = 100;
const MIN_INTERVAL = 2; // seconds
const TIMEOUT_MS = 30 * 60_000; // a long VP9/AV1 video decodes every frame on a slow CPU

export const previewsEnabled = () => process.env.PREVIEWS !== "false";

const folder = (videoId: string) => join(previewsDir(), videoId);
export const previewFiles = (videoId: string) => ({
	sprite: join(folder(videoId), "sprite.jpg"),
	vtt: join(folder(videoId), "thumbs.vtt"),
	failed: join(folder(videoId), "failed"),
});
/** The VTT is written last, so its presence means the previews are complete. */
export const hasPreviews = (videoId: string) => previewsEnabled() && existsSync(previewFiles(videoId).vtt);

/** At most MAX_TILES frames, at least MIN_INTERVAL seconds apart, COLUMNS to a row. */
export function previewLayout(durationSeconds: number) {
	const interval = Math.max(MIN_INTERVAL, Math.ceil(durationSeconds / MAX_TILES));
	const count = Math.max(1, Math.ceil(durationSeconds / interval));
	return { interval, count, columns: Math.min(COLUMNS, count), rows: Math.ceil(count / COLUMNS), ...TILE };
}

const clock = (seconds: number) => {
	const ms = Math.round(seconds * 1000);
	const pad = (n: number, size = 2) => String(n).padStart(size, "0");
	return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}.${pad(ms % 1000, 3)}`;
};

export function previewVtt(durationSeconds: number): string {
	const { interval, count, width, height } = previewLayout(durationSeconds);
	const cues = Array.from({ length: count }, (_, i) => {
		const x = (i % COLUMNS) * width;
		const y = Math.floor(i / COLUMNS) * height;
		const end = Math.min((i + 1) * interval, durationSeconds);
		return `${clock(i * interval)} --> ${clock(end)}\nsprite.jpg#xywh=${x},${y},${width},${height}`;
	});
	return `WEBVTT\n\n${cues.join("\n\n")}\n`;
}

const niceAvailable = ["/usr/bin/nice", "/bin/nice"].some((p) => existsSync(p));

export async function generatePreviews(videoId: string, videoPath: string, durationSeconds: number, signal?: AbortSignal): Promise<void> {
	const { interval, columns, rows, width, height } = previewLayout(durationSeconds);
	const files = previewFiles(videoId);
	await mkdir(folder(videoId), { recursive: true });
	const temp = join(folder(videoId), ".sprite.jpg");
	const args = [
		"-v", "error", "-y",
		"-skip_frame", "nokey", "-threads", "1", // decode keyframes only: far less work, close enough for previews
		"-i", videoPath, "-an", "-sn", "-dn",
		// The last keyframe can come well before the end; repeat it so the closing tiles aren't blank.
		"-vf", `fps=1/${interval},scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black,tpad=stop_mode=clone:stop=${COLUMNS},tile=${columns}x${rows}`,
		"-frames:v", "1", "-q:v", "5", "-f", "image2", temp,
	];
	const [command, commandArgs] = niceAvailable ? ["nice", ["-n", "19", "ffmpeg", ...args]] : ["ffmpeg", args];
	try {
		await execFileAsync(command, commandArgs, { timeout: TIMEOUT_MS, signal });
		await rename(temp, files.sprite);
		await writeFile(files.vtt, previewVtt(durationSeconds));
	} catch (error) {
		await rm(temp, { force: true });
		throw error;
	}
}

interface Job { videoId: string; videoPath: string; durationSeconds: number }

/** Works through videos without previews, newest first; a video being watched jumps the queue. */
class PreviewQueue {
	private queue: Job[] = [];
	private running = false;
	private stopper = new AbortController();

	/** Queue every video on disk that has neither previews nor a failure marker. */
	async fill(): Promise<void> {
		if (!previewsEnabled()) return;
		const videos = await getPrismaClient().video.findMany({
			where: { missingOnDisk: false, durationSeconds: { gt: 0 } },
			select: { videoId: true, videoPath: true, durationSeconds: true },
			orderBy: { firstSeenAt: "desc" },
		});
		const queued = new Set(this.queue.map((job) => job.videoId));
		for (const v of videos) {
			if (queued.has(v.videoId) || this.done(v.videoId)) continue;
			this.queue.push({ videoId: v.videoId, videoPath: v.videoPath, durationSeconds: v.durationSeconds! });
		}
		this.run();
	}

	/** Make this video next in line. */
	bump(job: { videoId: string; videoPath: string; durationSeconds: number | null }): void {
		if (!previewsEnabled() || !job.durationSeconds || this.done(job.videoId)) return;
		this.queue = this.queue.filter((j) => j.videoId !== job.videoId);
		this.queue.unshift({ ...job, durationSeconds: job.durationSeconds });
		this.run();
	}

	stop(): void { this.queue = []; this.stopper.abort(); }

	private done(videoId: string): boolean {
		const files = previewFiles(videoId);
		return existsSync(files.vtt) || existsSync(files.failed);
	}

	private run(): void {
		if (this.running) return;
		this.running = true;
		void (async () => {
			let job: Job | undefined;
			while ((job = this.queue.shift()) && !this.stopper.signal.aborted) {
				if (this.done(job.videoId) || !existsSync(job.videoPath)) continue;
				try {
					await generatePreviews(job.videoId, job.videoPath, job.durationSeconds, this.stopper.signal);
				} catch (error) {
					if (this.stopper.signal.aborted) break;
					// Remembered on disk so a broken file isn't tried again on every start.
					await writeFile(previewFiles(job.videoId).failed, "").catch(() => {});
					console.warn(`Previews for ${job.videoId}: failed, ${error instanceof Error ? error.message.split("\n")[0] : error}`);
				}
			}
		})().finally(() => { this.running = false; });
	}
}

export const previewQueue = new PreviewQueue();
