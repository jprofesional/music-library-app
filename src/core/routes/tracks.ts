// Songs and albums: details, audio stream and cover.
import type { FastifyInstance } from 'fastify';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { readCover } from '../metadata.js';
import { getAlbum, getTrack } from '../search.js';
import { idParam, type RouteContext } from './context.js';

const MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.m4a': 'audio/mp4', '.mp4': 'audio/mp4', '.aac': 'audio/aac',
  '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav', '.aiff': 'audio/aiff',
  '.aif': 'audio/aiff', '.wma': 'audio/x-ms-wma',
};

export function trackRoutes(app: FastifyInstance, { db, profileOf }: RouteContext): void {
  app.get<{ Params: { id: number } }>('/api/tracks/:id', { schema: { params: idParam } }, async (req, reply) => {
    return getTrack(db, req.params.id) ?? reply.code(404).send({ code: 'NOT_FOUND', error: 'Not found' });
  });

  app.get<{ Params: { id: number } }>('/api/albums/:id', { schema: { params: idParam } }, async (req, reply) => {
    return getAlbum(db, req.params.id, profileOf(req)) ?? reply.code(404).send({ code: 'NOT_FOUND', error: 'Not found' });
  });

  const trackPath = (id: number) =>
    (db.prepare('SELECT path FROM tracks WHERE id = ?').get(id) as { path: string } | undefined)?.path;

  app.get<{ Params: { id: number } }>('/api/tracks/:id/stream', { schema: { params: idParam } }, async (req, reply) => {
    const path = trackPath(req.params.id);
    if (!path) return reply.code(404).send({ code: 'NOT_FOUND', error: 'Not found' });
    const st = await stat(path).catch(() => null);
    if (!st) return reply.code(404).send({ code: 'FILE_MISSING', error: 'File is missing' });
    const type = MIME[extname(path).toLowerCase()] ?? 'application/octet-stream';
    reply.header('Accept-Ranges', 'bytes').header('Content-Type', type);

    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    if (range && (range[1] || range[2])) {
      let start = range[1] ? Number(range[1]) : st.size - Number(range[2]);
      let end = range[1] && range[2] ? Number(range[2]) : st.size - 1;
      start = Math.max(0, start);
      end = Math.min(end, st.size - 1);
      if (start > end) return reply.code(416).header('Content-Range', `bytes */${st.size}`).send();
      reply.code(206).header('Content-Range', `bytes ${start}-${end}/${st.size}`).header('Content-Length', end - start + 1);
      return reply.send(createReadStream(path, { start, end }));
    }
    reply.header('Content-Length', st.size);
    return reply.send(createReadStream(path));
  });

  app.get<{ Params: { id: number } }>('/api/tracks/:id/cover', { schema: { params: idParam } }, async (req, reply) => {
    const path = trackPath(req.params.id);
    if (!path) return reply.code(404).send({ code: 'NOT_FOUND', error: 'Not found' });
    const cover = await readCover(path).catch(() => null);
    if (!cover) return reply.code(404).send({ code: 'NO_COVER', error: 'No cover' });
    return reply.header('Cache-Control', 'private, max-age=3600').type(cover.format).send(Buffer.from(cover.data));
  });
}
