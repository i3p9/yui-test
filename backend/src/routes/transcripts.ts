import type { FastifyPluginAsync } from "fastify";
import { captionFetcher, missingVideos, transcriptStatus } from "../services/caption-fetcher.js";

const transcriptRoutes: FastifyPluginAsync = async (app) => {
	app.get("/status", () => transcriptStatus());
	app.post("/fetch", async (_request, reply) => {
		if (!captionFetcher.start()) return reply.code(409).send({ error: "Already fetching captions" });
		return { started: true };
	});
	// For fetching captions elsewhere: yt-dlp -a <this file>
	app.get("/missing", async () => {
		const videos = await missingVideos();
		return { count: videos.length, content: videos.map((v) => `https://www.youtube.com/watch?v=${v.videoId}\n`).join("") };
	});
	app.post("/stop", async () => { captionFetcher.stop(); return { stopping: true }; });
};

export default transcriptRoutes;
