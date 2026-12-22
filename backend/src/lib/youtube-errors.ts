// Shared yt-dlp error classification for YouTube metadata, art, caption and comment fetches.
// Order matters: YouTube's rate limit also prints "Video unavailable", so LIMITED runs first.

export const LIMITED =
	/http error 429|too many requests|not a bot|rate.?limit/i;

export const AGE =
	/confirm your age|age.?restricted|inappropriate for some users/i;

export const GONE =
	/video unavailable|private video|this video is private|has been removed|members-only|join this channel to get access|account .* terminated|uploader has closed|not available in your country|no longer available|this channel does not exist|this channel is not available|channel (?:was|has been) closed|copyright claim|http error 404|404: not found|incomplete youtube id|not a valid url|premieres in|live event will begin/i;

export type YtDlpErrorKind = "limited" | "age" | "gone" | "other";

export function classifyYtDlpError(error: string | null | undefined): YtDlpErrorKind {
	if (!error) return "other";
	if (LIMITED.test(error)) return "limited";
	if (AGE.test(error)) return "age";
	if (GONE.test(error)) return "gone";
	return "other";
}

/** Pulls the last meaningful error line from yt-dlp output for display. */
export function compactYtDlpError(error: string | null | undefined, fallback = "yt-dlp failed"): string {
	if (!error) return fallback;
	const lines = error.split("\n").map((l) => l.trim()).filter(Boolean);
	const pick = [...lines].reverse().find((l) => /^ERROR:/i.test(l)) ?? lines.at(-1) ?? fallback;
	return pick.replace(/^ERROR:\s*(?:\[[^\]]+\]\s*[^:]+:\s*)?/i, "").slice(0, 180) || fallback;
}

export const RATE_LIMIT_MESSAGE =
	"YouTube is limiting requests. Try again later, or add YouTube cookies below.";
