// ============================================
// DATABASE SERVICE
// ============================================
// Handles all database operations for scanning

import { access } from "fs/promises";
import { getPrismaClient } from "../lib/database.js";
import type {
	ParsedMetadata,
	Library,
	ChannelImageCandidate,
} from "../types/index.js";
import { LikedVideoOrderService } from "./liked-video-order-service.js";
import { SearchService } from "./search-service.js";

/** What an incremental scan needs to know about an indexed video. */
export interface KnownVideo {
	videoPath: string;
	mediaMtime: string | null;
	infoJsonMtime: string | null;
	filesizeBytes: bigint | null;
	uploaderId: string | null;
	missingOnDisk: boolean;
	subtitleCount: number;
}

export class DatabaseService {
	private prisma = getPrismaClient();
	private searchService = new SearchService();

	/** One query for the whole index, so incremental scans don't look rows up one by one. */
	async getScanIndex(): Promise<Map<string, KnownVideo>> {
		const rows = await this.prisma.video.findMany({
			select: { videoId: true, videoPath: true, mediaMtime: true, infoJsonMtime: true, filesizeBytes: true, uploaderId: true, missingOnDisk: true, _count: { select: { subtitles: true } } },
		});
		return new Map(rows.map(({ videoId, _count, ...known }) => [videoId, { ...known, subtitleCount: _count.subtitles }]));
	}

	/** Replace a video's subtitle rows when the files beside it changed. */
	private async syncSubtitles(metadata: ParsedMetadata): Promise<void> {
		const stored = await this.prisma.subtitle.findMany({ where: { videoId: metadata.videoId }, select: { path: true } });
		const key = (paths: string[]) => paths.sort().join("\n");
		if (key(stored.map((s) => s.path)) === key(metadata.subtitles.map((s) => s.path))) return;
		await this.prisma.$transaction([
			this.prisma.subtitle.deleteMany({ where: { videoId: metadata.videoId } }),
			this.prisma.subtitle.createMany({
				data: metadata.subtitles.map((sub) => ({ videoId: metadata.videoId, language: sub.language, kind: sub.kind, path: sub.path, filesizeBytes: sub.filesizeBytes })),
			}),
		]);
	}

	/** Videos that were marked missing but turned up again unchanged. */
	async unmarkMissing(videoIds: string[]): Promise<void> {
		for (let i = 0; i < videoIds.length; i += 500) {
			await this.prisma.video.updateMany({
				where: { videoId: { in: videoIds.slice(i, i + 500) } },
				data: { missingOnDisk: false, lastScannedAt: new Date().toISOString() },
			});
		}
	}

	/**
	 * Recompute every channel's video count and latest upload in one read, then write
	 * only channels whose numbers changed (one write per channel per scan was most of
	 * an idle scan's disk work). Same values the old per-channel update produced.
	 * Returns the number of channels written.
	 */
	async syncChannelStats(): Promise<number> {
		const videos = await this.prisma.video.findMany({
			where: { missingOnDisk: false, uploaderId: { not: null } },
			select: { uploaderId: true, uploadDate: true, uploader: true },
		});
		// Latest = highest upload date; videos without a date sort lowest (like ORDER BY ... DESC in SQLite).
		const stats = new Map<string, { count: number; latest: (typeof videos)[number] }>();
		for (const video of videos) {
			const entry = stats.get(video.uploaderId!);
			if (!entry) stats.set(video.uploaderId!, { count: 1, latest: video });
			else {
				entry.count++;
				if ((video.uploadDate ?? "") > (entry.latest.uploadDate ?? "")) entry.latest = video;
			}
		}

		const existing = new Map(
			(await this.prisma.channel.findMany({ select: { uploaderId: true, videoCount: true, lastUploadDate: true } }))
				.map((c) => [c.uploaderId, c])
		);
		const now = new Date().toISOString();
		const writes = [];
		for (const [uploaderId, { count, latest }] of stats) {
			const lastUploadDate = latest.uploadDate ?? null;
			const current = existing.get(uploaderId);
			if (!current) {
				writes.push(this.prisma.channel.create({
					data: { uploaderId, name: latest.uploader || "Unknown", videoCount: count, lastUploadDate, lastScannedAt: now },
				}));
			} else if (current.videoCount !== count || current.lastUploadDate !== lastUploadDate) {
				writes.push(this.prisma.channel.update({
					where: { uploaderId },
					data: { videoCount: count, lastUploadDate, lastScannedAt: now },
				}));
			}
		}
		for (let i = 0; i < writes.length; i += 200) await this.prisma.$transaction(writes.slice(i, i + 200));
		return writes.length;
	}

