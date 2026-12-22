import type {
	HealthResponse,
	Config,
	ScanSchedule,
	ScanScheduleStatus,
	Library,
	ScanProgress,
	ScanLog,
	VideoStats,
	// Video,
	VideoDetails,
	PaginatedVideos,
	MetadataStats,
	MetadataFetchStatus,
	DangerStats,
	ResetResult,
	Channel,
	ChannelImageStatus,
} from "../types";
import { getToken, clearToken } from "./auth";

const API_BASE = "/api";

// Fired when any API call gets a 401 — App.tsx listens to redirect to login
export const AUTH_EXPIRED_EVENT = "yui:auth-expired";

// Helper for fetch with error handling
export async function fetchAPI<T>(
	endpoint: string,
	options?: RequestInit
): Promise<T> {
	const token = getToken();
	// Some reverse proxies add body headers to an empty POST, which Fastify rejects with 415
	const method = (options?.method ?? "GET").toUpperCase();
	const body = options?.body ?? (method === "GET" || method === "HEAD" ? undefined : "{}");
	const hasBody = body !== undefined && body !== null;
	const isFormData =
		typeof FormData !== "undefined" && body instanceof FormData;
	const headers: HeadersInit = {
		...(hasBody && !isFormData
			? { "Content-Type": "application/json" }
			: {}),
		...(token ? { Authorization: `Bearer ${token}` } : {}),
		...options?.headers,
	};

	const response = await fetch(`${API_BASE}${endpoint}`, {
		headers,
		...options,
		body,
	}).catch(() => {
		throw new Error("Can't reach the yui server. Check that it's running.");
	});

	if (response.status === 401) {
		// Token expired or invalid — clear it and signal the app to show login
		clearToken();
		window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
		throw new Error("Unauthorized");
	}

	if (!response.ok) {
		const error = await response
			.json()
			.catch(() => ({ error: response.status >= 500
				? "The server ran into a problem. Try again, or check its logs."
				: `Request failed (${response.status})` }));
		const labels: Record<string, string> = { libraryPath: 'Destination library', uploadedAfter: 'Upload date',
			intervalHours: 'Interval', useCookies: 'Account cookies', scheduleEnabled: 'Schedule' };
		const fields = Object.entries(error.fields?.fieldErrors ?? {}).flatMap(([field, messages]) =>
			Array.isArray(messages) ? messages.map(message => `${labels[field] ?? field}: ${message}`) : []);
		throw new Error([error.error || `HTTP ${response.status}`, ...fields].join('; '));
	}

	return response.json();
}

// Auth
export const getAuthStatus = () =>
	fetchAPI<{ authEnabled: boolean }>("/auth/status");

export const login = (password: string) =>
	fetchAPI<{ token: string }>("/auth/login", {
		method: "POST",
		body: JSON.stringify({ password }),
	});

export const logout = () =>
	fetchAPI<{ ok: boolean }>("/auth/logout", { method: "POST" });

// Health
export const getHealth = () => fetchAPI<HealthResponse>("/health");

// Config
export const getConfig = () => fetchAPI<Config>("/config");
export const checkPath = (path: string) =>
	fetchAPI<{ ok: true; folders: number } | { ok: false; error: string }>(`/config/check-path?path=${encodeURIComponent(path)}`);
export const getLibraries = () =>
	fetchAPI<Library[]>("/config/libraries");
export const updateConfig = (config: Config) =>
	fetchAPI<{ message: string }>("/config", {
		method: "POST",
		// Scheduling has its own editor; avoid sending a stale copy with library edits.
		body: JSON.stringify({ ...config, scanSchedule: undefined }),
	});

export const getScanSchedule = () => fetchAPI<ScanScheduleStatus>("/scan/schedule");
export const updateScanSchedule = (schedule: ScanSchedule) =>
	fetchAPI<ScanScheduleStatus>("/config/scan-schedule", {
		method: "PUT",
		body: JSON.stringify(schedule),
	});

// Scan
export const startScan = (options: {
	mode: "full" | "incremental";
	libraryPath?: string;
}) =>
	fetchAPI<{ message: string; mode: string; libraryPath: string }>(
		"/scan",
		{
			method: "POST",
			body: JSON.stringify(options),
		}
	);

export const getScanStatus = () =>
	fetchAPI<ScanProgress>("/scan/status");
export const getScanHistory = () =>
	fetchAPI<ScanLog[]>("/scan/history");
export const getLatestScan = () => fetchAPI<ScanLog>("/scan/latest");

