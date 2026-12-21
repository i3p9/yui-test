// ============================================
// WATCH PROGRESS ROUTES
// ============================================
// Handles video watch progress tracking

import { FastifyPluginAsync } from 'fastify';
import { getPrismaClient } from '../lib/database.js';

const progressRoutes: FastifyPluginAsync = async (fastify) => {
  const prisma = getPrismaClient();

  // GET /api/progress?limit=12 - Recently watched, unfinished videos ("Continue watching")
  fastify.get('/', async (request) => {
    const limit = Math.min(Math.max(Number((request.query as any).limit) || 12, 1), 50);
    const rows = await prisma.watchProgress.findMany({
      where: { completed: false, positionSeconds: { gte: 10 }, video: { missingOnDisk: false } },
      orderBy: { lastWatchedAt: 'desc' },
      take: limit,
      include: {
        video: {
          select: {
            videoId: true, title: true, uploader: true, uploaderId: true, uploadDate: true,
            durationSeconds: true, thumbnailPath: true, hasThumbnails: true, thumbnailSource: true,
          },
        },
      },
    });
    return {
      items: rows.map(({ video, positionSeconds, durationSeconds }) => ({
        video,
        percent: Math.min(100, Math.round((positionSeconds / (durationSeconds || video.durationSeconds || 1)) * 100)),
      })),
    };
  });

  // GET /api/progress/batch?ids=a,b,c - Percent watched for each listed video that has progress
  fastify.get('/batch', async (request) => {
    const ids = String((request.query as any).ids ?? '').split(',').filter(Boolean).slice(0, 200);
    const rows = ids.length ? await prisma.watchProgress.findMany({
      where: { videoId: { in: ids } },
      select: { videoId: true, positionSeconds: true, durationSeconds: true, completed: true, video: { select: { durationSeconds: true } } },
    }) : [];
    return {
      progress: Object.fromEntries(rows.map((r) => [r.videoId, r.completed ? 100
        : Math.min(100, Math.round((r.positionSeconds / (r.durationSeconds || r.video.durationSeconds || 1)) * 100))])),
    };
  });

  // POST /api/progress/:videoId - Update watch progress
  fastify.post('/:videoId', async (request, reply) => {
    const { videoId } = request.params as { videoId: string };
    const body = request.body as any;
    const { positionSeconds, durationSeconds } = body;

    if (typeof positionSeconds !== 'number') {
      return reply.code(400).send({ error: 'positionSeconds is required and must be a number' });
    }

    // Check if video exists
    const video = await prisma.video.findUnique({
      where: { videoId },
      select: { videoId: true, durationSeconds: true },
    });

    if (!video) {
      return reply.code(404).send({ error: 'Video not found' });
    }

    // Determine if video is completed (>95% watched)
    const totalDuration = durationSeconds || video.durationSeconds || 0;
    const completed = totalDuration > 0 && positionSeconds / totalDuration > 0.95;

    // Upsert watch progress
    const progress = await prisma.watchProgress.upsert({
      where: { videoId },
      create: {
        videoId,
        positionSeconds: Math.floor(positionSeconds),
        durationSeconds: totalDuration,
        lastWatchedAt: new Date().toISOString(),
        completed,
      },
      update: {
        positionSeconds: Math.floor(positionSeconds),
        durationSeconds: totalDuration,
        lastWatchedAt: new Date().toISOString(),
        completed,
      },
    });

    return { success: true, progress };
  });

  // GET /api/progress/history?page=1&limit=40&q= - Every watched or started video, last watched first
  fastify.get('/history', async (request) => {
    const query = request.query as { page?: string; limit?: string; q?: string };
    const page = Math.max(Number(query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(query.limit) || 40, 1), 100);
    const q = query.q?.trim();
    const where = {
      video: { missingOnDisk: false, ...(q ? { OR: [{ title: { contains: q } }, { uploader: { contains: q } }] } : {}) },
    };
    const [rows, total] = await Promise.all([
      prisma.watchProgress.findMany({
        where, orderBy: { lastWatchedAt: 'desc' }, skip: (page - 1) * limit, take: limit,
        select: { video: { select: {
          videoId: true, title: true, uploader: true, uploaderId: true, uploadDate: true,
          durationSeconds: true, thumbnailPath: true, hasThumbnails: true, thumbnailSource: true,
        } } },
      }),
      prisma.watchProgress.count({ where }),
    ]);
    return { videos: rows.map((r) => r.video), pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
  });

  // POST /api/progress/:videoId/watched - Mark watched (DELETE /:videoId marks it unwatched)
  fastify.post('/:videoId/watched', async (request, reply) => {
    const { videoId } = request.params as { videoId: string };
    const video = await prisma.video.findUnique({ where: { videoId }, select: { durationSeconds: true } });
    if (!video) return reply.code(404).send({ error: 'Video not found' });
    const data = { positionSeconds: video.durationSeconds ?? 0, durationSeconds: video.durationSeconds, lastWatchedAt: new Date().toISOString(), completed: true };
    const progress = await prisma.watchProgress.upsert({ where: { videoId }, create: { videoId, ...data }, update: data });
    return { success: true, progress };
  });

  // GET /api/progress/:videoId - Get watch progress
  fastify.get('/:videoId', async (request, reply) => {
    const { videoId } = request.params as { videoId: string };

    const progress = await prisma.watchProgress.findUnique({
      where: { videoId },
    });

    if (!progress) {
      return { progress: null };
    }

    return { progress };
  });

  // DELETE /api/progress/:videoId - Clear watch progress
  fastify.delete('/:videoId', async (request, reply) => {
    const { videoId } = request.params as { videoId: string };

    try {
      await prisma.watchProgress.delete({
        where: { videoId },
      });
      return { success: true };
    } catch (error) {
      // Progress doesn't exist - that's fine
      return { success: true };
    }
  });
};

export default progressRoutes;
