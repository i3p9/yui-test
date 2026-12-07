// Keeps transcript search in step with the subtitle files the scanner found.

import { readFile } from "fs/promises";
import { getPrismaClient } from "../lib/database.js";
import { chunkLines, parseSubtitles } from "../lib/subtitles.js";

type Sub = { videoId: string; language: string | null; kind: string | null; path: string; filesizeBytes: number | null };

/** English first (most libraries are), then whatever exists. */
function pick(subs: Sub[]): Sub {
	return subs.find((s) => !s.language || /^en\b|^en-/i.test(s.language)) ?? subs[0];
}

export async function indexTranscripts(): Promise<number> {
	const prisma = getPrismaClient();
	const subs = await prisma.subtitle.findMany({
		where: { kind: { in: ["vtt", "srt"] } },
		select: { videoId: true, language: true, kind: true, path: true, filesizeBytes: true },
		orderBy: { path: "asc" },
	});
	const byVideo = new Map<string, Sub[]>();
	for (const s of subs) byVideo.set(s.videoId, [...(byVideo.get(s.videoId) ?? []), s]);

	const existing = new Map(
		(await prisma.transcript.findMany({ select: { videoId: true, source: true, path: true, fileSize: true } }))
			.map((t) => [t.videoId, t]),
	);

	// Subtitle files that are gone take their transcript with them.
	const stale = [...existing.values()].filter((t) => t.source === "subtitle" && !byVideo.has(t.videoId)).map((t) => t.videoId);
	if (stale.length) await prisma.transcript.deleteMany({ where: { videoId: { in: stale } } });

	let indexed = 0, unreadable = 0;
	for (const [videoId, list] of byVideo) {
		const sub = pick(list);
		const known = existing.get(videoId);
		if (known && known.path === sub.path && known.fileSize === sub.filesizeBytes) continue;
		let lines;
		try {
			lines = chunkLines(parseSubtitles(await readFile(sub.path, "utf-8")));
		} catch {
			unreadable++; // e.g. a library that is offline; tried again next time
			continue;
		}
		const transcript = { source: "subtitle", language: sub.language, path: sub.path, fileSize: sub.filesizeBytes, indexedAt: new Date().toISOString() };
		await prisma.$transaction([
			prisma.transcriptLine.deleteMany({ where: { videoId } }),
			prisma.transcript.upsert({ where: { videoId }, create: { videoId, ...transcript }, update: transcript }),
			prisma.transcriptLine.createMany({ data: lines.map((l) => ({ videoId, startMs: l.startMs, text: l.text })) }),
		]);
		indexed++;
	}
	if (unreadable) console.warn(`Skipped ${unreadable} subtitle files that could not be read`);
	return indexed;
}
