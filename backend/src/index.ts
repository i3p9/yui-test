// ============================================
// FASTIFY SERVER - Main Entry Point
// ============================================

import Fastify from "fastify";
import cors from "@fastify/cors";
import fastifyStatic from "@fastify/static";
import path from "path";
import { fileURLToPath } from "url";
import { existsSync } from "fs";

// Import routes
import downloadRoutes from "./routes/downloads.js";
import cookieRoutes from "./routes/cookies.js";
import { downloadService, downloadsEnabled } from "./services/download-service.js";
import scanRoutes from "./routes/scan.js";
import configRoutes from "./routes/config.js";
import videoRoutes from "./routes/videos.js";
import libraryRoutes from "./routes/library.js";
import streamRoutes from "./routes/stream.js";
import progressRoutes from "./routes/progress.js";
import metadataRoutes from "./routes/metadata.js";
import dangerRoutes from "./routes/danger.js";
import searchRoutes from "./routes/search.js";
import transcriptRoutes from "./routes/transcripts.js";
import previewRoutes from "./routes/previews.js";
import { previewQueue } from "./services/previews.js";
import { captionFetcher } from "./services/caption-fetcher.js";
import { commentFetcher } from "./services/comment-fetcher.js";
import { transcriber } from "./services/transcriber.js";
import authRoutes from "./routes/auth.js";
import { authMiddleware } from "./lib/auth.js";
import { scanScheduler } from "./services/scan-scheduler.js";
import { MigrationService } from "./services/migration-service.js";
import { enableWalMode, rewriteLegacyPaths } from "./lib/database.js";
import { dataDir } from "./lib/paths.js";
import { DatabaseService } from "./services/database-service.js";
import { indexTranscripts } from "./services/transcript-indexer.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const fastify = Fastify({
	logger: {
		level: "info",
		transport: {
			target: "pino-pretty",
			options: {
				translateTime: "HH:MM:ss",
				ignore: "pid,hostname", // Don't show process ID and hostname
			},
		},
	},
});

// REGISTER PLUGINS

await fastify.register(cors, {
	origin: "http://localhost:3000",
	credentials: true,
});

// Global auth guard — runs before every request
// Public routes (health, /api/auth/*) are exempted inside the middleware itself
fastify.addHook("onRequest", authMiddleware);

// Auth routes (always public — login/logout/status)
await fastify.register(authRoutes, { prefix: "/api/auth" });

// Register API routes
await fastify.register(scanRoutes, { prefix: "/api/scan" });
await fastify.register(configRoutes, { prefix: "/api/config" });
await fastify.register(videoRoutes, { prefix: "/api/videos" });
await fastify.register(libraryRoutes, { prefix: "/api/library" });
await fastify.register(streamRoutes, { prefix: "/api/stream" });
await fastify.register(progressRoutes, { prefix: "/api/progress" });
await fastify.register(metadataRoutes, { prefix: "/api/metadata" });
await fastify.register(dangerRoutes, { prefix: "/api/danger" });
await fastify.register(searchRoutes, { prefix: "/api/search" });
await fastify.register(transcriptRoutes, { prefix: "/api/transcripts" });
await fastify.register(cookieRoutes, { prefix: "/api/cookies" });
await fastify.register(previewRoutes, { prefix: "/api/previews" });

// The downloader is optional and isolated: disabled or failing, everything else keeps working.
if (downloadsEnabled()) {
	await fastify.register(downloadRoutes, { prefix: "/api/downloads" });
} else {
	await fastify.register(async (app) => {
		app.all("/*", async (_request, reply) =>
			reply.code(503).send({ error: "Downloader is disabled (DOWNLOADS_ENABLED=false)" }));
	}, { prefix: "/api/downloads" });
}

// Health check
fastify.get("/api/health", async (request, reply) => {
	return {
		status: "ok",
		message: "YUI Backend is running!",
		timestamp: new Date().toISOString(),
		downloadsEnabled: downloadsEnabled(),
	};
});