// Videos
export const getVideos = (params?: {
	page?: number;
	limit?: number;
	mediaType?: string;
	uploader?: string;
	missingOnDisk?: boolean;
	sort?: string;
	order?: "asc" | "desc";
}) => {
	const searchParams = new URLSearchParams();
	if (params) {
		Object.entries(params).forEach(([key, value]) => {
			if (value !== undefined) {
				searchParams.append(key, String(value));
			}
		});
	}
	const query = searchParams.toString();
	return fetchAPI<PaginatedVideos>(
		`/videos${query ? `?${query}` : ""}`
	);
};

export const getVideo = (id: string) =>
	fetchAPI<VideoDetails>(`/videos/${id}`);
export const getVideoStats = () =>
	fetchAPI<VideoStats>("/videos/stats/summary");

// Library
export const getLatestVideos = (params?: {
	page?: number;
	limit?: number;
	gone?: boolean;
}) => {
	const searchParams = new URLSearchParams();
	if (params) {
		Object.entries(params).forEach(([key, value]) => {
			if (value !== undefined) {
				searchParams.append(key, String(value));
			}
		});
	}
	const query = searchParams.toString();
	return fetchAPI<PaginatedVideos>(
		`/library/latest${query ? `?${query}` : ""}`
	);
};

export const getChannels = () =>
	fetchAPI<{ channels: Channel[] }>("/library/channels");

export const getChannelThumbnailUrl = (uploaderId: string) =>
	withToken(`/api/library/channels/${uploaderId}/thumbnail`);

export const getChannelAvatarUrl = (uploaderId: string) =>
	withToken(`/api/library/channels/${uploaderId}/avatar`);

export const getChannelBannerUrl = (uploaderId: string) =>
	withToken(`/api/library/channels/${uploaderId}/banner`);

export const getChannelVideos = (
	uploaderId: string,
	params?: { page?: number; limit?: number; sort?: string; hideWatched?: 1 }
) => {
	const searchParams = new URLSearchParams();
	if (params) {
		Object.entries(params).forEach(([key, value]) => {
			if (value !== undefined) {
				searchParams.append(key, String(value));
			}
		});
	}
	const query = searchParams.toString();
	return fetchAPI<{
		channel: Channel;
		videos: PaginatedVideos["videos"];
		pagination: PaginatedVideos["pagination"];
	}>(
		`/library/channels/${uploaderId}/videos${
			query ? `?${query}` : ""
		}`
	);
};

export const getLikedVideos = (params?: {
	page?: number;
	limit?: number;
	sort?: 'asc' | 'desc';
}) => {
	const searchParams = new URLSearchParams();
	if (params) {
		Object.entries(params).forEach(([key, value]) => {
			if (value !== undefined) {
				searchParams.append(key, String(value));
			}
		});
	}
	const query = searchParams.toString();
	return fetchAPI<PaginatedVideos>(
		`/library/liked${query ? `?${query}` : ""}`
	);
};

export const getRelatedVideos = (videoId: string, limit = 20) =>
	fetchAPI<{ videos: any[] }>(
		`/library/video/${videoId}/related?limit=${limit}`
	);

export const getVideoNavigation = (videoId: string) =>
	fetchAPI<{ prev: any | null; next: any | null }>(
		`/library/video/${videoId}/navigation`
	);

// Streaming
// Browsers can't send Authorization headers on <video src="..."> or <img src="...">,
// so we pass the token as a query param for all stream/thumbnail URLs.
function withToken(url: string): string {
	const token = getToken();
	return token ? `${url}?token=${encodeURIComponent(token)}` : url;
}

export const getStreamUrl = (videoId: string) =>
	withToken(`/api/stream/${videoId}`);

// Thumbnails - new API using videoId and size
export const getThumbnailUrl = (
	videoId: string,
	size: "small" | "large" = "small"
) => withToken(`/api/stream/thumbnail/${videoId}/${size}`);

// Legacy thumbnail URL (for backwards compatibility)
export const getLegacyThumbnailUrl = (filename: string | null) =>
	filename ? withToken(`/api/stream/thumbnail/${filename}`) : null;

// Progress
export const updateWatchProgress = (
	videoId: string,
	positionSeconds: number,
	durationSeconds?: number
) =>
	fetchAPI<{ success: boolean; progress: any }>(
		`/progress/${videoId}`,
		{
			method: "POST",
			body: JSON.stringify({ positionSeconds, durationSeconds }),
		}
	);

export const getWatchProgress = (videoId: string) =>
	fetchAPI<{ progress: any | null }>(`/progress/${videoId}`);

export const markWatched = (videoId: string) =>
	fetchAPI<{ success: boolean }>(`/progress/${videoId}/watched`, { method: "POST" });

export const clearWatchProgress = (videoId: string) =>
	fetchAPI<{ success: boolean }>(`/progress/${videoId}`, { method: "DELETE" });

