import type { FastifyPluginAsync } from "fastify";
import { captionFetcher, transcriptStatus } from "../services/caption-fetcher.js";

const transcriptRoutes: FastifyPluginAsync = async (app) => {
	app.get("/status", () => transcriptStatus());
	app.post("/fetch", async (_request, reply) => {
		if (!captionFetcher.start()) return reply.code(409).send({ error: "Already fetching captions" });
		return { started: true };
	});
	app.post("/stop", async () => { captionFetcher.stop(); return { stopping: true }; });
};

export default transcriptRoutes;
