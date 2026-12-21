// SponsorBlock segments, looked up by a hash prefix so YouTube IDs aren't sent. SPONSORBLOCK=false turns it off.
import { createHash } from "crypto";

export interface Segment { start: number; end: number; category: string }

const API = "https://sponsor.ajay.app/api/skipSegments";
const CATEGORIES = ["sponsor"];
const TTL = 6 * 60 * 60 * 1000;
const cache = new Map<string, { at: number; segments: Segment[] }>();

/** Segments to skip in a video. Any failure is an empty list, so the watch page never waits on it for long. */
export async function getSegments(videoId: string): Promise<Segment[]> {
	if (process.env.SPONSORBLOCK === "false") return [];
	const hit = cache.get(videoId);
	if (hit && Date.now() - hit.at < TTL) return hit.segments;

	const prefix = createHash("sha256").update(videoId).digest("hex").slice(0, 4);
	try {
		const res = await fetch(`${API}/${prefix}?categories=${encodeURIComponent(JSON.stringify(CATEGORIES))}`, {
			signal: AbortSignal.timeout(3000),
		});
		if (!res.ok && res.status !== 404) return [];
		const list = res.ok ? await res.json() : [];
		const entry = Array.isArray(list) ? list.find((v) => v?.videoID === videoId) : undefined;
		const segments: Segment[] = (Array.isArray(entry?.segments) ? entry.segments : [])
			.filter((s: any) => s?.actionType === "skip" && CATEGORIES.includes(s.category)
				&& Number.isFinite(s.segment?.[0]) && s.segment[1] > s.segment[0])
			.map((s: any) => ({ start: s.segment[0], end: s.segment[1], category: s.category }))
			.sort((a: Segment, b: Segment) => a.start - b.start);
		if (cache.size > 1000) cache.clear();
		cache.set(videoId, { at: Date.now(), segments });
		return segments;
	} catch {
		return [];
	}
}
