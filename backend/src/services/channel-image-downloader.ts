import { thumbnailsDir } from "../lib/paths.js";
// ============================================
// CHANNEL IMAGE DOWNLOADER SERVICE
// ============================================
// Downloads channel avatars and banners via yt-dlp.

import { runYtDlp } from "./yt-dlp-runner.js";
import {
	access,
	copyFile,
	mkdir,
	readdir,
	rm,
	rename,
	unlink,
} from "fs/promises";
import { extname, join, resolve } from "path";
import { tmpdir } from "os";
import { mkdtemp } from "fs/promises";
import { existsSync } from "fs";
import { getPrismaClient } from "../lib/database.js";
import { channelImageState } from "../lib/channel-image-state.js";
import pLimit from "p-limit";
import { classifyYtDlpError, compactYtDlpError, RATE_LIMIT_MESSAGE, type YtDlpErrorKind } from "../lib/youtube-errors.js";
import { cookieFile } from "./download-storage.js";


// Default threshold skips channels you only have a stray liked video from.
// Passing minVideos = 1 includes every channel.
export const MIN_VIDEO_COUNT = 5;

interface ChannelImageRecord {
	uploaderId: string;
	name: string;
	videoCount: number;
	avatarPath: string | null;
	bannerPath: string | null;
}

export interface ChannelImageStatusSummary {
	eligibleChannels: number;
	completeChannels: number;
	missingEither: number;
	missingAvatar: number;
	missingBanner: number;
	gone: number;
	failed: number;
}

export class ChannelImageDownloader {
	private prisma = getPrismaClient();

	async downloadMissingImages(minVideos = MIN_VIDEO_COUNT, signal?: AbortSignal): Promise<void> {
		const channels = await this.prisma.channel.findMany({
			where: {
				videoCount: { gte: minVideos },
				goneFromYoutube: false,
				artStatus: null,
				OR: [{ avatarPath: null }, { bannerPath: null }],
			},
			orderBy: [{ videoCount: "desc" }, { name: "asc" }],
			select: {
				uploaderId: true,
				name: true,
				videoCount: true,
				avatarPath: true,
				bannerPath: true,
			},
		});

		channelImageState.start(channels.length);

		const batchStop = new AbortController();
		const onAbort = () => batchStop.abort();
		signal?.addEventListener("abort", onAbort, { once: true });
		if (signal?.aborted) batchStop.abort();

		try {
			const channelRoot = join(thumbnailsDir(), "channels");
			await mkdir(channelRoot, { recursive: true });

			let processed = 0;
			let skipped = 0;
			let avatarsDownloaded = 0;
			let bannersDownloaded = 0;
			let failed = 0;
			let limitedInARow = 0;
			let otherInARow = 0;

			// Two channels at a time: each is a separate yt-dlp run that mostly waits on
			// the network. Kept low to stay gentle with YouTube.
			const limit = pLimit(2);
			await Promise.all(channels.map((channel) => limit(async () => {
				if (batchStop.signal.aborted) return;
				channelImageState.updateProgress({
					currentChannel: channel.name || channel.uploaderId,
				});

				try {
					const avatarExists = await this.pathExists(channel.avatarPath);
					const bannerExists = await this.pathExists(channel.bannerPath);

					if (avatarExists && bannerExists) {
						await this.prisma.channel.update({
							where: { uploaderId: channel.uploaderId },
							data: { artStatus: "checked" },
						});
						processed++;
						skipped++;
						channelImageState.updateProgress({ processed, skipped });
						return;
					}

					const result = await this.downloadForChannel(channel, channelRoot, batchStop.signal);
					if (batchStop.signal.aborted) return;

					if (result.avatarPath) avatarsDownloaded++;
					if (result.bannerPath) bannersDownloaded++;

					if (result.error) {
						const kind = result.errorKind ?? classifyYtDlpError(result.error);
						const cleanReason = compactYtDlpError(result.error);
						if (kind === "gone") {
							await this.prisma.channel.update({
								where: { uploaderId: channel.uploaderId },
								data: { goneFromYoutube: true, artStatus: null },
							});
							limitedInARow = 0;
							otherInARow = 0;
						} else if (kind === "limited") {
							otherInARow = 0;
							if (++limitedInARow >= 3) {
								channelImageState.setError(RATE_LIMIT_MESSAGE);
								batchStop.abort();
							}
						} else {
							limitedInARow = 0;
							// Mark isolated channel failures so they don't loop forever; stop if 3 fail in a row.
							if (otherInARow < 2) {
								await this.prisma.channel.update({
									where: { uploaderId: channel.uploaderId },
									data: { artStatus: "failed" },
								});
							}
							channelImageState.addError(`${channel.name || channel.uploaderId}: ${cleanReason}`);
							if (++otherInARow >= 3) {
								channelImageState.setError(cleanReason);
								batchStop.abort();
							}
						}
						failed++;
					} else {
						limitedInARow = 0;
						otherInARow = 0;
					}

					processed++;
					channelImageState.updateProgress({
						processed,
						avatarsDownloaded,
						bannersDownloaded,
						failed,
					});
				} catch (error) {
					if (batchStop.signal.aborted) return;
					processed++;
					failed++;
					const reason = compactYtDlpError(error instanceof Error ? error.message : String(error));
					channelImageState.addError(`${channel.name || channel.uploaderId}: ${reason}`);
					channelImageState.updateProgress({ processed, failed });
				}
			})));
		} finally {
			signal?.removeEventListener("abort", onAbort);
			channelImageState.complete();
		}
	}

