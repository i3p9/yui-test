// Chapters from yt-dlp's info.json, read when the video is watched. Nothing is stored.
import { readFile } from "fs/promises";
import { besideVideo } from "./comments.js";

export interface Chapter { start: number; title: string }

/** yt-dlp's [{start_time, end_time, title}] as [{start, title}], in order. Anything malformed is dropped. */
export function parseChapters(raw: unknown): Chapter[] {
	if (!Array.isArray(raw)) return [];
	return raw
		.filter((c) => Number.isFinite(c?.start_time) && c.start_time >= 0)
		.map((c) => ({ start: c.start_time as number, title: typeof c.title === "string" ? c.title.trim() : "" }))
		.sort((a, b) => a.start - b.start);
}

/** The chapters in the info.json beside the video, or the one yui fetched. */
export async function readChapters(video: { videoPath: string | null; infoJsonPath?: string | null }): Promise<Chapter[]> {
	for (const path of [video.videoPath && besideVideo(video.videoPath), video.infoJsonPath]) {
		if (!path) continue;
		try {
			return parseChapters(JSON.parse(await readFile(path, "utf-8"))?.chapters);
		} catch {
			// Missing or unreadable: try the next.
		}
	}
	return [];
}