/** Percent watched, for those of the given videos that have been started. */
export const getHistory = (params: { page: number; limit: number; q?: string }) =>
	fetchAPI<PaginatedVideos>(`/progress/history?${new URLSearchParams({ page: String(params.page), limit: String(params.limit), q: params.q ?? "" })}`);

export const getProgressFor = (videoIds: string[]) =>
	fetchAPI<{ progress: Record<string, number> }>(`/progress/batch?ids=${videoIds.join(",")}`);

/** Recently watched, unfinished videos with percent watched. */
export const getContinueWatching = (limit = 12) =>
	fetchAPI<{ items: { video: any; percent: number }[] }>(`/progress?limit=${limit}`);

// Metadata
export const getMetadataStats = () =>
	fetchAPI<MetadataStats>("/metadata/stats");

export const startMetadataFetch = (
	videoIds?: string[],
	saveLocation?: "with_video" | "app_data"
) =>
	fetchAPI<{ message: string; count: number }>("/metadata/fetch", {
		method: "POST",
		body: JSON.stringify({ videoIds, saveLocation }),
	});

export const getMetadataFetchStatus = () =>
	fetchAPI<MetadataFetchStatus>("/metadata/status");

export const stopMetadataFetch = () =>
	fetchAPI<{ stopping: boolean }>("/metadata/stop", { method: "POST" });

export const retryMetadataSkipped = () =>
	fetchAPI<{ cleared: number }>("/metadata/retry", { method: "POST" });

// Channel Images
/** `all` includes every channel, not only those with 5+ videos. */
export const getChannelImageStatus = (all = false) =>
	fetchAPI<ChannelImageStatus>(`/config/channel-images/status${all ? "?all=true" : ""}`);

export const startChannelImageDownload = (all = false) =>
	fetchAPI<{ message: string }>("/config/channel-images/download", {
		method: "POST",
		body: JSON.stringify({ all }),
	});

export const stopChannelImageDownload = () =>
	fetchAPI<{ stopping: boolean }>("/config/channel-images/stop", { method: "POST" });

export const retryChannelImagesFailed = () =>
	fetchAPI<{ cleared: number }>("/config/channel-images/retry", { method: "POST" });

// Liked membership/order is independent of file location and may precede media.
export interface LikedOrderStatus {
	totalLiked: number;
	withOrder: number;
	isImported: boolean;
}

export interface LikedOrderImportResult {
	total: number;
	updated: number;
	notFound: number;
}

export const getLikedOrderStatus = () =>
	fetchAPI<LikedOrderStatus>("/config/liked-order/status");

/** Send the raw text content of the order txt file to the backend for import */
export const importLikedOrder = (content: string) =>
	fetchAPI<LikedOrderImportResult>("/config/liked-order/import", {
		method: "POST",
		body: JSON.stringify({ content }),
	});

// Danger Zone
export const getDangerStats = () =>
	fetchAPI<DangerStats>("/danger/stats");

export const resetDatabase = (options: {
	removeThumbnails?: boolean;
	removeMetadata?: boolean;
}) =>
	fetchAPI<ResetResult>("/danger/reset", {
		method: "POST",
		body: JSON.stringify(options),
	});

// Search
export const searchAutocomplete = (
	query: string,
	limits?: { channelLimit?: number; videoLimit?: number }
) => {
	const searchParams = new URLSearchParams({ q: query });
	if (limits?.channelLimit) {
		searchParams.append('channelLimit', String(limits.channelLimit));
	}
	if (limits?.videoLimit) {
		searchParams.append('videoLimit', String(limits.videoLimit));
	}
	return fetchAPI<{
		query: string;
		channels: any[];
		videos: any[];
	}>(`/search/autocomplete?${searchParams.toString()}`);
};

export interface TranscriptHit {
	video: { videoId: string; title: string; uploader: string | null; uploaderId: string | null; uploadDate: string | null; durationSeconds: number | null; thumbnailPath: string | null; hasThumbnails: boolean | null };
	source: string | null;
	/** snippet marks the matched words with \u0001 … \u0002 */
	matches: { startMs: number; snippet: string }[];
}

export const searchTranscripts = (query: string, page = 1) =>
	fetchAPI<{ items: TranscriptHit[]; total: number; pagination: { page: number; pages: number } }>(
		`/search/transcripts?${new URLSearchParams({ q: query, page: String(page) })}`,
	);

export const getSubtitleUrl = (id: number) => withToken(`/api/stream/subtitles/${id}`);
export const getTranscriptCaptionsUrl = (videoId: string) => withToken(`/api/stream/transcript/${videoId}`);
export const getPreviewsUrl = (videoId: string) => withToken(`/api/previews/${videoId}/thumbs.vtt`);

