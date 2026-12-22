// Comments saved by yt-dlp --write-comments, read when the video is watched. Nothing is stored:
// the file is the record, as it was when yt-dlp saved it. Either the info.json beside the video,
// or data/comments/<id>.json (just the comments, fetched later: --print-to-file "%(comments)j").
import { readdir, readFile, rm, stat } from "fs/promises";
import { extname, join } from "path";
import { getPrismaClient } from "../lib/database.js";
import { commentsDir } from "../lib/paths.js";

export interface Comment {
	id: string;
	author: string;
	text: string;
	likes: number;
	timestamp: number | null;
	pinned: boolean;
	hearted: boolean;
	byUploader: boolean;
	verified: boolean;
	replies: Comment[];
}

interface Raw {
	id?: string; parent?: string; author?: string; text?: string; like_count?: number; timestamp?: number;
	is_pinned?: boolean; is_favorited?: boolean; author_is_uploader?: boolean; author_is_verified?: boolean;
}

/** Top-level comments in yt-dlp's order (top first), each with its replies, oldest first. */
export function threadComments(raw: unknown): Comment[] {
	if (!Array.isArray(raw)) return [];
	// Text is trimmed, including the zero-width space YouTube puts before @mentions in replies.
	const toComment = (c: Raw): Comment => ({
		id: String(c.id), author: c.author ?? "", text: (c.text ?? "").replace(/^[\s\u200b]+|[\s\u200b]+$/g, ""), likes: c.like_count ?? 0,
		timestamp: c.timestamp ?? null, pinned: !!c.is_pinned, hearted: !!c.is_favorited,
		byUploader: !!c.author_is_uploader, verified: !!c.author_is_verified, replies: [],
	});
	const threads = new Map<string, Comment>();
	for (const c of raw as Raw[]) if (c?.id && c.parent === "root") threads.set(c.id, toComment(c));
	// A reply to a reply points at that reply; the thread is the part of the id before the dot.
	for (const c of raw as Raw[]) {
		if (!c?.id || c.parent === "root") continue;
		threads.get(c.id.split(".")[0])?.replies.push(toComment(c));
	}
	return [...threads.values()];
}

/** yt-dlp names the info.json after the video. */
export const besideVideo = (videoPath: string) => videoPath.slice(0, -extname(videoPath).length || undefined) + ".info.json";

/** The first of: the info.json beside the video, data/comments/<id>.json, an info.json yui fetched. */
export async function readComments(video: { videoId: string; videoPath: string | null; infoJsonPath?: string | null }): Promise<Comment[]> {
	const sources = [video.videoPath && besideVideo(video.videoPath), join(commentsDir(), `${video.videoId}.json`), video.infoJsonPath];
	for (const path of sources) {
		if (!path) continue;
		try {
			const data = JSON.parse(await readFile(path, "utf-8"));
			const comments = threadComments(Array.isArray(data) ? data : data?.comments);
			if (comments.length) return comments;
		} catch {
			// Missing or unreadable: try the next, or the video just has no comments to show.
		}
	}
	return [];
}

