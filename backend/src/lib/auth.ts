// ============================================
// AUTH
// ============================================
// Simple password-gate auth for the YUI app.
//
// Design
// ------
// On login the server issues "<nonce>.<hmac>", where hmac = HMAC-SHA256 of the
// nonce keyed by the password. Tokens are stateless, so they survive server
// restarts; changing the password invalidates them all. The client stores the token in localStorage and sends it as:
//   Authorization: Bearer <token>     (all normal API requests)
//   ?token=<token>                    (stream URLs — browsers can't set headers
//                                     on <video src="..."> requests)
//
// Logout revokes a token in memory only, so a restart revives it. The client
// drops its copy on logout anyway; fine for a personal archive.
//
// Password source (in priority order):
//   1. AUTH_PASSWORD env var        — good for Docker / no config-file editing
//   2. config.json  auth.password   — set via the config file directly
//
// If neither is set, auth is disabled and all routes are public.

import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { loadConfig } from "./config.js";
import type { FastifyRequest, FastifyReply } from "fastify";

// Tokens revoked by logout since the last restart.
const revokedTokens = new Set<string>();

function sign(nonce: string, password: string): string {
	return createHmac("sha256", password).update(nonce).digest("hex");
}

/** Generate a new signed session token. */
export function createSession(password: string): string {
	const nonce = randomBytes(16).toString("hex");
	return `${nonce}.${sign(nonce, password)}`;
}

/** Check whether a token was signed with the current password and not revoked. */
export async function isValidToken(token: string): Promise<boolean> {
	if (revokedTokens.has(token)) return false;
	const password = await getConfiguredPassword();
	if (!password) return false;
	const [nonce, mac] = token.split(".");
	if (!nonce || !mac) return false;
	const expected = Buffer.from(sign(nonce, password));
	const given = Buffer.from(mac);
	return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Invalidate a token (logout). */
export function revokeSession(token: string): void {
	revokedTokens.add(token);
}

/**
 * Return the configured password, or null if auth is disabled.
 * Env var takes priority so Docker users don't need to edit config.json.
 */
export async function getConfiguredPassword(): Promise<string | null> {
	if (process.env.AUTH_PASSWORD) return process.env.AUTH_PASSWORD;
	const config = await loadConfig();
	return config.auth?.password || null;
}

/** True when a password is configured (auth is active). */
export async function isAuthEnabled(): Promise<boolean> {
	return (await getConfiguredPassword()) !== null;
}

/**
 * Fastify onRequest hook — applied globally to all /api/* routes.
 *
 * Skipped for:
 *   /api/auth/*   — login endpoint must be public
 *   /api/health   — health check stays public for monitoring
 *
 * Accepts the token as:
 *   Authorization: Bearer <token>   — standard header
 *   ?token=<token>                  — query param (for video/stream URLs)
 */
export async function authMiddleware(
	request: FastifyRequest,
	reply: FastifyReply
): Promise<void> {

	const url = request.url;

	// Public routes — no token required
	if (
		url === "/api/health" ||
		url.startsWith("/api/auth/")
	) {
		return;
	}

	// Only guard API routes (static frontend files are not prefixed /api/)
	if (!url.startsWith("/api/")) return;

	try {
		if (!(await isAuthEnabled())) return;
	} catch {
		return reply.code(503).send({ error: "Authentication configuration unavailable" });
	}

	// Extract token from header or query string
	const authHeader = request.headers.authorization;
	const headerToken = authHeader?.startsWith("Bearer ")
		? authHeader.slice(7)
		: null;
	const queryToken = (request.query as Record<string, string>).token ?? null;

	const token = headerToken ?? queryToken;

	if (!token || !(await isValidToken(token))) {
		return reply
			.code(401)
			.send({ error: "Unauthorized", message: "Invalid or missing token" });
	}
}
