// Online tag lookup (FR-55 to FR-59).
import type { FastifyInstance } from 'fastify';
import type { DB } from '../db.js';
import { MAX_FILES_PER_EDIT } from '../edits.js';
import { LookupError, type LookupSong } from '../lookup.js';
import { RELEASE_ID, SOURCE_ID, type RouteContext } from './context.js';
import { getUiSettings } from './settings.js';

/** Every lookup is refused unless the profile turned it on, so nothing is sent anywhere by default. */
export function checkLookupOn(db: DB, profileId: number): void {
  if (!getUiSettings(db, profileId).onlineLookup) throw new LookupError('LOOKUP_OFF', 'Online lookup is turned off in Settings');
}

export function lookupRoutes(app: FastifyInstance, { db, lookup, profileOf }: RouteContext): void {
  app.post<{ Body: { source: string; artist?: string; album?: string; title?: string; trackCount: number } }>(
    '/api/lookup/search',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['source', 'trackCount'],
          properties: {
            source: SOURCE_ID,
            artist: { type: 'string', maxLength: 500 },
            album: { type: 'string', maxLength: 500 },
            title: { type: 'string', maxLength: 500 },
            trackCount: { type: 'integer', minimum: 0, maximum: MAX_FILES_PER_EDIT },
          },
        },
      },
    },
    async (req) => {
      checkLookupOn(db, profileOf(req));
      const { source, ...query } = req.body;
      return { releases: await lookup.search(source, query) };
    },
  );

  app.post<{ Body: { source: string; releaseId: string; songs: { trackId: number; title?: string; track?: number | null; disc?: number | null }[] } }>(
    '/api/lookup/release',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['source', 'releaseId', 'songs'],
          properties: {
            source: SOURCE_ID,
            releaseId: RELEASE_ID,
            songs: {
              type: 'array',
              maxItems: MAX_FILES_PER_EDIT,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['trackId'],
                properties: {
                  trackId: { type: 'integer' },
                  title: { type: 'string', maxLength: 2000 },
                  track: { type: ['integer', 'null'] },
                  disc: { type: ['integer', 'null'] },
                },
              },
            },
          },
        },
      },
    },
    async (req) => {
      checkLookupOn(db, profileOf(req));
      // Song lengths come from the library; titles and numbers from the table, which may hold unsaved edits.
      const durations = new Map<number, number | null>();
      const ids = req.body.songs.map((s) => s.trackId);
      for (let i = 0; i < ids.length; i += 500) {
        const part = ids.slice(i, i + 500);
        const rows = db.prepare(`SELECT id, duration FROM tracks WHERE id IN (${part.map(() => '?').join(',')})`).all(...part) as {
          id: number;
          duration: number | null;
        }[];
        for (const r of rows) durations.set(r.id, r.duration);
      }
      const songs: LookupSong[] = req.body.songs.map((s) => ({ ...s, duration: durations.get(s.trackId) ?? null }));
      return lookup.release(req.body.source, req.body.releaseId, songs);
    },
  );

  app.get<{ Params: { source: string; releaseId: string } }>(
    '/api/lookup/cover/:source/:releaseId',
    {
      schema: {
        params: { type: 'object', required: ['source', 'releaseId'], properties: { source: SOURCE_ID, releaseId: RELEASE_ID } },
      },
    },
    async (req, reply) => {
      checkLookupOn(db, profileOf(req));
      const cover = await lookup.cover(req.params.source, req.params.releaseId);
      if (!cover) return reply.code(404).send({ code: 'NOT_FOUND', error: 'No cover' });
      return reply.type(cover.mime).header('Cache-Control', 'private, max-age=3600').send(Buffer.from(cover.data));
    },
  );
}
