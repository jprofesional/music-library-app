// Metadata editing (FR-40 to FR-49): reading files for the editors, saving tags, renaming, history and undo.
import type { FastifyInstance } from 'fastify';
import { MAX_FILES_PER_EDIT } from '../edits.js';
import { LookupError, type CoverImage } from '../lookup.js';
import { idParam, RELEASE_ID, SOURCE_ID, type RouteContext } from './context.js';
import { checkLookupOn } from './lookup.js';

export function editRoutes(app: FastifyInstance, { db, edits, lookup, profileOf }: RouteContext): void {
  const FIELD = '^[A-Z0-9_.:-](?:[A-Z0-9 _.:-]{0,62}[A-Z0-9_.:-])?$';
  const trackIdsSchema = { type: 'array', items: { type: 'integer' }, minItems: 1, maxItems: MAX_FILES_PER_EDIT } as const;

  app.get('/api/edit/capabilities', async () => ({ editing: !edits.readOnly, maxFiles: MAX_FILES_PER_EDIT, sources: edits.readOnly ? [] : lookup.list() }));

  app.post<{ Body: { trackIds: number[] } }>(
    '/api/edit/read',
    { schema: { body: { type: 'object', properties: { trackIds: trackIdsSchema }, required: ['trackIds'] } } },
    async (req) => ({ files: await edits.readForEditing(req.body.trackIds) }),
  );

  // Table editor: different changes per song, saved as one batch.
  app.post<{
    Body: { items: { trackId: number; set?: Record<string, string[]>; remove?: string[]; cover?: { source: string; releaseId: string } }[] };
  }>(
    '/api/edit/table',
    {
      bodyLimit: 50 * 1024 * 1024,
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['items'],
          properties: {
            items: {
              type: 'array',
              minItems: 1,
              maxItems: MAX_FILES_PER_EDIT,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['trackId'],
                properties: {
                  trackId: { type: 'integer' },
                  set: {
                    type: 'object',
                    propertyNames: { pattern: FIELD },
                    additionalProperties: { type: 'array', maxItems: 100, items: { type: 'string', maxLength: 20000 } },
                  },
                  remove: { type: 'array', maxItems: 500, items: { type: 'string', pattern: FIELD } },
                  // A cover found by an online lookup (FR-58), downloaded by the core.
                  cover: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['source', 'releaseId'],
                    properties: { source: SOURCE_ID, releaseId: RELEASE_ID },
                  },
                },
              },
            },
          },
        },
      },
    },
    async (req) => {
      const covers = new Map<string, CoverImage>();
      for (const { cover } of req.body.items) {
        const key = cover && `${cover.source}:${cover.releaseId}`;
        if (!cover || !key || covers.has(key)) continue;
        checkLookupOn(db, profileOf(req));
        const image = await lookup.cover(cover.source, cover.releaseId);
        if (!image) throw new LookupError('LOOKUP_NOT_FOUND', 'The release has no cover');
        covers.set(key, image);
      }
      return edits.startTableEdit(
        req.body.items.map(({ trackId, set, remove, cover }) => {
          const image = cover && covers.get(`${cover.source}:${cover.releaseId}`);
          return { trackId, changes: { set, remove, cover: image ? { action: 'replace' as const, ...image } : undefined } };
        }),
      );
    },
  );

  app.post<{
    Body: { trackIds: number[]; set?: Record<string, string[]>; remove?: string[]; cover?: { action: 'replace' | 'remove'; mime?: string; data?: string } };
  }>(
    '/api/edit/tags',
    {
      bodyLimit: 20 * 1024 * 1024, // room for a cover image
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['trackIds'],
          properties: {
            trackIds: trackIdsSchema,
            set: {
              type: 'object',
              propertyNames: { pattern: FIELD },
              additionalProperties: { type: 'array', maxItems: 100, items: { type: 'string', maxLength: 20000 } },
            },
            remove: { type: 'array', maxItems: 500, items: { type: 'string', pattern: FIELD } },
            cover: {
              type: 'object',
              required: ['action'],
              properties: {
                action: { enum: ['replace', 'remove'] },
                mime: { enum: ['image/jpeg', 'image/png'] },
                data: { type: 'string', maxLength: 14 * 1024 * 1024 },
              },
            },
          },
        },
      },
    },
    async (req, reply) => {
      const { trackIds, set, remove, cover } = req.body;
      if (cover?.action === 'replace' && (!cover.mime || !cover.data)) {
        return reply.code(400).send({ code: 'INVALID_COVER', error: 'A new cover needs an image' });
      }
      return edits.startTagEdit(trackIds, {
        set, remove,
        cover: cover?.action === 'replace' ? { action: 'replace', mime: cover.mime!, data: new Uint8Array(Buffer.from(cover.data!, 'base64')) }
          : cover?.action === 'remove' ? { action: 'remove' } : undefined,
      });
    },
  );

  // Locks and unlocks songs, in their files (BL-10).
  app.post<{ Body: { trackIds: number[]; locked: boolean } }>(
    '/api/edit/lock',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['trackIds', 'locked'],
          properties: { trackIds: trackIdsSchema, locked: { type: 'boolean' } },
        },
      },
    },
    async (req) => edits.startLock(req.body.trackIds, req.body.locked),
  );

  const renameSchema = {
    body: {
      type: 'object',
      properties: { trackIds: trackIdsSchema, pattern: { type: 'string', minLength: 1, maxLength: 300 } },
      required: ['trackIds', 'pattern'],
    },
  } as const;
  app.post<{ Body: { trackIds: number[]; pattern: string } }>('/api/edit/rename/preview', { schema: renameSchema }, async (req) => ({
    items: await edits.previewRename(req.body.trackIds, req.body.pattern),
  }));
  app.post<{ Body: { trackIds: number[]; pattern: string } }>('/api/edit/rename', { schema: renameSchema }, async (req) =>
    edits.startRename(req.body.trackIds, req.body.pattern),
  );

  app.get('/api/edit/status', async () => edits.getStatus());
  app.get('/api/edit/history', async () => edits.history());
  app.post<{ Params: { id: number } }>('/api/edit/history/:id/undo', { schema: { params: idParam } }, async (req) =>
    edits.startUndo(req.params.id),
  );
}
