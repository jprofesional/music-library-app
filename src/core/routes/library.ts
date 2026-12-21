// Library folders, scanning and the folder tree of the folder filter.
import type { FastifyInstance } from 'fastify';
import { stat } from 'node:fs/promises';
import { addFolder, listFolders, removeFolder } from '../library.js';
import { idParam, untilClosed, type RouteContext } from './context.js';

export function libraryRoutes(app: FastifyInstance, { db, scanner, edits, reads, removal }: RouteContext): void {
  app.get('/api/health', async () => ({ ok: true }));

  app.get('/api/folders', async () => listFolders(db));

  app.post<{ Body: { path: string } }>(
    '/api/folders',
    { schema: { body: { type: 'object', properties: { path: { type: 'string', minLength: 1 } }, required: ['path'] } } },
    async (req, reply) => {
      const ok = await stat(req.body.path).then((s) => s.isDirectory()).catch(() => false);
      if (!ok) return reply.code(400).send({ code: 'FOLDER_NOT_FOUND', error: 'Folder not found or not readable' });
      return addFolder(db, req.body.path);
    },
  );

  app.delete<{ Params: { id: number } }>('/api/folders/:id', { schema: { params: idParam } }, async (req, reply) => {
    if (scanner.getStatus().state === 'running') return reply.code(409).send({ code: 'SCAN_RUNNING', error: 'A scan is running' });
    if (edits.isRunning()) return reply.code(409).send({ code: 'EDIT_RUNNING', error: 'An edit is running' });
    // Its songs disappear at once; they are deleted in the background (GET /api/folders/removal shows how far).
    if (!removeFolder(db, req.params.id)) return reply.code(404).send({ code: 'NOT_FOUND', error: 'Folder not found' });
    void removal.start();
    return { ok: true };
  });

  app.get('/api/folders/removal', async () => removal.getStatus());

  app.post<{ Body: { full?: boolean } | undefined }>('/api/scan', async (req, reply) => {
    if (edits.isRunning()) return reply.code(409).send({ code: 'EDIT_RUNNING', error: 'An edit is running' });
    void scanner.start(!!req.body?.full);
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
        ? await reads.run('findFolders', [req.query.q], untilClosed(reply))
        : await reads.run('listFolderChildren', [req.query.parent], untilClosed(reply)),
    }),
  );
}