export interface TranscriptStatus {
	videos: number;
	withText: number;
	/** YouTube had no captions */
	none: number;
	gone: number;
	ageRestricted: number;
	failed: number;
	untried: number;
	fetch: { running: boolean; total: number; done: number; found: number; current?: string; note?: string; error?: string; recentErrors?: Array<{ id: string; reason: string }> };
	whisper: {
		available: boolean;
		modelReady: boolean;
		modelMB: number;
		/** videos with no text at all */
		waiting: number;
		failed: number;
		state: { running: boolean; phase?: "model" | "transcribing"; modelPercent?: number; total: number; done: number; current?: string; secondsLeft?: number; error?: string; recentErrors?: Array<{ id: string; reason: string }> };
	};
}
export const getTranscriptStatus = () => fetchAPI<TranscriptStatus>("/transcripts/status");
export const startCaptionFetch = () => fetchAPI<{ started: boolean }>("/transcripts/fetch", { method: "POST" });
export const retryTranscriptSkipped = (scope: "all" | "fetch" | "whisper" = "all") =>
	fetchAPI<{ cleared: number }>("/transcripts/retry", { method: "POST", body: JSON.stringify({ scope }) });
export const getMissingCaptionList = () => fetchAPI<{ count: number; content: string }>("/transcripts/missing");
export const getMissingCommentList = () => fetchAPI<{ count: number; content: string }>("/videos/comments/missing");
export interface CommentFetchStatus { running: boolean; total: number; done: number; found: number; note?: string; error?: string; recentErrors?: Array<{ id: string; reason: string }> }
export interface CommentStatus { videos: number; saved: number; none: number; gone: number; ageRestricted: number; failed: number; missing: number; checking: boolean; error?: string }
export const getCommentStatus = () => fetchAPI<CommentStatus>("/videos/comments/status");
export const getCommentFetchStatus = () => fetchAPI<CommentFetchStatus>("/videos/comments/fetch");
export const startCommentFetch = () => fetchAPI<{ started: boolean }>("/videos/comments/fetch", { method: "POST" });
export const stopCommentFetch = () => fetchAPI<{ stopping: boolean }>("/videos/comments/stop", { method: "POST" });
export const retryCommentsSkipped = () => fetchAPI<{ cleared: number }>("/videos/comments/retry", { method: "POST" });
export const startTranscribing = () => fetchAPI<{ started: boolean }>("/transcripts/transcribe", { method: "POST" });
/** Stops the caption fetch or Whisper, whichever is running. */
export const stopTranscriptWork = () => fetchAPI<{ stopping: boolean }>("/transcripts/stop", { method: "POST" });

export const searchFull = (
	query: string,
	options?: {
		type?: 'all' | 'videos' | 'channels';
		page?: number;
		limit?: number;
	}
) => {
	const searchParams = new URLSearchParams({ q: query });
	if (options?.type) {
		searchParams.append('type', options.type);
	}
	if (options?.page) {
		searchParams.append('page', String(options.page));
	}
	if (options?.limit) {
		searchParams.append('limit', String(options.limit));
	}
	return fetchAPI<{
		query: string;
		results: {
			channels: {
				items: any[];
				total: number;
			};
			videos: {
				items: any[];
				total: number;
				pagination: {
					page: number;
					limit: number;
					pages: number;
				};
			};
		};
		totalResults: number;
	}>(`/search?${searchParams.toString()}`);
};

// YouTube cookies, for age-restricted videos, likes and private playlists
export type CookieStatus = { present: boolean; modifiedAt: string | null; expiresAt: string | null };
export const getCookies = () => fetchAPI<CookieStatus>("/cookies");
export const uploadCookies = (content: string) =>
	fetchAPI<CookieStatus>("/cookies", { method: "PUT", body: JSON.stringify({ content }) });
export const deleteCookies = () => fetchAPI<CookieStatus>("/cookies", { method: "DELETE" });
export const checkCookies = () => fetchAPI<{ ok: boolean; message: string }>("/cookies/check", { method: "POST" });

// Comments saved by yt-dlp in the video's info.json
export type Comment = {
	id: string; author: string; text: string; likes: number; timestamp: number | null;
	pinned: boolean; hearted: boolean; byUploader: boolean; verified: boolean; replies: Comment[];
};
export const getComments = (videoId: string) => fetchAPI<{ comments: Comment[] }>(`/videos/${videoId}/comments`);

// SponsorBlock segments to skip (empty when SPONSORBLOCK=false or unreachable)
export type Segment = { start: number; end: number; category: string };
export const getSegments = (videoId: string) => fetchAPI<{ segments: Segment[] }>(`/videos/${videoId}/segments`);
