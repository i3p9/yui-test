// ============================================
// LIBRARY ROUTES
// ============================================
// Handles library browsing: latest videos, channels, liked videos, etc.

import { LikedVideoOrderService } from '../services/liked-video-order-service.js';
import { FastifyPluginAsync } from 'fastify';
import { createReadStream } from 'fs';
import { access } from 'fs/promises';
import { extname } from 'path';
import { getPrismaClient } from '../lib/database.js';

const IMAGE_CONTENT_TYPES: Record<string, string> = {
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.png': 'image/png',
	'.webp': 'image/webp',
	'.gif': 'image/gif',
};

async function fileExists(filePath?: string | null): Promise<boolean> {
	if (!filePath) return false;

	try {
		await access(filePath);
		return true;
	} catch {
		return false;
	}
}

async function serveImage(
	reply: any,
	filePath: string,
	notFoundMessage: string
) {
	if (!(await fileExists(filePath))) {
		return reply.code(404).send({ error: notFoundMessage });
	}

	reply.type(IMAGE_CONTENT_TYPES[extname(filePath).toLowerCase()] || 'image/jpeg');
	reply.header('Cache-Control', 'public, max-age=3600');
	return reply.send(createReadStream(filePath));
}

const libraryRoutes: FastifyPluginAsync = async (fastify) => {
  const prisma = getPrismaClient();

  // GET /api/library/latest - Get latest videos (mixed from all libraries)
  // ?gone=true: only videos gone from YouTube, or whose channel is
  fastify.get('/latest', async (request, reply) => {
    const query = request.query as any;
    const { page = 1, limit = 20, gone } = query;

    const skip = (Number(page) - 1) * Number(limit);
    const goneChannels = gone === 'true'
      ? (await prisma.channel.findMany({ where: { goneFromYoutube: true }, select: { uploaderId: true } })).map((c) => c.uploaderId)
      : [];
    const where = gone === 'true'
      ? { missingOnDisk: false, OR: [{ goneFromYoutube: true }, { uploaderId: { in: goneChannels } }] }
      : { missingOnDisk: false };

    const [videos, total] = await Promise.all([
      prisma.video.findMany({
        where,
        skip,
        take: Number(limit),
        orderBy: [
          { uploadDate: 'desc' },
          { lastScannedAt: 'desc' }
        ],
        select: {
          videoId: true,
          title: true,
          uploader: true,
          uploadDate: true,
          durationSeconds: true,
          thumbnailPath: true,
          hasThumbnails: true,
          thumbnailSource: true,
          resolution: true,
          mediaType: true,
          uploaderId: true,
          filesizeBytes: true,
        },
      }),
      prisma.video.count({ where }),
    ]);

    const videosWithConvertedSize = videos.map((v) => ({
      ...v,
      filesizeBytes: v.filesizeBytes ? Number(v.filesizeBytes) : null,
    }));

    return {
      videos: videosWithConvertedSize,
      pagination: {
        page: Number(page),
        limit: Number(limit),
        total,
        pages: Math.ceil(total / Number(limit)),
      },
    };
  });

  // GET /api/library/channels - Get all channels with video counts
  fastify.get('/channels', async (request, reply) => {
    const channels = await prisma.channel.findMany({
      orderBy: [
        { videoCount: 'desc' },
        { name: 'asc' }
      ],
    });

    return { channels };
  });

  // GET /api/library/channels/:uploaderId/thumbnail - Serve channel thumbnail image
  fastify.get('/channels/:uploaderId/thumbnail', async (request, reply) => {
    const { uploaderId } = request.params as { uploaderId: string };

    try {
      const channel = await prisma.channel.findUnique({
        where: { uploaderId },
        select: { thumbnailPath: true, avatarPath: true },
      });

      const imagePath = channel?.avatarPath || channel?.thumbnailPath;

      if (!channel || !imagePath) {
        return reply.code(404).send({ error: 'Channel thumbnail not found' });
      }

      return serveImage(
        reply,
        imagePath,
        'Thumbnail file not found'
      );
    } catch (error) {
      console.error(`Error serving channel thumbnail for ${uploaderId}:`, error);
      return reply.code(500).send({ error: 'Failed to serve thumbnail' });
    }
  });

  // GET /api/library/channels/:uploaderId/avatar - Serve active avatar, falling back to legacy thumbnail
  fastify.get('/channels/:uploaderId/avatar', async (request, reply) => {
    const { uploaderId } = request.params as { uploaderId: string };

    try {
      const channel = await prisma.channel.findUnique({
        where: { uploaderId },
        select: { avatarPath: true, thumbnailPath: true },
      });

      const imagePath = channel?.avatarPath || channel?.thumbnailPath;

      if (!channel || !imagePath) {
        return reply.code(404).send({ error: 'Channel avatar not found' });
      }

      return serveImage(
        reply,
        imagePath,
        'Avatar file not found'
      );
    } catch (error) {
      console.error(`Error serving channel avatar for ${uploaderId}:`, error);
      return reply.code(500).send({ error: 'Failed to serve avatar' });
    }
  });

  // GET /api/library/channels/:uploaderId/banner - Serve active channel banner
  fastify.get('/channels/:uploaderId/banner', async (request, reply) => {
    const { uploaderId } = request.params as { uploaderId: string };

    try {
      const channel = await prisma.channel.findUnique({
        where: { uploaderId },
        select: { bannerPath: true },
      });

      if (!channel?.bannerPath) {
        return reply.code(404).send({ error: 'Channel banner not found' });
      }

      return serveImage(
        reply,
        channel.bannerPath,
        'Banner file not found'
      );
    } catch (error) {
      console.error(`Error serving channel banner for ${uploaderId}:`, error);
      return reply.code(500).send({ error: 'Failed to serve banner' });
    }
  });

  // GET /api/library/channels/:uploaderId/videos - Get videos for a specific channel
  fastify.get('/channels/:uploaderId/videos', async (request, reply) => {
    const { uploaderId } = request.params as { uploaderId: string };
    const query = request.query as any;
    const { page = 1, limit = 20, sort = 'uploadDate' } = query;
    const where = {
      uploaderId,
      missingOnDisk: false,
      ...(query.hideWatched === '1' ? { NOT: { watchProgress: { is: { completed: true } } } } : {}),
    };

    const skip = (Number(page) - 1) * Number(limit);

    // Validate sort field
    const validSorts = ['uploadDate', 'title', 'durationSeconds'];
    const sortField = validSorts.includes(sort) ? sort : 'uploadDate';

    const [videos, total, channel] = await Promise.all([
      prisma.video.findMany({
        where,
        skip,
        take: Number(limit),
        orderBy: { [sortField]: sortField === 'title' ? 'asc' : 'desc' },
        select: {
          videoId: true,
          title: true,
          uploader: true,
          uploadDate: true,
          durationSeconds: true,
          thumbnailPath: true,
          hasThumbnails: true,
          thumbnailSource: true,
          resolution: true,
          mediaType: true,
          uploaderId: true,
          filesizeBytes: true,
        },
      }),
      prisma.video.count({ where }),
      prisma.channel.findUnique({
        where: { uploaderId },
      }),
    ]);

    if (!channel) {
      return reply.code(404).send({ error: 'Channel not found' });
    }

    const videosWithConvertedSize = videos.map((v) => ({
      ...v,
      filesizeBytes: v.filesizeBytes ? Number(v.filesizeBytes) : null,
    }));

    return {
      channel,
      videos: videosWithConvertedSize,
      pagination: {
        page: Number(page),
        limit: Number(limit),
        total,
        pages: Math.ceil(total / Number(limit)),
      },
    };
  });

  // GET /api/library/liked - Get liked videos
  fastify.get('/liked', async (request, reply) => {
    const query = request.query as any;
    const { page = 1, limit = 20, sort = 'desc' } = query;
    // sort: 'desc' = newest like first (default), 'asc' = oldest like first
    const sortDir = sort === 'asc' ? 'asc' : 'desc';

    if (!Number.isInteger(Number(page)) || Number(page) < 1 || !Number.isInteger(Number(limit)) || Number(limit) < 1 || Number(limit) > 200) {
      return reply.code(400).send({ error: 'Invalid pagination' });
    }
    const service = new LikedVideoOrderService();
    const [videos, status] = await Promise.all([
      service.list({ limit: Number(limit), skip: (Number(page) - 1) * Number(limit), order: sortDir }),
      service.getStatus(),
    ]);
    return { videos, pagination: { page: Number(page), limit: Number(limit), total: status.totalLiked,
      pages: Math.ceil(status.totalLiked / Number(limit)) } };
  });

  // GET /api/library/video/:videoId/related - Get related videos
  fastify.get('/video/:videoId/related', async (request, reply) => {
    const { videoId } = request.params as { videoId: string };
    const query = request.query as any;
    const { limit = 20 } = query;

    // Get the current video to determine context
    const currentVideo = await prisma.video.findUnique({
      where: { videoId },
      select: { mediaType: true, uploaderId: true },
    });

    if (!currentVideo) {
      return reply.code(404).send({ error: 'Video not found' });
    }

    let relatedVideos;

    if (currentVideo.mediaType === 'channel_archive' && currentVideo.uploaderId) {
      // Show other videos from the same channel
      relatedVideos = await prisma.video.findMany({
        where: {
          uploaderId: currentVideo.uploaderId,
          videoId: { not: videoId }, // Exclude current video
          missingOnDisk: false,
        },
        take: Number(limit),
        orderBy: { uploadDate: 'desc' },
        select: {
          videoId: true,
          title: true,
          uploader: true,
          uploadDate: true,
          durationSeconds: true,
          thumbnailPath: true,
          hasThumbnails: true,
          thumbnailSource: true,
          resolution: true,
          mediaType: true,
          uploaderId: true,
          filesizeBytes: true,
        },
      });
    } else {
      relatedVideos = await new LikedVideoOrderService().list({ limit: Math.max(1, Math.min(200, Number(limit) || 20)),
        exclude: videoId, byUpload: true });
    }

    const videosWithConvertedSize = relatedVideos.map((v) => ({
      ...v,
      filesizeBytes: v.filesizeBytes ? Number(v.filesizeBytes) : null,
    }));

    return { videos: videosWithConvertedSize };
  });

  // GET /api/library/video/:videoId/navigation - Get prev/next video
  fastify.get('/video/:videoId/navigation', async (request, reply) => {
    const { videoId } = request.params as { videoId: string };

    // Get the current video
    const currentVideo = await prisma.video.findUnique({
      where: { videoId },
      select: { mediaType: true, uploaderId: true, uploadDate: true },
    });

    if (!currentVideo) {
      return reply.code(404).send({ error: 'Video not found' });
    }

    const uploadDate = currentVideo.uploadDate || '';
    let whereClause: any = { missingOnDisk: false };

    // Filter by context (same channel or liked videos)
    if (currentVideo.mediaType === 'channel_archive' && currentVideo.uploaderId) {
      whereClause.uploaderId = currentVideo.uploaderId;
    } else {
      const service = new LikedVideoOrderService();
      const [prev, next] = await Promise.all([
        service.list({ limit: 1, before: uploadDate, byUpload: true }),
        service.list({ limit: 1, after: uploadDate, byUpload: true, order: 'asc' }),
      ]);
      return { prev: prev[0] ?? null, next: next[0] ?? null };
    }

    // Get previous video (older upload date)
    const prevVideo = await prisma.video.findFirst({
      where: {
        ...whereClause,
        uploadDate: { lt: uploadDate },
      },
      orderBy: { uploadDate: 'desc' },
      select: {
        videoId: true,
        title: true,
        uploader: true,
        uploadDate: true,
        durationSeconds: true,
        thumbnailPath: true,
        hasThumbnails: true,
        thumbnailSource: true,
      },
    });

    // Get next video (newer upload date)
    const nextVideo = await prisma.video.findFirst({
      where: {
        ...whereClause,
        uploadDate: { gt: uploadDate },
      },
      orderBy: { uploadDate: 'asc' },
      select: {
        videoId: true,
        title: true,
        uploader: true,
        uploadDate: true,
        durationSeconds: true,
        thumbnailPath: true,
        hasThumbnails: true,
        thumbnailSource: true,
      },
    });

    return {
      prev: prevVideo,
      next: nextVideo,
    };
  });
};

export default libraryRoutes;
