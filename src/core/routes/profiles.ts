// Signing in and out, passwords, and the admin profile's management of profiles (BL-18, FR-80 to FR-83).
import type { FastifyInstance, FastifyReply } from 'fastify';
import { getSetting, setSetting } from '../db.js';
import { hashPassword, verifyPassword } from '../passwords.js';
import {
  activeWorkingProfile, automaticProfile, AVATAR_PATTERN, createProfile, deleteProfile, listProfiles, profilePasswordHash,
  setProfilePasswordHash, updateProfile, type Profile,
} from '../profiles.js';
import { sessionToken, type Session } from '../sessions.js';
import { idParam, type RouteContext } from './context.js';

/** What the profile picker shows of a working profile. */
const pickerEntry = (p: Profile) => ({ id: p.id, name: p.name, avatar: p.avatar, hasPassword: p.hasPassword, active: p.active });

const PASSWORD = { type: 'string', minLength: 1, maxLength: 200 } as const;
const NAME = { type: 'string', minLength: 1, maxLength: 60, pattern: '\\S' } as const;
const AVATAR = { type: 'string', pattern: AVATAR_PATTERN } as const;

/**
 * The language of the profile picker and sign-in screens, chosen by the admin (FR-81): 'last' (the last profile that
 * signed in, the default) or a language code.
 */
export const pickerLanguage = (db: RouteContext['db']) => getSetting<string>(db, 'pickerLanguage', 'last');

/** The last working profile that signed in on this computer: the windows and the picker use its colors at start-up. */
export const lastProfile = (db: RouteContext['db']) => getSetting<number | null>(db, 'lastProfile', null);

