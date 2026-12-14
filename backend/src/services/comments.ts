// Comments saved by yt-dlp --write-comments, read when the video is watched. Nothing is stored:
// the file is the record, as it was when yt-dlp saved it. Either the info.json beside the video,
// or data/comments/<id>.json (just the comments, fetched later: --print-to-file "%(comments)j").
import { readdir, readFile } from "fs/promises";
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
const besideVideo = (videoPath: string) => videoPath.slice(0, -extname(videoPath).length || undefined) + ".info.json";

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

/** Videos with no comments anywhere yet, newest first. Reads each info.json, so it takes a while. */
export async function missingComments(): Promise<string[]> {
	const fetched = new Set((await readdir(commentsDir()).catch(() => [] as string[])).map((f) => f.replace(/\.json$/, "")));
	const videos = await getPrismaClient().video.findMany({
		where: { missingOnDisk: false }, select: { videoId: true, videoPath: true }, orderBy: { uploadDate: "desc" },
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