	async getStatusSummary(minVideos = MIN_VIDEO_COUNT): Promise<ChannelImageStatusSummary> {
		const eligible = { videoCount: { gte: minVideos } };
		const count = (where: object) => this.prisma.channel.count({ where: { ...eligible, ...where } });
		const pending = { goneFromYoutube: false, artStatus: null };
		const [eligibleChannels, completeChannels, missingEither, missingAvatar, missingBanner, gone, failed] =
			await Promise.all([
				count({}),
				count({
					goneFromYoutube: false,
					OR: [
						{ artStatus: "checked" },
						{ avatarPath: { not: null }, bannerPath: { not: null } },
					],
				}),
				count({ ...pending, OR: [{ avatarPath: null }, { bannerPath: null }] }),
				count({ ...pending, avatarPath: null }),
				count({ ...pending, bannerPath: null }),
				count({ goneFromYoutube: true }),
				count({ goneFromYoutube: false, artStatus: "failed" }),
			]);

		return {
			eligibleChannels,
			completeChannels,
			missingEither,
			missingAvatar,
			missingBanner,
			gone,
			failed,
		};
	}

	private async downloadForChannel(
		channel: ChannelImageRecord,
		channelRoot: string,
		signal?: AbortSignal
	): Promise<{
		avatarPath?: string;
		bannerPath?: string;
		error?: string;
		errorKind?: YtDlpErrorKind;
	}> {
		const needsAvatar = !(await this.pathExists(channel.avatarPath));
		const needsBanner = !(await this.pathExists(channel.bannerPath));

		if (!needsAvatar && !needsBanner) {
			return {};
		}

		const tempDir = await mkdtemp(join(tmpdir(), "yui-channel-images-"));

		try {
			try {
				const result = await runYtDlp(
					[
						"--playlist-items",
						"0",
						"--skip-download",
						"--write-all-thumbnails",
						...(existsSync(cookieFile()) ? ["--cookies", cookieFile()] : []),
						"--",
						`https://www.youtube.com/channel/${channel.uploaderId}`,
					],
					{
						cwd: tempDir,
						signal,
						timeoutMs: 10 * 60_000,
					}
				);
				if (signal?.aborted) return {};
				if (result.exitCode !== 0 || result.error) throw new Error(result.error || "yt-dlp failed");
			} catch (error: any) {
				if (signal?.aborted) return {};
				const stderr = this.compactOutput(error?.stderr);
				const stdout = this.compactOutput(error?.stdout);
				const details = stderr || stdout || this.compactOutput(error?.message);
				const raw = details || `yt-dlp failed for ${channel.uploaderId}`;
				return {
					error: raw,
					errorKind: classifyYtDlpError(raw),
				};
			}

			const files = await readdir(tempDir);
			const avatarSource = files.find((file) =>
				/\.avatar_uncropped\.[^.]+$/i.test(file)
			);
			const bannerSource = files.find((file) =>
				/\.banner_uncropped\.[^.]+$/i.test(file)
			);

			const outputDir = join(channelRoot, channel.uploaderId);
			const updateData: {
				avatarPath?: string;
				bannerPath?: string;
				artStatus: string;
			} = { artStatus: "checked" };

			if (needsAvatar && avatarSource) {
				updateData.avatarPath = await this.storeAsset(
					join(tempDir, avatarSource),
					outputDir,
					"avatar"
				);
			}

			if (needsBanner && bannerSource) {
				updateData.bannerPath = await this.storeAsset(
					join(tempDir, bannerSource),
					outputDir,
					"banner"
				);
			}

			// Mark checked even if a channel has no banner (or no avatar) on YouTube,
			// so banner-less channels aren't retried on every run.
			await this.prisma.channel.update({
				where: { uploaderId: channel.uploaderId },
				data: updateData,
			});

			return {
				avatarPath: updateData.avatarPath,
				bannerPath: updateData.bannerPath,
			};
		} finally {
			await rm(tempDir, { recursive: true, force: true });
		}
	}

	private async storeAsset(
		sourcePath: string,
		outputDir: string,
		baseName: "avatar" | "banner"
	): Promise<string> {
		await mkdir(outputDir, { recursive: true });
		await this.removeExistingVariants(outputDir, baseName);

		const extension = extname(sourcePath).toLowerCase() || ".jpg";
		const targetPath = join(outputDir, `${baseName}${extension}`);
		await this.moveFile(sourcePath, targetPath);
		return targetPath;
	}

	private async removeExistingVariants(
		dirPath: string,
		baseName: "avatar" | "banner"
	): Promise<void> {
		const entries = await readdir(dirPath).catch(() => []);
		await Promise.all(
			entries
				.filter((entry) => entry.startsWith(`${baseName}.`))
				.map((entry) => unlink(join(dirPath, entry)).catch(() => undefined))
		);
	}

	private async moveFile(sourcePath: string, targetPath: string): Promise<void> {
		try {
			await rename(sourcePath, targetPath);
		} catch (error: any) {
			if (error?.code !== "EXDEV") {
				throw error;
			}

			await copyFile(sourcePath, targetPath);
			await unlink(sourcePath);
		}
	}

	private async pathExists(filePath?: string | null): Promise<boolean> {
		if (!filePath) return false;

		try {
			await access(filePath);
			return true;
		} catch {
			return false;
		}
	}

	private describeFiles(files: string[]): string {
		if (files.length <= 6) {
			return files.join(", ");
		}

		return `${files.slice(0, 6).join(", ")} +${files.length - 6} more`;
	}

	private compactOutput(output: unknown): string | null {
		if (typeof output !== "string") return null;

		const trimmed = output
			.split("\n")
			.map((line) => line.trim())
			.filter(Boolean)
			.slice(-3)
			.join(" | ");

		return trimmed || null;
	}
}
