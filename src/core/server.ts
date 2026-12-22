// The core's HTTP API: security checks, then the routes of each area (src/core/routes/), then the UI's files.
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import type { DB } from './db.js';
import { EditRequestError, EditService } from './edits.js';
import { FolderRemoval } from './folder-removal.js';
import { LookupError, LookupService } from './lookup.js';
import { musicBrainz } from './musicbrainz.js';
import { AdminPassword } from './passwords.js';
import { activeWorkingProfile, automaticProfile } from './profiles.js';
import { sessionToken, Sessions } from './sessions.js';
import { ReadAbortedError, ReadPool } from './read-pool.js';
import { Scanner } from './scanner.js';
import type { RouteContext } from './routes/context.js';
import { editRoutes } from './routes/edits.js';
import { libraryRoutes } from './routes/library.js';
import { lookupRoutes } from './routes/lookup.js';
import { playlistRoutes } from './routes/playlists.js';
import { profileDataRoutes } from './routes/profile-data.js';
import { profileRoutes } from './routes/profiles.js';
import { searchRoutes } from './routes/search.js';
import { settingsRoutes } from './routes/settings.js';
import { trackRoutes } from './routes/tracks.js';

export type { UiSettings } from './routes/settings.js';

export interface AppOptions {
  db: DB;
  /** The database file. When given, searches run in worker threads with their own connections (read-pool.ts). */
  dbPath?: string;
  /** How many read workers (default 2). */
  readWorkers?: number;
  /** Directory with the built UI (index.html). Optional in tests. */
  uiDir?: string;
  /** When set, every /api request must carry this token (header x-mla-token or ?token=). */
  token?: string;
  /**
   * When set, requests whose Host header names any other host are rejected (DNS-rebinding protection). Host names only,
   * any port: e.g. `['127.0.0.1', 'localhost', '[::1]']`.
   */
  allowedHosts?: string[];
  logger?: boolean;
  /** Turns metadata editing off (FR-48), e.g. for read-only shared folders. */
  readOnly?: boolean;
  /** App version, sent to online tag sources to identify the app. */
  version?: string;
  /** Online tag sources (FR-55). Default: MusicBrainz. Tests pass their own. */
  lookup?: LookupService;
  /**
   * The file that keeps the admin profile's password (BL-18); deleting it resets the password to the default. Without
   * one, it is kept in memory (tests).
   */
  adminPasswordFile?: string;
}

const LOOKUP_ERROR_STATUS: Record<LookupError['code'], number> = {
  LOOKUP_OFF: 403, LOOKUP_UNKNOWN_SOURCE: 400, LOOKUP_NOT_FOUND: 404, LOOKUP_UNAVAILABLE: 503, LOOKUP_FAILED: 502,
};

/** The host name of a Host header, without the port: `127.0.0.1:4610` → `127.0.0.1`, `[::1]:4610` → `[::1]`. */
export function hostName(host: string | undefined): string {
  const h = (host ?? '').toLowerCase();
  if (h.startsWith('[')) return h.slice(0, h.indexOf(']') + 1);
  const colon = h.indexOf(':');
  return colon === -1 ? h : h.slice(0, colon);
}

/** A request that needs a working profile, when none is signed in. */
class NoProfileError extends Error {
  constructor() {
    super('No profile is signed in');
  }
}

/** A request only the admin profile may make (ADMIN_ONLY), or one made before changing the default password. */
class AdminOnlyError extends Error {
  constructor(readonly code: 'ADMIN_ONLY' | 'CHANGE_PASSWORD') {
    super(code === 'ADMIN_ONLY' ? 'Only the admin profile can do this' : 'Change the admin password first');
  }
}

