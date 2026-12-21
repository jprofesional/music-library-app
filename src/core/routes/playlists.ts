// Playlists and their songs.
import type { FastifyInstance } from 'fastify';
import {
  addToPlaylist, createPlaylist, deletePlaylist, getPlaylist, listPlaylists, removeFromPlaylist, renamePlaylist,
  reorderPlaylist,
} from '../playlists.js';
import { idParam, type RouteContext } from './context.js';

export function playlistRoutes(app: FastifyInstance, { db, profileOf }: RouteContext): void {
  const nameBody = { type: 'object', properties: { name: { type: 'string', minLength: 1, maxLength: 200 } }, required: ['name'] } as const;

  app.get('/api/playlists', async (req) => listPlaylists(db, profileOf(req)));

  app.post<{ Body: { name: string } }>('/api/playlists', { schema: { body: nameBody } }, async (req) => createPlaylist(db, req.body.name, profileOf(req)));

  app.get<{ Params: { id: number } }>('/api/playlists/:id', { schema: { params: idParam } }, async (req, reply) => {
    return getPlaylist(db, req.params.id, profileOf(req)) ?? reply.code(404).send({ code: 'NOT_FOUND', error: 'Not found' });
  });

  app.patch<{ Params: { id: number }; Body: { name: string } }>(
    '/api/playlists/:id',
    { schema: { params: idParam, body: nameBody } },
    async (req, reply) => (renamePlaylist(db, req.params.id, req.body.name, profileOf(req)) ? { ok: true } : reply.code(404).send({ code: 'NOT_FOUND', error: 'Not found' })),
  );

  app.delete<{ Params: { id: number } }>('/api/playlists/:id', { schema: { params: idParam } }, async (req, reply) =>
    deletePlaylist(db, req.params.id, profileOf(req)) ? { ok: true } : reply.code(404).send({ code: 'NOT_FOUND', error: 'Not found' }),
  );

  app.post<{ Params: { id: number }; Body: { trackIds: number[] } }>(
    '/api/playlists/:id/items',
    {
      schema: {
        params: idParam,
        body: {
          type: 'object',
          properties: { trackIds: { type: 'array', items: { type: 'integer' }, maxItems: 10000 } },
          required: ['trackIds'],
        },
      },
    },
    async (req, reply) => {
      const profile = profileOf(req);
      if (!getPlaylist(db, req.params.id, profile)) return reply.code(404).send({ code: 'NOT_FOUND', error: 'Not found' });
      return { added: addToPlaylist(db, req.params.id, req.body.trackIds, profile) };
    },
  );

  app.put<{ Params: { id: number }; Body: { itemIds: number[] } }>(
    '/api/playlists/:id/items',
    {
      schema: {
        params: idParam,
        body: { type: 'object', properties: { itemIds: { type: 'array', items: { type: 'integer' } } }, required: ['itemIds'] },
      },
    },
    async (req) => {
      reorderPlaylist(db, req.params.id, req.body.itemIds, profileOf(req));
      return { ok: true };
    },
  );

  app.delete<{ Params: { id: number; itemId: number } }>(
    '/api/playlists/:id/items/:itemId',
    {
      schema: {
        params: { type: 'object', properties: { id: { type: 'integer' }, itemId: { type: 'integer' } }, required: ['id', 'itemId'] },
      },
    },
    async (req, reply) =>
      removeFromPlaylist(db, req.params.id, req.params.itemId, profileOf(req)) ? { ok: true } : reply.code(404).send({ code: 'NOT_FOUND', error: 'Not found' }),
  );
}