	/**
	 * Upsert a video (insert or update)
	 * Handles duplicate detection (same video_id in multiple libraries)
	 * Returns 'added' | 'updated' | 'skipped'
	 */
	async upsertVideo(
		metadata: ParsedMetadata,
		library: Library,
		options?: { skipFtsSync?: boolean }
	): Promise<'added' | 'updated' | 'skipped'> {
		if (metadata.mediaType === "liked_videos") await new LikedVideoOrderService().record(metadata.videoId);
		const existing = await this.prisma.video.findUnique({
			where: { videoId: metadata.videoId },
		});

		if (existing) {
			// Video already exists - check if we should replace it
			const shouldReplace = await this.shouldReplaceVideo(
				existing,
				metadata
			);

			if (shouldReplace) {
				await this.updateVideo(metadata);
				if (!options?.skipFtsSync) await this.searchService.syncVideo(metadata.videoId);
				return 'updated';
			} else {
				// Subtitles can be added beside an unchanged video (by hand, or fetched later).
				await this.syncSubtitles(metadata);
				// Just update scan timestamp
				await this.prisma.video.update({
					where: { videoId: metadata.videoId },
					data: {
						lastScannedAt: new Date().toISOString(),
						missingOnDisk: false,
					},
				});
				return 'skipped';
			}
		} else {
			await this.insertVideo(metadata);
			if (!options?.skipFtsSync) {
				await this.searchService.syncVideo(metadata.videoId);
			}
			return 'added';
		}
	}