export function profileRoutes(app: FastifyInstance, ctx: RouteContext): void {
  const { db, sessions, adminPassword, scanner, edits, removal } = ctx;
  const notFound = (reply: FastifyReply) => reply.code(404).send({ code: 'NOT_FOUND', error: 'No such profile' });
  const wrongPassword = (reply: FastifyReply) => reply.code(401).send({ code: 'WRONG_PASSWORD', error: 'Wrong password' });

  // The profile picker: the working profiles, and the one signed in automatically when there is only one, without a
  // password (FR-83). Shown before anyone signs in.
  app.get('/api/profiles', async () => ({
    profiles: listProfiles(db).filter((p) => p.kind === 'working').map(pickerEntry),
    automatic: automaticProfile(db),
  }));

  // Who this request's session belongs to.
  app.get('/api/session', async (req) => {
    const session = sessions.get(sessionToken(req));
    if (session?.kind === 'admin') return { kind: 'admin', mustChangePassword: session.mustChangePassword };
    if (session?.kind === 'working') {
      const profile = activeWorkingProfile(db, session.profileId);
      if (profile) return { kind: 'working', profile: pickerEntry(profile) };
    }
    return { kind: null };
  });

  // Signing in, to a working profile or to the admin profile. A working profile's library is scanned for changes as
  // it signs in (only its own folders, FR-84).
  app.post<{ Body: { profileId?: number; admin?: boolean; password?: string } }>(
    '/api/session',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          properties: { profileId: { type: 'integer' }, admin: { type: 'boolean' }, password: { type: 'string', maxLength: 200 } },
        },
      },
    },
    async (req, reply) => {
      const { profileId, admin, password } = req.body ?? {};
      let session: Session;
      if (admin) {
        if (!(await adminPassword.verify(password ?? ''))) return wrongPassword(reply);
        session = { kind: 'admin', mustChangePassword: adminPassword.isDefault() };
      } else {
        const profile = profileId === undefined ? null : activeWorkingProfile(db, profileId);
        if (!profile) return reply.code(404).send({ code: 'NOT_FOUND', error: 'No such active profile' });
        const hash = profilePasswordHash(db, profile.id);
        if (hash !== null && !(await verifyPassword(password ?? '', hash))) return wrongPassword(reply);
        session = { kind: 'working', profileId: profile.id };
        setSetting(db, 'lastProfile', profile.id);
        if (!edits.isRunning()) void scanner.start(false, profile.id);
      }
      return { token: sessions.create(session), ...session };
    },
  );

  // The signed-in working profile's own name and avatar (the admin can change them too).
  app.patch<{ Body: { name?: string; avatar?: string } }>(
    '/api/session/profile',
    { schema: { body: { type: 'object', additionalProperties: false, properties: { name: NAME, avatar: AVATAR } } } },
    async (req) => {
      const id = ctx.profileOf(req);
      updateProfile(db, id, req.body ?? {});
      return pickerEntry(activeWorkingProfile(db, id)!);
    },
  );

  app.delete('/api/session', async (req) => {
    sessions.delete(sessionToken(req));
    return { ok: true };
  });

  // A profile's own password: a working profile can set, change or remove it (null); the admin can change its own, which
  // the default one requires before anything else. The current password is asked for, but not right after signing in
  // with the default admin password.
  app.put<{ Body: { current?: string; password: string | null } }>(
    '/api/session/password',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['password'],
          properties: { current: { type: 'string', maxLength: 200 }, password: { anyOf: [PASSWORD, { type: 'null' }] } },
        },
      },
    },
    async (req, reply) => {
      const token = sessionToken(req);
      const session = sessions.get(token);
      const { current, password } = req.body;
      if (session?.kind === 'admin') {
        if (!password) return reply.code(400).send({ code: 'PASSWORD_REQUIRED', error: 'The admin profile needs a password' });
        if (!session.mustChangePassword && !(await adminPassword.verify(current ?? ''))) return wrongPassword(reply);
        if (await adminPassword.verify(password)) {
          return reply.code(400).send({ code: 'SAME_PASSWORD', error: 'Choose a different password' });
        }
        await adminPassword.set(password);
        sessions.update(token!, { kind: 'admin', mustChangePassword: false });
        return { ok: true };
      }
      const profileId = ctx.profileOf(req);
      const hash = profilePasswordHash(db, profileId);
      if (hash !== null && !(await verifyPassword(current ?? '', hash))) return wrongPassword(reply);
      setProfilePasswordHash(db, profileId, password ? await hashPassword(password) : null);
      return { ok: true };
    },
  );

  // --- The admin profile (FR-81): managing the working profiles and this computer's settings ----------------------
  app.get('/api/admin/profiles', async (req) => {
    ctx.adminOf(req);
    return listProfiles(db);
  });

  app.post<{ Body: { name: string; avatar?: string; password?: string | null } }>(
    '/api/admin/profiles',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['name'],
          properties: { name: NAME, avatar: AVATAR, password: { anyOf: [PASSWORD, { type: 'null' }] } },
        },
      },
    },
    async (req) => {
      ctx.adminOf(req);
      const profile = createProfile(db, req.body.name.trim());
      if (req.body.avatar) updateProfile(db, profile.id, { avatar: req.body.avatar });
      if (req.body.password) setProfilePasswordHash(db, profile.id, await hashPassword(req.body.password));
      return listProfiles(db).find((p) => p.id === profile.id);
    },
  );

  // Renaming, a new avatar, deactivating or reactivating a working profile. A deactivated profile keeps everything but
  // can't sign in; whoever is using it is signed out.
  app.patch<{ Params: { id: number }; Body: { name?: string; avatar?: string; active?: boolean } }>(
    '/api/admin/profiles/:id',
    {
      schema: {
        params: idParam,
        body: { type: 'object', additionalProperties: false, properties: { name: NAME, avatar: AVATAR, active: { type: 'boolean' } } },
      },
    },
    async (req, reply) => {
      ctx.adminOf(req);
      if (!updateProfile(db, req.params.id, req.body ?? {})) return notFound(reply);
      if (req.body?.active === false) sessions.endProfile(req.params.id);
      return listProfiles(db).find((p) => p.id === req.params.id);
    },
  );

  // A forgotten password: the admin sets a new one, or removes it (null). Whoever is using the profile is signed out.
  app.put<{ Params: { id: number }; Body: { password: string | null } }>(
    '/api/admin/profiles/:id/password',
    {
      schema: {
        params: idParam,
        body: { type: 'object', additionalProperties: false, required: ['password'], properties: { password: { anyOf: [PASSWORD, { type: 'null' }] } } },
      },
    },
    async (req, reply) => {
      ctx.adminOf(req);
      if (!listProfiles(db).some((p) => p.id === req.params.id && p.kind === 'working')) return notFound(reply);
      setProfilePasswordHash(db, req.params.id, req.body.password ? await hashPassword(req.body.password) : null);
      sessions.endProfile(req.params.id);
      return { ok: true };
    },
  );

  // Deleting a working profile and its data (FR-86); the songs of library folders no other profile has leave the library
  // in the background. The music files are never touched.
  app.delete<{ Params: { id: number } }>('/api/admin/profiles/:id', { schema: { params: idParam } }, async (req, reply) => {
    ctx.adminOf(req);
    if (scanner.getStatus().state === 'running') return reply.code(409).send({ code: 'SCAN_RUNNING', error: 'A scan is running' });
    if (edits.isRunning()) return reply.code(409).send({ code: 'EDIT_RUNNING', error: 'An edit is running' });
    if (!deleteProfile(db, req.params.id)) return notFound(reply);
    sessions.endProfile(req.params.id);
    void removal.start();
    return { ok: true };
  });

  // This computer's settings: automatic updates (also in each profile's Settings) and the picker's language.
  app.get('/api/admin/settings', async (req) => {
    ctx.adminOf(req);
    return { autoUpdate: getSetting(db, 'autoUpdate', true), pickerLanguage: pickerLanguage(db) };
  });

  app.put<{ Body: { autoUpdate?: boolean; pickerLanguage?: string } }>(
    '/api/admin/settings',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            autoUpdate: { type: 'boolean' },
            pickerLanguage: { type: 'string', pattern: '^(last|[a-z]{2,3}(-[A-Za-z0-9]{2,8})*)$' },
          },
        },
      },
    },
    async (req) => {
      ctx.adminOf(req);
      if (req.body?.autoUpdate !== undefined) setSetting(db, 'autoUpdate', req.body.autoUpdate);
      if (req.body?.pickerLanguage !== undefined) setSetting(db, 'pickerLanguage', req.body.pickerLanguage);
      return { autoUpdate: getSetting(db, 'autoUpdate', true), pickerLanguage: pickerLanguage(db) };
    },
  );
}
