// Reads and validates config.json from project root

import { readFile, writeFile, mkdir, rename } from "fs/promises";
import { dirname } from "path";
import { configFile } from "./paths.js";
import { z } from "zod";
import type { Config } from "../types/index.js";

// Zod schema for runtime validation
export const ScanScheduleSchema = z.object({
	enabled: z.boolean(),
	intervalHours: z.number().int().min(1).max(8760),
});

// config.json holds only what the Manage page edits. Paths come from lib/paths.ts.
const ConfigSchema = z.object({
	libraries: z.array(
		z.object({
			path: z.string(),
			mediaType: z.enum(["channel_archive", "liked_videos"]),
			name: z.string(),
			skip: z.boolean(),
		})
	),
	scanSchedule: ScanScheduleSchema.default({ enabled: false, intervalHours: 48 }),
});

/** Scan tuning. Nobody needed to change these, so they're constants rather than settings. */
export const SCAN_OPTIONS = {
	generateThumbnails: true,
	thumbnailConcurrency: 2,
	fetchMetadata: false,
	metadataConcurrency: 2,
} as const;

let cachedConfig: Config | null = null;
let pendingUpdate: Promise<unknown> = Promise.resolve();

function getDefaultConfig(): Config {
	return { libraries: [], scanSchedule: { enabled: false, intervalHours: 48 } };
}

export const getConfigPath = configFile;

async function ensureConfigExists(configPath: string): Promise<void> {
	try {
		await readFile(configPath, "utf-8");
	} catch (error: any) {
		if (error.code !== "ENOENT") throw error;
		await mkdir(dirname(configPath), { recursive: true });
		await writeFile(configPath, JSON.stringify(getDefaultConfig(), null, 2), "utf-8");
		console.log("Created config at", configPath);
	}
}

export async function loadConfig(): Promise<Config> {
	if (cachedConfig) return cachedConfig;

	const configPath = getConfigPath();

	// Ensure config file exists (create if missing)
	await ensureConfigExists(configPath);

	try {
		const configFile = await readFile(configPath, "utf-8");
		const configData = JSON.parse(configFile);

		// Unknown keys (old path settings, scanOptions) are dropped; missing ones get defaults.
		const validated = ConfigSchema.parse(configData);

		cachedConfig = validated as Config;
		return cachedConfig;
	} catch (error) {
		if (error instanceof Error) {
			throw new Error(`Failed to load config: ${error.message}`);
		}
		throw error;
	}
}

export function clearConfigCache(): void {
	cachedConfig = null;
}

// Serialize independent settings editors and replace the file atomically.
export function updateConfig(update: (current: Config) => Config): Promise<Config> {
	const operation = pendingUpdate.then(async () => {
		const config = update(await loadConfig());
		const configPath = getConfigPath();
		await writeFile(`${configPath}.tmp`, JSON.stringify(config, null, 2), "utf-8");
		await rename(`${configPath}.tmp`, configPath);
		clearConfigCache();
		return config;
	});
	pendingUpdate = operation.catch(() => {});
	return operation;
}