export function createApp(opts: AppOptions): { app: FastifyInstance; scanner: Scanner; edits: EditService } {
  const { db } = opts;
  const reads = new ReadPool(db, opts.dbPath, opts.readWorkers ?? 2);
  const scanner = new Scanner(db, reads);
  const edits = new EditService(db, scanner, { readOnly: opts.readOnly });
  const lookup = opts.lookup ?? new LookupService([musicBrainz({ version: opts.version ?? 'dev' })]);
  // Folders removed earlier whose songs were not all deleted yet (the app was closed meanwhile) carry on now.
  const removal = new FolderRemoval(db, () => scanner.isRunning());
  void removal.start();
  const app = Fastify({ logger: opts.logger ?? false });
  app.addHook('onClose', async () => {
    await removal.stop();
    await reads.close();
  });

  // --- Security: local-only access for the desktop app -------------------------------------------
  app.addHook('onRequest', async (req, reply) => {
    if (opts.allowedHosts && !opts.allowedHosts.includes(hostName(req.headers.host))) {
      return reply.code(403).send({ code: 'FORBIDDEN_HOST', error: 'Forbidden host' });
    }
    if (opts.token && req.url.startsWith('/api/')) {
      const given = (req.headers['x-mla-token'] as string | undefined) ?? (req.query as Record<string, string>)?.token ?? '';
      const a = Buffer.from(given);
      const b = Buffer.from(opts.token);
      if (a.length !== b.length || !timingSafeEqual(a, b)) return reply.code(401).send({ code: 'UNAUTHORIZED', error: 'Unauthorized' });
    }
  });

  // Content Security Policy for the UI (set here rather than in index.html so the Vite dev server still works).
  app.addHook('onSend', async (_req, reply) => {
    reply.header(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data: blob:; media-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'; frame-ancestors 'none'",
    );
    reply.header('X-Content-Type-Options', 'nosniff');
  });

  // --- Errors from editing and online lookup, as status codes the UI translates ------------------
  const EDIT_ERROR_STATUS: Record<EditRequestError['code'], number> = {
    READ_ONLY: 403, SCAN_RUNNING: 409, EDIT_RUNNING: 409, TOO_MANY: 400, INVALID_PATTERN: 400, NOT_FOUND: 404,
    ALREADY_UNDONE: 409,
  };
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof NoProfileError) return reply.code(401).send({ code: 'NO_PROFILE', error: err.message });
    if (err instanceof AdminOnlyError) return reply.code(403).send({ code: err.code, error: err.message });
    // The client stopped waiting (a newer search replaced this one): nobody reads this answer.
    if (err instanceof ReadAbortedError) return reply.code(499).send({ code: 'ABORTED', error: err.message });
    if (err instanceof EditRequestError) {
      return reply.code(EDIT_ERROR_STATUS[err.code]).send({ code: err.code, error: err.message, reason: err.reason });
    }
    if (err instanceof LookupError) return reply.code(LOOKUP_ERROR_STATUS[err.code]).send({ code: err.code, error: err.message });
    return reply.send(err);
  });

  // --- Routes, by area -----------------------------------------------------------------------------
  // Who each request acts for (BL-18): the working profile of its session, or else the only profile without a password.
  const sessions = new Sessions();
  const adminPassword = new AdminPassword(opts.adminPasswordFile);
  const profileOf = (req: FastifyRequest) => {
    const session = sessions.get(sessionToken(req));
    if (session?.kind === 'working' && activeWorkingProfile(db, session.profileId)) return session.profileId;
    const id = session ? null : automaticProfile(db);
    if (id === null) throw new NoProfileError();
    return id;
  };
  const adminOf = (req: FastifyRequest) => {
    const session = sessions.get(sessionToken(req));
    if (session?.kind !== 'admin') throw new AdminOnlyError('ADMIN_ONLY');
    if (session.mustChangePassword) throw new AdminOnlyError('CHANGE_PASSWORD');
  };
  const dataFolder = opts.dbPath && opts.dbPath !== ':memory:' ? dirname(resolve(opts.dbPath)) : null;
  const ctx: RouteContext = { db, scanner, edits, lookup, reads, removal, sessions, adminPassword, dataFolder, profileOf, adminOf };
  libraryRoutes(app, ctx);
  searchRoutes(app, ctx);
  settingsRoutes(app, ctx);
  trackRoutes(app, ctx);
  playlistRoutes(app, ctx);
  profileRoutes(app, ctx);
  profileDataRoutes(app, ctx);
  editRoutes(app, ctx);
  lookupRoutes(app, ctx);

  // --- UI ----------------------------------------------------------------------------------------
  if (opts.uiDir && existsSync(opts.uiDir)) {
    app.register(fastifyStatic, { root: opts.uiDir, prefix: '/' });
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/api/')) return reply.sendFile('index.html');
      return reply.code(404).send({ code: 'NOT_FOUND', error: 'Not found' });
    });
  }

  return { app, scanner, edits };
}
