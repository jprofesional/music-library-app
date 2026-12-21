// Library folders, scanning and the folder tree of the folder filter.
import type { FastifyInstance } from 'fastify';
import { stat } from 'node:fs/promises';
import { addFolder, listFolders, removeFolder } from '../library.js';
import type { TagFilter } from '../search.js';
import { FILTERS, idParam, untilClosed, type RouteContext } from './context.js';

export function libraryRoutes(app: FastifyInstance, { db, scanner, edits, reads, removal, profileOf }: RouteContext): void {
  app.get('/api/health', async () => ({ ok: true }));

  app.get('/api/folders', async (req) => listFolders(db, profileOf(req)));

  app.post<{ Body: { path: string } }>(
    '/api/folders',
    { schema: { body: { type: 'object', properties: { path: { type: 'string', minLength: 1 } }, required: ['path'] } } },
    async (req, reply) => {
      const ok = await stat(req.body.path).then((s) => s.isDirectory()).catch(() => false);
      if (!ok) return reply.code(400).send({ code: 'FOLDER_NOT_FOUND', error: 'Folder not found or not readable' });
      return addFolder(db, req.body.path, profileOf(req));
    },
  );

  app.delete<{ Params: { id: number } }>('/api/folders/:id', { schema: { params: idParam } }, async (req, reply) => {
    if (scanner.getStatus().state === 'running') return reply.code(409).send({ code: 'SCAN_RUNNING', error: 'A scan is running' });
    if (edits.isRunning()) return reply.code(409).send({ code: 'EDIT_RUNNING', error: 'An edit is running' });
    // Its songs disappear at once; unless another profile still has the folder, they are moved to the library folder
    // that contains it or deleted, in the background (GET /api/folders/removal shows how far).
    if (!removeFolder(db, req.params.id, profileOf(req))) return reply.code(404).send({ code: 'NOT_FOUND', error: 'Folder not found' });
    void removal.start();
    return { ok: true };
  });

  app.get('/api/folders/removal', async () => removal.getStatus());

  app.post<{ Body: { full?: boolean } | undefined }>('/api/scan', async (req, reply) => {
    if (edits.isRunning()) return reply.code(409).send({ code: 'EDIT_RUNNING', error: 'An edit is running' });
    void scanner.start(!!req.body?.full, profileOf(req));
    return scanner.getStatus();
  });

  app.get('/api/scan/status', async () => scanner.getStatus());

  // Folder filter (FR-18): the library folders, the folders inside one, or folders found by name.
  app.get<{ Querystring: { parent?: string; q?: string } }>(
    '/api/folder-tree',
    {
      schema: {
        querystring: {
          type: 'object',
          properties: { parent: { type: 'string', maxLength: 4096 }, q: { type: 'string', maxLength: 200 } },
        },
      },
    },
    async (req, reply) => ({
      folders: req.query.q
        ? await reads.run('findFolders', [req.query.q, 100, null, profileOf(req)], untilClosed(reply))
        : await reads.run('listFolderChildren', [req.query.parent, null, profileOf(req)], untilClosed(reply)),
    }),
  );

  // The same, counting only the songs of a search (its text and other filters, FR-19), when the filter is opened.
  app.post<{ Body: { parent?: string; find?: string; q?: string; filters?: TagFilter[] } }>(
    '/api/folder-tree',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            parent: { type: 'string', maxLength: 4096 },
            find: { type: 'string', maxLength: 200 },
            q: { type: 'string', maxLength: 500 },
            filters: FILTERS,
          },
        },
      },
    },
    async (req, reply) => {
      const { parent, find, q, filters } = req.body ?? {};
      const scope = { q, filters, profile: profileOf(req) };
      return {
        folders: find
          ? await reads.run('findFoldersIn', [find, scope], untilClosed(reply))
          : await reads.run('folderChildrenIn', [parent, scope], untilClosed(reply)),
      };
    },
  );
}