// Serve frontend static files in production (only if dist exists)
// Try multiple possible paths to handle both dev and Docker environments
const possiblePaths = [
	path.resolve(__dirname, "../../frontend/dist"), // Dev: backend/dist -> frontend/dist
	path.resolve(__dirname, "../frontend/dist"), // Alternative: backend/dist -> frontend/dist (one level up)
	path.resolve(process.cwd(), "frontend/dist"), // From project root
	"/app/frontend/dist", // Docker absolute path
];

let frontendDist: string | null = null;
let frontendAvailable = false;

// Find the first existing path
for (const possiblePath of possiblePaths) {
	if (existsSync(possiblePath)) {
		frontendDist = possiblePath;
		break;
	}
}

if (frontendDist) {
	await fastify.register(fastifyStatic, {
		root: frontendDist,
		prefix: "/",
		// Serve index.html for all non-API routes (SPA fallback)
	});
	frontendAvailable = true;
	fastify.log.info(
		`Frontend static files enabled from: ${frontendDist}`
	);
} else {
	fastify.log.warn(
		`Frontend dist directory not found. Tried: ${possiblePaths.join(
			", "
		)}. Frontend will not be served. Build the frontend first.`
	);
}

// SPA fallback - serve index.html for all non-API routes
fastify.setNotFoundHandler((request, reply) => {
	if (request.url.startsWith("/api/")) {
		reply.code(404).send({ error: "Not found" });
	} else if (frontendAvailable) {
		// Only try to serve index.html if frontend is available
		reply.sendFile("index.html");
	} else {
		// Frontend not built - return helpful message
		reply.code(404).send({
			error: "Frontend not available",
			message:
				"Frontend has not been built. Please build the frontend first.",
		});
	}
});

fastify.addHook("onClose", async () => {
	await scanScheduler.stop();
	captionFetcher.stop();
	commentFetcher.stop();
	previewQueue.stop();
	transcriber.stop();
	try { await downloadService.stop(); } catch (error) { fastify.log.error(error, "Downloader did not stop cleanly"); }
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
	process.once(signal, () => { void fastify.close().then(() => process.exit(0)); });
}

const start = async () => {
	try {
		// Run migrations before starting the server
		const migrationService = new MigrationService();
		await migrationService.runMigrations();
		console.log(`SQLite journal mode: ${await enableWalMode()}`);
		const moved = await rewriteLegacyPaths();
		if (moved) console.log(`Pointed ${moved} stored file paths at ${dataDir()}`);
		const interrupted = await new DatabaseService().closeInterruptedScanLogs();
		if (interrupted) console.log(`Marked ${interrupted} interrupted scan(s) as failed`);

		if (downloadsEnabled()) {
			try {
				await downloadService.start();
			} catch (error) {
				downloadService.unavailableReason = error instanceof Error ? error.message : String(error);
				fastify.log.error(error, "Downloader failed to start; the rest of the app continues without it");
			}
		}
		await scanScheduler.start();
		// Libraries scanned before transcript search existed get indexed once, in the background.
		void indexTranscripts()
			.then((n) => n && console.log(`Indexed ${n} transcripts`))
			.catch((error) => fastify.log.error(error, "Transcript indexing failed"));
		void previewQueue.fill().catch((error) => fastify.log.error(error, "Preview queue failed"));

		const port = Number(process.env.PORT) || 3001;
		await fastify.listen({
			port,
			host: "0.0.0.0",
		});

		console.log("🚀 Backend server is running!");
		console.log("📍 API Endpoints:");
		console.log(`   Health:   http://localhost:${port}/api/health`);
		console.log(`   Scan:     http://localhost:${port}/api/scan`);
		console.log(`   Config:   http://localhost:${port}/api/config`);
		console.log(`   Videos:   http://localhost:${port}/api/videos`);
		console.log(`   Library:  http://localhost:${port}/api/library`);
		console.log(`   Stream:   http://localhost:${port}/api/stream`);
		console.log(`   Progress: http://localhost:${port}/api/progress`);
		console.log(`   Metadata: http://localhost:${port}/api/metadata`);
		console.log(`   Search:   http://localhost:${port}/api/search`);
	} catch (err) {
		fastify.log.error(err);
		process.exit(1);
	}
};

start();
