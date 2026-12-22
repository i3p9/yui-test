import type { FastifyPluginAsync } from "fastify";
import { getPrismaClient } from "../lib/database.js";
import { captionFetcher, missingVideos, transcriptStatus } from "../services/caption-fetcher.js";
import { transcriber, whisperStatus } from "../services/transcriber.js";

const busy = () => captionFetcher.state.running || transcriber.state.running;

const transcriptRoutes: FastifyPluginAsync = async (app) => {
	app.get("/status", async () => ({ ...(await transcriptStatus()), whisper: await whisperStatus() }));
	app.post("/fetch", async (_request, reply) => {
		if (busy() || !captionFetcher.start()) return reply.code(409).send({ error: "Already working on transcripts" });
		return { started: true };
	});
	// For fetching captions elsewhere: yt-dlp -a <this file>
	app.get("/missing", async () => {
		const videos = await missingVideos();
		return { count: videos.length, content: videos.map((v) => `https://www.youtube.com/watch?v=${v.videoId}\n`).join("") };
	});
	app.post("/stop", async () => { captionFetcher.stop(); transcriber.stop(); return { stopping: true }; });
	app.post("/retry", async (request, reply) => {
		if (busy()) return reply.code(409).send({ error: "Already working on transcripts" });
		const scope = (request.body as { scope?: string } | undefined)?.scope ?? "all";
		const prisma = getPrismaClient();
		let cleared = 0;
		if (scope === "all" || scope === "fetch") {
			const res = await prisma.transcript.deleteMany({ where: { source: { in: ["age", "failed"] } } });
			cleared += res.count;
			captionFetcher.clearErrors();
		}
		if (scope === "all" || scope === "whisper") {
			const res = await prisma.transcript.updateMany({
				where: { source: "whisper_failed" },
				data: { source: "none" },
			});
			cleared += res.count;
			transcriber.clearErrors();
		}
		return { cleared };
	});
	app.post("/transcribe", async (_request, reply) => {
		if (!(await whisperStatus()).available) return reply.code(503).send({ error: "whisper.cpp is not installed" });
		if (busy() || !transcriber.start()) return reply.code(409).send({ error: "Already working on transcripts" });
		return { started: true };
	});
};

export default transcriptRoutes;
