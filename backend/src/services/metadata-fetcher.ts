// ============================================
// METADATA FETCHER SERVICE
// ============================================
// Fetches missing metadata from YouTube using yt-dlp

import { runYtDlp } from "./yt-dlp-runner.js";
import { mkdir, readFile } from "fs/promises";
import { join, dirname } from "path";
import { existsSync } from "fs";
import pLimit from "p-limit";
import type { InfoJson } from "../types/index.js";
import type { Prisma } from "@prisma/client";
import { getPrismaClient } from "../lib/database.js";
import { classifyYtDlpError, compactYtDlpError, RATE_LIMIT_MESSAGE, type YtDlpErrorKind } from "../lib/youtube-errors.js";
import { cookieFile } from "./download-storage.js";

// What the details fetch works on: on-disk videos not known gone, checked, age-locked, or failed.
export const detailsToFetch: Prisma.VideoWhereInput = {
	missingOnDisk: false,
	goneFromYoutube: false,
	detailsStatus: null,
	OR: [{ hasCompleteMetadata: false }, { thumbnailSource: { not: "original" } }],
};

const THUMB_EXTS = [".webp", ".jpg", ".jpeg", ".png"];

export interface MetadataFetchJob {
	videoId: string;
	videoPath: string; // For reference
	thumbnailPath?: string; // Current thumbnail path
	thumbnailSource?: string; // 'original' | 'extracted' | null
}

export interface MetadataFetchResult {
	videoId: string;
	infoJsonPath: string;
	thumbnailPath?: string;
	parsedMetadata: ParsedMetadataResult;
}

export interface ParsedMetadataResult {
	title?: string;
	uploader?: string;
	uploaderId?: string;
	uploadDate?: string;
	durationSeconds?: number;
	description?: string;
	tags?: string[];
	resolution?: string;
	videoCodec?: string;
	audioCodec?: string;
	hasCompleteMetadata: boolean;
}

export interface MetadataFetchProgress {
	total: number;
	completed: number;
	failed: number;
	current?: string; // Current video being processed
	metadataFetched: number;
	thumbnailsFetched: number;
	error?: string;
	recentErrors?: Array<{ id: string; reason: string }>;
}

interface FetchAttemptError {
	kind: YtDlpErrorKind;
	reason: string;
}

export class MetadataFetcher {
	private metadataDir: string;
	private concurrency: number;
	private limiter: ReturnType<typeof pLimit>;
	private saveLocation: "with_video" | "app_data";
	lastError?: string;
	recentErrors: Array<{ id: string; reason: string }> = [];

	constructor(
		metadataDir: string,
		concurrency: number = 2,
		saveLocation: "with_video" | "app_data"
	) {
		this.metadataDir = metadataDir;
		this.concurrency = concurrency;
		this.limiter = pLimit(concurrency);
		this.saveLocation = saveLocation;
	}

	/**
	 * Fetch metadata for a single video using yt-dlp
	 */
	async fetchForVideo(
		job: MetadataFetchJob,
		options: { signal?: AbortSignal; recordFailure?: boolean } = {}
	): Promise<MetadataFetchResult | null> {
		const outcome = await this.attemptVideo(job, options.signal, options.recordFailure ?? true);
		return outcome.result;
	}

	private async attemptVideo(
		job: MetadataFetchJob,
		signal?: AbortSignal,
		recordFailure = true
	): Promise<{ result: MetadataFetchResult | null; error?: FetchAttemptError }> {
		const { videoId, videoPath, thumbnailPath, thumbnailSource } = job;

		try {
			if (signal?.aborted) return { result: null };

			const outputDir = this.saveLocation === "with_video"
				? dirname(videoPath)
				: join(this.metadataDir, videoId);

			await mkdir(outputDir, { recursive: true });

			const infoJsonPath = join(outputDir, `${videoId}.info.json`);
			const findThumbnail = () =>
				THUMB_EXTS.map((ext) => join(outputDir, `${videoId}${ext}`)).find((p) => existsSync(p));

			const metadataExists = existsSync(infoJsonPath);
			const shouldFetchThumbnail =
				!thumbnailPath || thumbnailSource === "extracted";

			if (metadataExists && !shouldFetchThumbnail) {
				const metadata = await this.parseInfoJson(infoJsonPath);
				return {
					result: {
						videoId,
						infoJsonPath,
						thumbnailPath,
						parsedMetadata: metadata,
					},
				};
			}

			const command = this.buildYtDlpCommand(
				videoId,
				outputDir,
				shouldFetchThumbnail
			);

			const result = await runYtDlp(command, { signal, timeoutMs: 10 * 60_000 });
			if (signal?.aborted) return { result: null };
			if (result.exitCode !== 0 || result.error) throw new Error(result.error || "yt-dlp failed");

			if (!existsSync(infoJsonPath)) {
				throw new Error("info.json not created by yt-dlp");
			}

			const metadata = await this.parseInfoJson(infoJsonPath);

			let fetchedThumbnailPath = thumbnailPath;
			const downloadedThumb = shouldFetchThumbnail ? findThumbnail() : undefined;
			if (downloadedThumb) {
				fetchedThumbnailPath = downloadedThumb;
			}

			return {
				result: {
					videoId,
					infoJsonPath,
					thumbnailPath: fetchedThumbnailPath,
					parsedMetadata: metadata,
				},
			};
		} catch (error) {
			if (signal?.aborted) return { result: null };
			const message = error instanceof Error ? error.message : String(error);
			const kind = classifyYtDlpError(message);
			const reason = compactYtDlpError(message);
			console.warn(`Metadata for ${videoId}: ${kind}, ${reason}`);

			const prisma = getPrismaClient();
			if (kind === "gone") {
				await prisma.video.update({
					where: { videoId },
					data: { goneFromYoutube: true, detailsStatus: null },
				}).catch(() => {});
			} else if (kind === "age") {
				await prisma.video.update({
					where: { videoId },
					data: { detailsStatus: "age" },
				}).catch(() => {});
			} else if (kind === "other" && recordFailure) {
				await prisma.video.update({
					where: { videoId },
					data: { detailsStatus: "failed" },
				}).catch(() => {});
			}
			return { result: null, error: { kind, reason } };
		}
	}