/** Videos with no comments anywhere yet (and still on YouTube), newest first. Reads each info.json, so it takes a while. */
export async function missingComments(): Promise<string[]> {
	const fetched = new Set((await readdir(commentsDir()).catch(() => [] as string[])).map((f) => f.replace(/\.json$/, "")));
	const videos = await getPrismaClient().video.findMany({
		where: { missingOnDisk: false, goneFromYoutube: false }, select: { videoId: true, videoPath: true }, orderBy: { uploadDate: "desc" },
	});
	const missing: string[] = [];
	const queue = videos.filter((v) => !fetched.has(v.videoId));
	const worker = async () => {
		for (let v = queue.shift(); v; v = queue.shift()) {
			// A non-empty "comments" list; no need to parse the whole file to know.
			const text = await readFile(besideVideo(v.videoPath), "utf-8").catch(() => "");
			if (!/"comments":\s*\[\s*\{/.test(text)) missing.push(v.videoId);
		}
	};
	await Promise.all(Array.from({ length: 8 }, worker));
	const order = new Map(videos.map((v, i) => [v.videoId, i]));
	return missing.sort((a, b) => order.get(a)! - order.get(b)!);
}

export interface CommentStatus {
	videos: number;
	saved: number;
	none: number;
	gone: number;
	ageRestricted: number;
	failed: number;
	missing: number;
	checking: boolean;
	error?: string;
}
interface Counts { videos: number; none: number; gone: number; ageRestricted: number; failed: number; missing: number }

type MarkerKind = "none" | "age" | "failed" | null;

async function readCommentMarker(path: string): Promise<MarkerKind> {
	const size = (await stat(path).catch(() => null))?.size;
	if (size == null || size >= 512) return null;
	const raw = (await readFile(path, "utf-8").catch(() => "")).trim();
	if (raw === "null" || raw === "[]") return "none";
	if (raw.startsWith("{")) {
		try {
			const parsed = JSON.parse(raw) as { skipped?: string };
			if (parsed.skipped === "age") return "age";
			if (parsed.skipped === "failed") return "failed";
		} catch { /* treat as non-marker */ }
	}
	return null;
}

// Counted once in memory: missingComments() reads every info.json. Cleared when a scan or a fetch ends.
let cached: Counts | null = null;
let running: Promise<void> | null = null;
let stale = false; // forgotten while a check was running: its result is thrown away
let failed: string | null = null; // kept until the next forget so a broken check isn't retried every poll

async function count(): Promise<Counts> {
	const videos = await getPrismaClient().video.findMany({
		where: { missingOnDisk: false },
		select: { videoId: true, goneFromYoutube: true },
	});
	const onDisk = new Map(videos.map((v) => [v.videoId, v.goneFromYoutube]));
	let none = 0;
	let ageRestricted = 0;
	let failedCount = 0;
	const gone = videos.filter((v) => v.goneFromYoutube).length;
	for (const f of await readdir(commentsDir()).catch(() => [] as string[])) {
		if (!f.endsWith(".json")) continue;
		const id = f.slice(0, -5);
		if (!onDisk.has(id) || onDisk.get(id)) continue; // gone videos are counted under `gone`
		const kind = await readCommentMarker(join(commentsDir(), f));
		if (kind === "none") none++;
		else if (kind === "age") ageRestricted++;
		else if (kind === "failed") failedCount++;
	}
	return { videos: onDisk.size, none, gone, ageRestricted, failed: failedCount, missing: (await missingComments()).length };
}

/** Starts the check if needed and answers at once; `checking` is true until it has finished. */
export async function commentStatus(): Promise<CommentStatus> {
	if (!cached && !running && !failed) {
		const run: Promise<void> = count().then(
			(c) => { if (!stale) cached = c; },
			(e) => { console.error("Comment check failed:", e); if (!stale) failed = e instanceof Error ? e.message : String(e); },
		).finally(() => { running = null; stale = false; });
		running = run;
	}
	const c = cached ?? { videos: 0, none: 0, gone: 0, ageRestricted: 0, failed: 0, missing: 0 };
	const videos = cached ? c.videos : (await getPrismaClient().video.count({ where: { missingOnDisk: false } }));
	const saved = Math.max(0, videos - c.none - c.gone - c.ageRestricted - c.failed - c.missing);
	return {
		videos,
		saved,
		none: c.none,
		gone: c.gone,
		ageRestricted: c.ageRestricted,
		failed: c.failed,
		missing: c.missing,
		checking: !cached && !failed,
		...(failed ? { error: failed } : {}),
	};
}

/** Removes skipped marker files (`age` / `failed`) so those videos can be tried again. */
export async function clearSkippedComments(kinds: Array<"age" | "failed">): Promise<number> {
	let cleared = 0;
	const files = await readdir(commentsDir()).catch(() => [] as string[]);
	for (const f of files) {
		if (!f.endsWith(".json")) continue;
		const path = join(commentsDir(), f);
		const kind = await readCommentMarker(path);
		if (kind && kinds.includes(kind as "age" | "failed")) {
			await rm(path, { force: true });
			cleared++;
		}
	}
	if (cleared > 0) forgetCommentStatus();
	return cleared;
}

/** Drops the numbers and any failure; a check still running is ignored when it ends, and the next call starts one fresh (never two at once). */
export function forgetCommentStatus(): void { cached = null; failed = null; stale = !!running; }
