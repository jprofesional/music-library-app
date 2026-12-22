// Profile data (BL-18, FR-87): where it is, what happens to it when the app is uninstalled, and deleting it now. The
// UI asks for confirmation and counts down before calling the deleting routes.
import type { FastifyInstance, FastifyReply } from 'fastify';
import { deleteAllData, setUninstallChoice, uninstallChoice, UNINSTALL_CHOICES, type UninstallChoice } from '../profile-data.js';
import { deleteProfile } from '../profiles.js';
import type { RouteContext } from './context.js';

const choiceBody = {
  type: 'object',
  additionalProperties: false,
  required: ['onUninstall'],
  properties: { onUninstall: { enum: UNINSTALL_CHOICES } },
} as const;

export function profileDataRoutes(app: FastifyInstance, ctx: RouteContext): void {
  const { db, sessions, adminPassword, scanner, edits, removal, dataFolder } = ctx;

  /** Deleting waits for a scan, an edit or a folder removal to finish. */
  const busy = (reply: FastifyReply) => {
    if (scanner.getStatus().state === 'running') return reply.code(409).send({ code: 'SCAN_RUNNING', error: 'A scan is running' });
    if (edits.isRunning()) return reply.code(409).send({ code: 'EDIT_RUNNING', error: 'An edit is running' });
    if (removal.getStatus().state === 'running') {
      return reply.code(409).send({ code: 'REMOVAL_RUNNING', error: 'A library folder is being removed' });
    }
    return null;
  };

  // A working profile's own data.
  app.get('/api/session/data', async (req) => ({ folder: dataFolder, onUninstall: uninstallChoice(db, ctx.profileOf(req)) }));

  app.put<{ Body: { onUninstall: UninstallChoice } }>('/api/session/data', { schema: { body: choiceBody } }, async (req) => {
    const id = ctx.profileOf(req);
    setUninstallChoice(db, req.body.onUninstall, id);
    return { folder: dataFolder, onUninstall: uninstallChoice(db, id) };
  });

  // "Delete my data now": the profile itself goes, with its settings and playlists; the songs of library folders no
  // other profile has leave the library in the background.
  app.delete('/api/session/profile', async (req, reply) => {
    const id = ctx.profileOf(req);
    const refused = busy(reply);
    if (refused) return refused;
    deleteProfile(db, id);
    sessions.endProfile(id);
    void removal.start();
    return { ok: true };
  });

  // The admin's choice for the whole app, which comes before the profiles' own (FR-87).
  app.get('/api/admin/data', async (req) => {
    ctx.adminOf(req);
    return { folder: dataFolder, onUninstall: uninstallChoice(db) };
  });

  app.put<{ Body: { onUninstall: UninstallChoice } }>('/api/admin/data', { schema: { body: choiceBody } }, async (req) => {
    ctx.adminOf(req);
    setUninstallChoice(db, req.body.onUninstall);
    return { folder: dataFolder, onUninstall: uninstallChoice(db) };
  });

  // "Delete all data now": back to a fresh install, everyone signed out.
  app.post('/api/admin/delete-all', async (req, reply) => {
    ctx.adminOf(req);
    const refused = busy(reply);
    if (refused) return refused;
    deleteAllData(db);
    adminPassword.reset();
    sessions.clear();
    return { ok: true };
  });
}
