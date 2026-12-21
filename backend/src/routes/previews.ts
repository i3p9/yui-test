// Seek-bar preview files from services/previews.ts. The sprite's URL in the VTT is relative,
// so the player asks this route for it too; the stream token is carried along.
import { FastifyPluginAsync } from 'fastify';
import { createReadStream, existsSync } from 'fs';
import { readFile } from 'fs/promises';
import { previewFiles, previewsEnabled } from '../services/previews.js';

const previewRoutes: FastifyPluginAsync = async (fastify) => {
  const ID = /^[\w-]+$/;

  fastify.get('/:id/thumbs.vtt', async (request, reply) => {
    const { id } = request.params as { id: string };
    const { token } = request.query as { token?: string };
    const file = previewFiles(id).vtt;
    if (!previewsEnabled() || !ID.test(id) || !existsSync(file)) return reply.code(404).send({ error: 'No previews' });
    const vtt = await readFile(file, 'utf8');
    return reply.type('text/vtt').send(token ? vtt.replaceAll('sprite.jpg#', `sprite.jpg?token=${encodeURIComponent(token)}#`) : vtt);
  });

  fastify.get('/:id/sprite.jpg', async (request, reply) => {
    const { id } = request.params as { id: string };
    const file = previewFiles(id).sprite;
    if (!previewsEnabled() || !ID.test(id) || !existsSync(file)) return reply.code(404).send({ error: 'No previews' });
    return reply.type('image/jpeg').header('Cache-Control', 'private, max-age=86400').send(createReadStream(file));
  });
};

export default previewRoutes;
