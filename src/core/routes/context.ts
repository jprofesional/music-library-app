// What the route modules share: the services they use and the JSON schemas several of them need.
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { DB } from '../db.js';
import type { EditService } from '../edits.js';
import type { FolderRemoval } from '../folder-removal.js';
import type { AdminPassword } from '../passwords.js';
import type { Sessions } from '../sessions.js';
import type { LookupService } from '../lookup.js';
import type { ReadPool } from '../read-pool.js';
import { MBID } from '../musicbrainz.js';
import type { Scanner } from '../scanner.js';
import { SONG_SORT_KEYS, TAG_COLUMN_PREFIX } from '../search.js';

export interface RouteContext {
  db: DB;
  scanner: Scanner;
  edits: EditService;
  lookup: LookupService;
  /** The slow reads (searches, filter values), run in worker threads. */
  reads: ReadPool;
  /** Deletes the songs of removed library folders in the background. */
  removal: FolderRemoval;
  /** Who is signed in, by session token (BL-18). */
  sessions: Sessions;
  /** The admin profile's password, kept in a file of its own. */
  adminPassword: AdminPassword;
  /** The folder with the library database and the app's data, shown in Settings (null for an in-memory database). */
  dataFolder: string | null;
  /**
   * The working profile a request acts for (BL-18): its session's, or else the automatic one (the only profile, without
   * a password). Without either, the request is refused with NO_PROFILE.
   */
  profileOf: (req: FastifyRequest) => number;
  /**
   * Checks that a request comes from the admin profile (refused with ADMIN_ONLY otherwise, or CHANGE_PASSWORD while the
   * default admin password hasn't been changed).
   */
  adminOf: (req: FastifyRequest) => void;
}

/**
 * A signal that fires when the client stops waiting for this response (e.g. the UI moved on to a newer search), so
 * the read behind it can be dropped.
 */
export function untilClosed(reply: FastifyReply): AbortSignal {
  const controller = new AbortController();
  reply.raw.once('close', () => {
    if (!reply.raw.writableFinished) controller.abort();
  });
  return controller.signal;
}

export const idParam = { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] } as const;
export const SORT_BY = { enum: ['count', 'name'] } as const;
export const SORT_DIR = { enum: ['asc', 'desc'] } as const;
// A song-list column: a built-in id, or "tag:" and any tag key.
export const SONG_COLUMN_ID = {
  type: 'string',
  maxLength: 204,
  pattern: `^(${SONG_SORT_KEYS.join('|')}|${TAG_COLUMN_PREFIX}.+)$`,
} as const;
export const SONG_SORT = {
  type: 'object',
  additionalProperties: false,
  required: ['key', 'dir'],
  properties: { key: SONG_COLUMN_ID, dir: SORT_DIR },
} as const;
export const SOURCE_ID = { type: 'string', pattern: '^[a-z0-9-]{1,40}$' } as const;
// Release ids are kept to MusicBrainz ids for now; a new source with other ids widens this.
export const RELEASE_ID = { type: 'string', pattern: MBID.source } as const;
/** Most columns the song list can have (BL-5). */
export const MAX_SONG_COLUMNS = 40;

/** The filters of a search (search.ts TagFilter), as the search routes and the folder tree accept them. */
export const FILTERS = {
  type: 'array',
  maxItems: 50,
  items: {
    type: 'object',
    properties: {
      key: { type: 'string' },
      values: { type: 'array', items: { type: 'string' }, maxItems: 500 },
      blank: { type: 'boolean' },
      subfolders: { type: 'boolean' },
      min: { type: 'number' },
      max: { type: 'number' },
      exclude: { type: 'array', items: { type: 'string' }, maxItems: 500 },
      excludeBlank: { type: 'boolean' },
      excludeRange: { type: 'boolean' },
    },
    required: ['key'],
  },
} as const;

