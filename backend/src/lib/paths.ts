// Everything yui owns lives in one folder. Docker sets DATA_DIR=/data;
// `make dev` falls back to dev-data/ at the repo root. Media folders are separate
// and listed in config.json.
import { dirname, join, resolve } from "path";
import { fileURLToPath } from "url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

export const dataDir = () => resolve(process.env.DATA_DIR || join(repoRoot, "dev-data"));
export const configFile = () => join(dataDir(), "config.json");
export const databaseFile = () => join(dataDir(), "yui.db");
export const thumbnailsDir = () => join(dataDir(), "thumbnails");
export const metadataFolder = () => join(dataDir(), "metadata");
export const downloadsDir = () => join(dataDir(), "downloads");
export const transcriptsDir = () => join(dataDir(), "transcripts");
export const whisperDir = () => join(dataDir(), "whisper");
export const commentsDir = () => join(dataDir(), "comments");
export const previewsDir = () => join(dataDir(), "previews");
export const scanScheduleFile = () => join(dataDir(), "scan-schedule.json");

/**
 * Prisma takes the database location from DATABASE_URL when it connects, so derive it
 * from the data folder. Call with a folder to switch (tests do this per test).
 */
export function useDataDir(dir?: string): void {
	if (dir) process.env.DATA_DIR = dir;
	process.env.DATABASE_URL = `file:${databaseFile()}`;
}

// Where these folders lived before the single data folder; the database still
// holds paths under them until rewriteLegacyPaths() runs.
export const legacyDirs = () => [
	["/app/.thumbnails", thumbnailsDir()],
	["/app/.metadata", metadataFolder()],
	[join(repoRoot, "backend/.thumbnails"), thumbnailsDir()],
	[join(repoRoot, "backend/.metadata"), metadataFolder()],
] as const;
