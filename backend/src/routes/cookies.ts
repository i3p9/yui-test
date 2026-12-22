// YouTube cookies, shared by downloads and the caption fetch, so they work with downloads off too.
import type { FastifyPluginAsync } from 'fastify';
import { z, ZodError } from 'zod';
import { getPrismaClient } from '../lib/database.js';
import { clearSkippedComments } from '../services/comments.js';
import { downloadService } from '../services/download-service.js';
import { DownloadError } from '../services/download-validation.js';
import { cookieFile, cookieStatus, deleteCookies, writeCookies } from '../services/download-storage.js';
import { runYtDlp } from '../services/yt-dlp-runner.js';

// A running download reads the file; change it only while idle.
async function whenIdle<T>(fn: () => Promise<T>): Promise<T> {
  if (downloadService.busy) throw new DownloadError('Downloads are running; try again when they finish', 409);
  return fn();
}

const cookies: FastifyPluginAsync = async app => {
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ZodError) return reply.code(400).send({ error: 'Invalid cookies upload' });
    if (error instanceof DownloadError) return reply.code(error.statusCode).send({ error: error.message });
    if ((error as { statusCode?: number }).statusCode === 413) return reply.code(413).send({ error: 'Cookie file is over 1 MB' });
    return reply.code(500).send({ error: 'Could not save the cookies; check storage permissions' });
  });
  app.get('/', cookieStatus);
  app.put('/', { bodyLimit: 2 * 1024 * 1024 }, async request => {
    const { content } = z.object({ content: z.string().max(1024 * 1024) }).strict().parse(request.body);
    await whenIdle(() => writeCookies(content));
    // Age-restricted items skipped before cookies existed can now be fetched.
    const prisma = getPrismaClient();
    await Promise.all([
      prisma.video.updateMany({ where: { detailsStatus: 'age' }, data: { detailsStatus: null } }),
      prisma.transcript.deleteMany({ where: { source: 'age' } }),
      clearSkippedComments(['age']),
    ]).catch(() => {});
    return cookieStatus();
  });
  app.delete('/', async () => { await whenIdle(deleteCookies); return cookieStatus(); });
  // Ask YouTube for one item of your liked videos, which only works signed in.
  app.post('/check', async () => {
    if (!(await cookieStatus()).present) throw new DownloadError('Add cookies first', 404);
    const result = await whenIdle(() => runYtDlp(['--flat-playlist', '--playlist-items', '1', '--skip-download', '--print', 'id',
      '--cookies', cookieFile(), '--', 'https://www.youtube.com/playlist?list=LL'], { timeoutMs: 60_000 }));
    if (!result.error && result.exitCode === 0) return { ok: true, message: 'YouTube accepts these cookies' };
    return { ok: false, message: /http error 429|too many requests|not a bot|rate.?limit/i.test(result.error ?? '')
      ? 'YouTube is limiting requests right now. Check again later.'
      : "YouTube didn't accept these cookies. Export them again." };
  });
};
export default cookies;
