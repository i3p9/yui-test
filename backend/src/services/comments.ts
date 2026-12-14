// Comments saved by yt-dlp --write-comments, read from the video's info.json when it's watched.
// Nothing is stored: the file is the record, as it was when yt-dlp saved it.
import { readFile } from "fs/promises";
import { extname } from "path";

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

/** From the info.json beside the video (yt-dlp names it after the video), else one yui fetched. */
export async function readComments(videoPath: string | null, fetchedInfoJson: string | null = null): Promise<Comment[]> {
	const beside = videoPath ? videoPath.slice(0, -extname(videoPath).length || undefined) + ".info.json" : null;
	for (const path of [beside, fetchedInfoJson]) {
		if (!path) continue;
		try {
			return threadComments(JSON.parse(await readFile(path, "utf-8")).comments);
		} catch {
			// Missing or unreadable: try the next, or the video just has no comments to show.
		}
	}
	return [];
}
