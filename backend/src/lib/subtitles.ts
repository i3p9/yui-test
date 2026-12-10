// Turns a .vtt or .srt file into searchable text with start times.

export interface TextChunk { startMs: number; text: string }

const TIMING = /^((?:\d+:)?\d{1,2}:\d{2}[.,]\d{3})\s+-->/;
const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": " " };

function toMs(stamp: string): number {
	const parts = stamp.replace(",", ".").split(":").map(Number);
	const [h, m, s] = parts.length === 3 ? parts : [0, ...parts];
	return Math.round(((h * 60 + m) * 60 + s) * 1000);
}

function clean(line: string): string {
	return line
		.replace(/<[^>]*>/g, "") // <c>, <i>, inline <00:00:01.000> stamps
		.replace(/&[a-z#0-9]+;/gi, (e) => ENTITIES[e.toLowerCase()] ?? " ")
		.replace(/\[[^\]]*\]/g, " ") // [Music], [Applause]
		.replace(/^\s*(?:>>|-)\s*/, "") // speaker-change marks
		.replace(/\s+/g, " ")
		.trim();
}

/**
 * Caption lines in order. YouTube's auto captions repeat each line as it scrolls
 * up, so a line equal to one of the last two kept is dropped.
 */
export function parseSubtitles(content: string): TextChunk[] {
	const lines: TextChunk[] = [];
	const recent: string[] = [];
	for (const block of content.replace(/\r/g, "").split(/\n{2,}/)) {
		const rows = block.split("\n");
		const at = rows.findIndex((r) => TIMING.test(r));
		if (at === -1) continue; // header, NOTE, STYLE
		const startMs = toMs(rows[at].match(TIMING)![1]);
		for (const raw of rows.slice(at + 1)) {
			const text = clean(raw);
			if (!text || /^\([^)]*\)$/.test(text) || recent.includes(text)) continue; // or only a sound, like "(chimes)"
			lines.push({ startMs, text });
			recent.push(text);
			if (recent.length > 2) recent.shift();
		}
	}
	return lines;
}

/** Joins caption lines into passages of about a sentence or two, so phrases that cross lines still match. */
export function chunkLines(lines: TextChunk[], maxChars = 200, maxMs = 20_000): TextChunk[] {
	const chunks: TextChunk[] = [];
	let current: TextChunk | null = null;
	for (const line of lines) {
		if (current && current.text.length + line.text.length < maxChars && line.startMs - current.startMs < maxMs) {
			current.text += " " + line.text;
		} else {
			current = { ...line };
			chunks.push(current);
		}
	}
	return chunks;
}