	/**
	 * Fetch metadata for multiple videos in batch
	 */
	async fetchBatch(
		jobs: MetadataFetchJob[],
		onProgress?: (progress: MetadataFetchProgress) => void,
		signal?: AbortSignal
	): Promise<Map<string, MetadataFetchResult>> {
		const results = new Map<string, MetadataFetchResult>();
		this.lastError = undefined;
		this.recentErrors = [];
		let completed = 0;
		let failed = 0;
		let metadataFetched = 0;
		let thumbnailsFetched = 0;
		let limitedInARow = 0;
		let otherInARow = 0;
		const batchStop = new AbortController();
		const onAbort = () => batchStop.abort();
		signal?.addEventListener("abort", onAbort, { once: true });
		if (signal?.aborted) batchStop.abort();

		const emit = (current?: string) => {
			onProgress?.({
				total: jobs.length,
				completed,
				failed,
				current,
				metadataFetched,
				thumbnailsFetched,
				error: this.lastError,
				recentErrors: [...this.recentErrors],
			});
		};

		try {
			await Promise.all(
				jobs.map((job) =>
					this.limiter(async () => {
						if (batchStop.signal.aborted) return;
						emit(job.videoId);

						// Don't permanently mark a 3rd consecutive unknown failure — likely systemic.
						const shouldMarkOther = otherInARow < 2;
						const { result, error } = await this.attemptVideo(job, batchStop.signal, shouldMarkOther);
						if (batchStop.signal.aborted) return;

						if (result) {
							results.set(job.videoId, result);
							completed++;
							metadataFetched++;
							limitedInARow = 0;
							otherInARow = 0;
							if (result.thumbnailPath && result.thumbnailPath !== job.thumbnailPath) {
								thumbnailsFetched++;
							}
						} else if (error) {
							failed++;
							if (error.kind === "limited") {
								otherInARow = 0;
								if (++limitedInARow >= 3) {
									this.lastError = RATE_LIMIT_MESSAGE;
									batchStop.abort();
								}
							} else if (error.kind === "other") {
								limitedInARow = 0;
								this.recentErrors.push({ id: job.videoId, reason: error.reason });
								if (this.recentErrors.length > 10) this.recentErrors.shift();
								if (++otherInARow >= 3) {
									this.lastError = error.reason;
									batchStop.abort();
								}
							} else {
								limitedInARow = 0;
								otherInARow = 0;
							}
						}

						emit(job.videoId);
					})
				)
			);
		} finally {
			signal?.removeEventListener("abort", onAbort);
		}

		return results;
	}

	/**
	 * Build yt-dlp command for fetching metadata
	 */
	private buildYtDlpCommand(
		videoId: string,
		outputDir: string,
		fetchThumbnail: boolean
	): string[] {
		const videoUrl = `https://www.youtube.com/watch?v=${videoId}`;

		const parts = [
			"--no-playlist",
			"--write-info-json",
			"--skip-download",
		];

		if (fetchThumbnail) {
			parts.push("--write-thumbnail");
		}
		if (existsSync(cookieFile())) {
			parts.push("--cookies", cookieFile());
		}

		parts.push("-o", `${join(outputDir, videoId)}.%(ext)s`);
		parts.push("--", videoUrl);

		return parts;
	}

	/**
	 * Parse info.json file and extract relevant metadata
	 */
	private async parseInfoJson(
		infoJsonPath: string
	): Promise<ParsedMetadataResult> {
		try {
			const content = await readFile(infoJsonPath, "utf-8");
			const info: InfoJson = JSON.parse(content);

			return {
				title: info.title,
				uploader: info.uploader,
				uploaderId: info.channel_id,
				uploadDate: this.normalizeDate(info.upload_date),
				durationSeconds: info.duration,
				description: info.description,
				tags: info.tags,
				resolution:
					info.resolution ||
					(info.width && info.height
						? `${info.width}x${info.height}`
						: undefined),
				videoCodec: info.vcodec,
				audioCodec: info.acodec,
				hasCompleteMetadata: this.determineCompleteness(info),
			};
		} catch (error) {
			console.error(`Failed to parse info.json: ${error}`);
			return {
				hasCompleteMetadata: false,
			};
		}
	}

	/**
	 * Normalize date format to YYYY-MM-DD
	 */
	private normalizeDate(dateStr?: string): string | undefined {
		if (!dateStr) return undefined;

		// YYYYMMDD -> YYYY-MM-DD
		if (/^\d{8}$/.test(dateStr)) {
			return `${dateStr.slice(0, 4)}-${dateStr.slice(
				4,
				6
			)}-${dateStr.slice(6, 8)}`;
		}

		// Already in YYYY-MM-DD format
		if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
			return dateStr;
		}

		return undefined;
	}

	/**
	 * Determine if metadata is complete
	 */
	private determineCompleteness(info: InfoJson): boolean {
		return !!(
			info.title &&
			info.uploader &&
			info.upload_date &&
			info.duration &&
			(info.resolution || (info.width && info.height))
		);
	}
}