	/**
	 * Rebuild all FTS5 indexes from scratch. Much faster than per-video sync.
	 */
	async rebuildFtsIndexes(): Promise<void> {
		console.log('Rebuilding FTS5 indexes...');

		// Drop and recreate to recover from any prior corruption
		await this.prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS videos_fts`);
		await this.prisma.$executeRawUnsafe(`
			CREATE VIRTUAL TABLE videos_fts USING fts5(
				video_id, title, uploader, description,
				content='video', content_rowid='rowid'
			)
		`);
		await this.prisma.$executeRawUnsafe(`
          INSERT INTO videos_fts(rowid, video_id, title, uploader, description)
          SELECT rowid, video_id, COALESCE(title, ''), COALESCE(uploader, ''), COALESCE(description, '')
			FROM video WHERE missing_on_disk = false
		`);

		// Same for channels
		await this.prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS channels_fts`);
		await this.prisma.$executeRawUnsafe(`
			CREATE VIRTUAL TABLE channels_fts USING fts5(
				uploader_id, name,
				content='channel', content_rowid='rowid'
			)
		`);
		await this.prisma.$executeRawUnsafe(`
          INSERT INTO channels_fts(rowid, uploader_id, name)
          SELECT rowid, uploader_id, COALESCE(name, '') FROM channel
		`);
		console.log('FTS5 indexes rebuilt.');
	}

	/**
	 * Determine if we should replace an existing video
	 * Strategy: Keep the larger file (better quality usually)
	 */
	private async shouldReplaceVideo(
		existing: any,
		newMetadata: ParsedMetadata
	): Promise<boolean> {
		// A second copy of the same video (e.g. in both Channels and Liked). Comparing
		// mtimes across different files made the row flip between copies every scan,
		// so keep the indexed copy unless the new one is bigger or the old one is gone.
		if (existing.videoPath !== newMetadata.videoPath) {
			if (BigInt(newMetadata.filesizeBytes ?? 0) > BigInt(existing.filesizeBytes ?? 0)) return true;
			return !(await access(existing.videoPath).then(() => true, () => false));
		}

		// Same file: check if metadata changed (info.json or media file modified)
		const infoChanged =
			existing.infoJsonMtime &&
			newMetadata.infoJsonMtime &&
			existing.infoJsonMtime !== newMetadata.infoJsonMtime;

		const mediaChanged =
			existing.mediaMtime &&
			newMetadata.mediaMtime &&
			existing.mediaMtime !== newMetadata.mediaMtime;

		if (infoChanged || mediaChanged) return true;

		// Check if new file is bigger (both must be BigInt for comparison)
		const existingSize = BigInt(existing.filesizeBytes ?? 0);
		const newSize = BigInt(newMetadata.filesizeBytes ?? 0);

		return newSize > existingSize;
	}

	/**
	 * Insert a new video
	 */
	private async insertVideo(metadata: ParsedMetadata): Promise<void> {
		const now = new Date().toISOString();

		await this.prisma.video.create({
			data: {
				videoId: metadata.videoId,
				title: metadata.title,
				uploader: metadata.uploader,
				uploaderId: metadata.uploaderId,
				uploadDate: metadata.uploadDate,
				durationSeconds: metadata.durationSeconds,
				filesizeBytes: metadata.filesizeBytes
					? BigInt(metadata.filesizeBytes)
					: null,
				description: metadata.description,
				tags: metadata.tags ? JSON.stringify(metadata.tags) : null,
				mediaType: metadata.mediaType,
				libraryPath: metadata.libraryPath,
				videoPath: metadata.videoPath,
				thumbnailPath: metadata.thumbnailPath,
				resolution: metadata.resolution,
				videoCodec: metadata.videoCodec,
				audioCodec: metadata.audioCodec,
				hasCompleteMetadata: metadata.hasCompleteMetadata,
				metadataSource: metadata.metadataSource,
				infoJsonMtime: metadata.infoJsonMtime,
				mediaMtime: metadata.mediaMtime,
				missingOnDisk: false,
				firstSeenAt: now,
				lastScannedAt: now,
			},
		});

		// Insert subtitles
		if (metadata.subtitles.length > 0) {
			await this.prisma.subtitle.createMany({
				data: metadata.subtitles.map((sub) => ({
					videoId: metadata.videoId,
					language: sub.language,
					kind: sub.kind,
					path: sub.path,
					filesizeBytes: sub.filesizeBytes,
				})),
			});
		}


	}

	/**
	 * Update an existing video
	 */
	private async updateVideo(metadata: ParsedMetadata): Promise<void> {
		// Delete old subtitles
		await this.prisma.subtitle.deleteMany({
			where: { videoId: metadata.videoId },
		});

		// Update video
		await this.prisma.video.update({
			where: { videoId: metadata.videoId },
			data: {
				title: metadata.title,
				uploader: metadata.uploader,
				uploaderId: metadata.uploaderId,
				uploadDate: metadata.uploadDate,
				durationSeconds: metadata.durationSeconds,
				filesizeBytes: metadata.filesizeBytes
					? BigInt(metadata.filesizeBytes)
					: null,
				description: metadata.description,
				tags: metadata.tags ? JSON.stringify(metadata.tags) : null,
				mediaType: metadata.mediaType,
				libraryPath: metadata.libraryPath,
				videoPath: metadata.videoPath,
				thumbnailPath: metadata.thumbnailPath,
				resolution: metadata.resolution,
				videoCodec: metadata.videoCodec,
				audioCodec: metadata.audioCodec,
				hasCompleteMetadata: metadata.hasCompleteMetadata,
				metadataSource: metadata.metadataSource,
				infoJsonMtime: metadata.infoJsonMtime,
				mediaMtime: metadata.mediaMtime,
				missingOnDisk: false,
				lastScannedAt: new Date().toISOString(),
			},
		});

		// Insert new subtitles
		if (metadata.subtitles.length > 0) {
			await this.prisma.subtitle.createMany({
				data: metadata.subtitles.map((sub) => ({
					videoId: metadata.videoId,
					language: sub.language,
					kind: sub.kind,
					path: sub.path,
					filesizeBytes: sub.filesizeBytes,
				})),
			});
		}
	}

	/**
	 * Mark videos as missing that weren't seen in the scan.
	 * Chunks the notIn clause to avoid SQLite variable limits.
	 */
	async markMissingVideos(
		seenVideoIds: Set<string>,
		libraryPath?: string
	): Promise<number> {
		// Only write rows that actually disappeared; the old "mark all, then un-mark
		// what we saw" rewrote every row twice per scan. Seen rows are un-marked by the
		// scan itself (upsertVideo / unmarkMissing).
		const present = await this.prisma.video.findMany({
			where: { ...(libraryPath ? { libraryPath } : {}), missingOnDisk: false },
			select: { videoId: true },
		});
		const gone = present.map((v) => v.videoId).filter((id) => !seenVideoIds.has(id));
		for (let i = 0; i < gone.length; i += 500) {
			await this.prisma.video.updateMany({
				where: { videoId: { in: gone.slice(i, i + 500) } },
				data: { missingOnDisk: true },
			});
		}
		return gone.length;
	}

	/**
	 * Update channel thumbnail from detected channel images
	 */
	async updateChannelThumbnail(
		channelImage: ChannelImageCandidate,
		options?: { skipFtsSync?: boolean }
	): Promise<void> {
		// Skip the write when nothing changed (every scan sees the same images).
		const current = await this.prisma.channel.findUnique({
			where: { uploaderId: channelImage.channelId },
			select: { name: true, thumbnailPath: true },
		});
		if (current?.name === channelImage.channelName && current.thumbnailPath === channelImage.imagePath) return;

		await this.prisma.channel.upsert({
			where: { uploaderId: channelImage.channelId },
			create: {
				uploaderId: channelImage.channelId,
				name: channelImage.channelName,
				thumbnailPath: channelImage.imagePath,
				videoCount: 0,
				lastScannedAt: new Date().toISOString(),
			},
			update: {
				name: channelImage.channelName,
				thumbnailPath: channelImage.imagePath,
				lastScannedAt: new Date().toISOString(),
			},
		});

		// Sync with FTS5 after channel thumbnail update
		if (!options?.skipFtsSync) await this.searchService.syncChannel(channelImage.channelId);
	}

	/**
	 * Create a scan log entry
	 */
	async createScanLog(options: {
		libraryPath?: string;
		mode: "full" | "incremental";
	}): Promise<number> {
		const log = await this.prisma.scanLog.create({
			data: {
				startedAt: new Date().toISOString(),
				status: "running",
				libraryPath: options.libraryPath,
				mode: options.mode,
			},
		});

		return log.id;
	}

	/**
	 * Complete a scan log
	 */
	async completeScanLog(
		scanId: number,
		stats: {
			videosScanned: number;
			videosAdded: number;
			videosUpdated: number;
			videosRemoved: number;
			errors: string[];
		}
	): Promise<void> {
		await this.prisma.scanLog.update({
			where: { id: scanId },
			data: {
				endedAt: new Date().toISOString(),
				status: "completed",
				videosScanned: stats.videosScanned,
				videosAdded: stats.videosAdded,
				videosUpdated: stats.videosUpdated,
				videosRemoved: stats.videosRemoved,
				errors:
					stats.errors.length > 0
						? JSON.stringify(stats.errors)
						: null,
			},
		});
	}

	/**
	 * Scans run in-process, so any log still "running" at startup was cut off
	 * by a restart. Mark those failed so they don't show as running forever.
	 */
	async closeInterruptedScanLogs(): Promise<number> {
		const { count } = await this.prisma.scanLog.updateMany({
			where: { status: "running" },
			data: {
				endedAt: new Date().toISOString(),
				status: "failed",
				errors: JSON.stringify(["Interrupted: the server stopped during the scan"]),
			},
		});
		return count;
	}

	/**
	 * Fail a scan log
	 */
	async failScanLog(scanId: number, error: string): Promise<void> {
		await this.prisma.scanLog.update({
			where: { id: scanId },
			data: {
				endedAt: new Date().toISOString(),
				status: "failed",
				errors: JSON.stringify([error]),
			},
		});
	}
}
