import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { createReadStream, existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { getSetting, setSetting, type DB } from './db.js';
import { addFolder, listFolders, removeFolder } from './library.js';
import { findFolders, listFolderChildren } from './folders.js';
import { readCover } from './metadata.js';
import {
  addToPlaylist, createPlaylist, deletePlaylist, getPlaylist, listPlaylists, removeFromPlaylist, renamePlaylist,
  reorderPlaylist,
} from './playlists.js';
import { EditRequestError, EditService, MAX_FILES_PER_EDIT } from './edits.js';
import { LookupError, LookupService, type CoverImage, type LookupSong } from './lookup.js';
import { MBID, musicBrainz } from './musicbrainz.js';
import { Scanner } from './scanner.js';
import {
  blankCount, getAlbum, getFilterKeys, searchCounts, searchTrackIds, SONG_SORT_KEYS, TAG_COLUMN_PREFIX, trackTagValues, getTrack, listTagKeys, numericRange, search, tagValues, type SearchRequest,
  type SearchScope, type SortDir, type ValueSort,
} from './search.js';

export interface AppOptions {
  db: DB;
  /** Directory with the built UI (index.html). Optional in tests. */
  uiDir?: string;
  /** When set, every /api request must carry this token (header x-mla-token or ?token=). */
  token?: string;
  /** When set, requests with any other Host header are rejected (DNS-rebinding protection). */
  allowedHosts?: string[];
  logger?: boolean;
  /** Turns metadata editing off (FR-48), e.g. for read-only shared folders. */
  readOnly?: boolean;
  /** App version, sent to online tag sources to identify the app. */
  version?: string;
  /** Online tag sources (FR-55). Default: MusicBrainz. Tests pass their own. */
  lookup?: LookupService;
}

export interface UiSettings {
  /** BCP 47 language code (e.g. "en", "es") or "system" to follow the operating system. */
  language: string;
  volume: number;
  /** Desktop app: check GitHub Releases for new versions at startup. */
  autoUpdate: boolean;
  /** Last pattern used to rename files from tags. */
  renamePattern: string;
  /** How filter values are sorted unless the user picked something else in that filter. */
  filterSort: { by: ValueSort; countDir: SortDir; nameDir: SortDir };
  /** Sort chosen inside each filter, by tag key. */
  filterSortByKey: Record<string, { by: ValueSort; dir: SortDir }>;
  /** Tags shown on the tag editor's first tab, in this order (TagLib names). */
  editorFields: string[];
  /** Color scheme (FR-60): "system", "light", "dark", "hc-dark", "hc-light" or "custom". */
  colorScheme: 'system' | 'light' | 'dark' | 'hc-dark' | 'hc-light' | 'custom';
  /** Colors of the Custom scheme (FR-63), null until it is first chosen. */
  customColors: { background: string; sections: string; borders: string } | null;
  /** Accent color (FR-61): a preset name or a "#rrggbb" color. */
  accent: string;
  /** Online tag lookup (FR-56): off until the user turns it on. */
  onlineLookup: boolean;
  /** Song list columns in order (BL-5): built-in ids or "tag:<key>"; width in pixels, or null for automatic. */
  songColumns: { id: string; width: number | null }[];
  /** Song order chosen by clicking a column header. */
  songSort: { key: string; dir: SortDir };
  /** Order of the Albums section on the search page. */
  albumSort: 'artist' | 'album' | 'year' | 'recent';
}

export const DEFAULT_SONG_COLUMNS: UiSettings['songColumns'] = ['title', 'artist', 'album', 'year', 'time'].map((id) => ({ id, width: null }));
const MAX_SONG_COLUMNS = 40;

export const DEFAULT_EDITOR_FIELDS = ['TITLE', 'ALBUM', 'ARTIST', 'GENRE', 'DATE', 'TRACKNUMBER', 'MOOD', 'BPM'];

const DEFAULT_UI_SETTINGS: UiSettings = {
  language: 'system',
  volume: 1,
  autoUpdate: true,
  renamePattern: '{albumartist}/{album}/{track:2} - {title}',
  filterSort: { by: 'count', countDir: 'desc', nameDir: 'asc' },
  filterSortByKey: {},
  editorFields: DEFAULT_EDITOR_FIELDS,
  colorScheme: 'system',
  accent: 'blue',
  customColors: null,
  onlineLookup: false,
  songColumns: DEFAULT_SONG_COLUMNS,
  songSort: { key: 'artist', dir: 'asc' },
  albumSort: 'artist',
};

function getUiSettings(db: DB): UiSettings {
  return { ...DEFAULT_UI_SETTINGS, ...getSetting<Partial<UiSettings>>(db, 'ui', {}) };
}

const MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.m4a': 'audio/mp4', '.mp4': 'audio/mp4', '.aac': 'audio/aac',
  '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav', '.aiff': 'audio/aiff',
  '.aif': 'audio/aiff', '.wma': 'audio/x-ms-wma',
};

const SORT_BY = { enum: ['count', 'name'] } as const;
const SORT_DIR = { enum: ['asc', 'desc'] } as const;
const HEX_COLOR = { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' } as const;
// A song-list column: a built-in id, or "tag:" and any tag key.
const SONG_COLUMN_ID = {
  type: 'string',
  maxLength: 204,
  pattern: `^(${SONG_SORT_KEYS.join('|')}|${TAG_COLUMN_PREFIX}.+)$`,
} as const;
const SONG_SORT = {
  type: 'object',
  additionalProperties: false,
  required: ['key', 'dir'],
  properties: { key: SONG_COLUMN_ID, dir: SORT_DIR },
} as const;
const SOURCE_ID = { type: 'string', pattern: '^[a-z0-9-]{1,40}$' } as const;
// Release ids are kept to MusicBrainz ids for now; a new source with other ids widens this.
const RELEASE_ID = { type: 'string', pattern: MBID.source } as const;
const LOOKUP_ERROR_STATUS: Record<LookupError['code'], number> = {
  LOOKUP_OFF: 403, LOOKUP_UNKNOWN_SOURCE: 400, LOOKUP_NOT_FOUND: 404, LOOKUP_UNAVAILABLE: 503, LOOKUP_FAILED: 502,
};
const idParam = { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] } as const;

export function createApp(opts: AppOptions): { app: FastifyInstance; scanner: Scanner; edits: EditService } {
  const { db } = opts;
  const scanner = new Scanner(db);
  const edits = new EditService(db, scanner, { readOnly: opts.readOnly });
  const lookup = opts.lookup ?? new LookupService([musicBrainz({ version: opts.version ?? 'dev' })]);
  const app = Fastify({ logger: opts.logger ?? false });

  // --- Security: local-only access for the desktop app -------------------------------------------
  app.addHook('onRequest', async (req, reply) => {
    if (opts.allowedHosts && !opts.allowedHosts.includes(req.headers.host ?? '')) {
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

  // --- Library folders and scanning ------------------------------------------------------------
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
    removeFolder(db, req.params.id);
    return { ok: true };
  });

  app.post<{ Body: { full?: boolean } | undefined }>('/api/scan', async (req, reply) => {
    if (edits.isRunning()) return reply.code(409).send({ code: 'EDIT_RUNNING', error: 'An edit is running' });
    void scanner.start(!!req.body?.full);
    return scanner.getStatus();
  });

  app.get('/api/scan/status', async () => scanner.getStatus());

  // --- Search ---------------------------------------------------------------------------------
  const searchBody = {
    type: 'object',
    properties: {
      q: { type: 'string', maxLength: 500 },
      types: { type: 'array', items: { enum: ['song', 'album'] } },
      sort: { enum: ['artist', 'title', 'album', 'year', 'recent'] },
      songSort: SONG_SORT,
      limit: { type: 'integer', minimum: 1, maximum: 500 },
      offset: { type: 'integer', minimum: 0 },
      counts: { type: 'boolean' },
      filters: {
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
          },
          required: ['key'],
        },
      },
    },
  } as const;
  app.post<{ Body: SearchRequest }>('/api/search', { schema: { body: searchBody } }, async (req) => search(db, req.body ?? {}));

  // Number of matching songs and albums, asked for after the first page (search with counts: false).
  app.post<{ Body: SearchRequest }>('/api/search/counts', { schema: { body: searchBody } }, async (req) =>
    searchCounts(db, req.body ?? {}),
  );

  // Values of any tags for the songs shown in the song list (tag columns, BL-5).
  app.post<{ Body: { ids: number[]; keys: string[] } }>(
    '/api/tracks/tag-values',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['ids', 'keys'],
          properties: {
            ids: { type: 'array', maxItems: 1000, items: { type: 'integer' } },
            keys: { type: 'array', maxItems: MAX_SONG_COLUMNS, items: { type: 'string', minLength: 1, maxLength: 200 } },
          },
        },
      },
    },
    async (req) => ({ values: trackTagValues(db, req.body.ids, req.body.keys) }),
  );

  // Ids of every matching song (up to the edit limit), to open search results in the table editor.
  app.post<{ Body: SearchRequest }>('/api/search/ids', { schema: { body: searchBody } }, async (req) =>
    searchTrackIds(db, req.body ?? {}, MAX_FILES_PER_EDIT),
  );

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
    async (req) => ({
      folders: req.query.q ? findFolders(db, req.query.q) : listFolderChildren(db, req.query.parent),
    }),
  );

  app.get('/api/tags', async () => ({ keys: listTagKeys(db), filterKeys: getFilterKeys(db) }));

  app.get<{ Params: { key: string }; Querystring: { prefix?: string; limit?: number; sort?: ValueSort; dir?: SortDir } }>(
    '/api/tags/:key/values',
    {
      schema: {
        querystring: {
          type: 'object',
          properties: {
            prefix: { type: 'string', maxLength: 200 },
            limit: { type: 'integer', minimum: 1, maximum: 1000 },
            sort: { enum: ['count', 'name'] },
            dir: { enum: ['asc', 'desc'] },
          },
        },
      },
    },
    async (req) => ({
      values: tagValues(db, req.params.key, req.query.prefix ?? '', req.query.limit ?? 100, req.query.sort, req.query.dir),
      blank: blankCount(db, req.params.key),
      range: numericRange(db, req.params.key),
    }),
  );

  // The same within a search (its text and other filters), for a filter that is opened. The Blank count comes in its
  // own request, so the values show first.
  const scopedBody = {
    type: 'object',
    additionalProperties: false,
    properties: {
      q: searchBody.properties.q,
      filters: searchBody.properties.filters,
      prefix: { type: 'string', maxLength: 200 },
      limit: { type: 'integer', minimum: 1, maximum: 1000 },
      sort: { enum: ['count', 'name'] },
      dir: { enum: ['asc', 'desc'] },
    },
  } as const;
  type ScopedBody = SearchScope & { prefix?: string; limit?: number; sort?: ValueSort; dir?: SortDir };
  app.post<{ Params: { key: string }; Body: ScopedBody }>('/api/tags/:key/values', { schema: { body: scopedBody } }, async (req) => {
    const { prefix, limit, sort, dir, q, filters } = req.body ?? {};
    return {
      values: tagValues(db, req.params.key, prefix ?? '', limit ?? 100, sort, dir, { q, filters }),
      range: numericRange(db, req.params.key),
    };
  });
  app.post<{ Params: { key: string }; Body: ScopedBody }>('/api/tags/:key/blank', { schema: { body: scopedBody } }, async (req) => ({
    blank: blankCount(db, req.params.key, { q: req.body?.q, filters: req.body?.filters }),
  }));

  app.put<{ Body: { filterKeys: string[] } }>(
    '/api/settings/filters',
    {
      schema: {
        body: {
          type: 'object',
          properties: { filterKeys: { type: 'array', items: { type: 'string' }, maxItems: 100 } },
          required: ['filterKeys'],
        },
      },
    },
    async (req) => {
      setSetting(db, 'filterKeys', req.body.filterKeys);
      return { filterKeys: req.body.filterKeys };
    },
  );

  // UI preferences (language, volume, automatic updates, colors). Stored in the database because the desktop app's web origin
  // (random port) changes on every launch, so browser storage would not persist.
  app.get('/api/settings/ui', async () => getUiSettings(db));

  app.put<{ Body: Partial<UiSettings> }>(
    '/api/settings/ui',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            language: { type: 'string', pattern: '^(system|[a-z]{2,3}(-[A-Za-z0-9]{2,8})*)$' },
            volume: { type: 'number', minimum: 0, maximum: 1 },
            autoUpdate: { type: 'boolean' },
            renamePattern: { type: 'string', minLength: 1, maxLength: 300 },
            filterSort: {
              type: 'object',
              additionalProperties: false,
              required: ['by', 'countDir', 'nameDir'],
              properties: { by: SORT_BY, countDir: SORT_DIR, nameDir: SORT_DIR },
            },
            filterSortByKey: {
              type: 'object',
              maxProperties: 500,
              additionalProperties: {
                type: 'object',
                additionalProperties: false,
                required: ['by', 'dir'],
                properties: { by: SORT_BY, dir: SORT_DIR },
              },
            },
            editorFields: {
              type: 'array',
              maxItems: 100,
              uniqueItems: true,
              items: { type: 'string', pattern: '^[A-Z0-9_.:-](?:[A-Z0-9 _.:-]{0,62}[A-Z0-9_.:-])?$' },
            },
            colorScheme: { enum: ['system', 'light', 'dark', 'hc-dark', 'hc-light', 'custom'] },
            customColors: {
              type: ['object', 'null'],
              additionalProperties: false,
              required: ['background', 'sections', 'borders'],
              properties: { background: HEX_COLOR, sections: HEX_COLOR, borders: HEX_COLOR },
            },
            accent: { type: 'string', pattern: '^(#[0-9a-fA-F]{6}|[a-z]{1,20})$' },
            onlineLookup: { type: 'boolean' },
            songColumns: {
              type: 'array',
              minItems: 1,
              maxItems: MAX_SONG_COLUMNS,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['id', 'width'],
                properties: { id: SONG_COLUMN_ID, width: { type: ['integer', 'null'], minimum: 40, maximum: 2000 } },
              },
            },
            songSort: SONG_SORT,
            albumSort: { enum: ['artist', 'album', 'year', 'recent'] },
          },
        },
      },
    },
    async (req) => {
      const next = { ...getUiSettings(db), ...req.body };
      setSetting(db, 'ui', next);
      return next;
    },
  );

  // --- Tracks and albums ------------------------------------------------------------------------
  app.get<{ Params: { id: number } }>('/api/tracks/:id', { schema: { params: idParam } }, async (req, reply) => {
    return getTrack(db, req.params.id) ?? reply.code(404).send({ code: 'NOT_FOUND', error: 'Not found' });
  });

  app.get<{ Params: { id: number } }>('/api/albums/:id', { schema: { params: idParam } }, async (req, reply) => {
    return getAlbum(db, req.params.id) ?? reply.code(404).send({ code: 'NOT_FOUND', error: 'Not found' });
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

  // --- Playlists -------------------------------------------------------------------------------
  const nameBody = { type: 'object', properties: { name: { type: 'string', minLength: 1, maxLength: 200 } }, required: ['name'] } as const;

  app.get('/api/playlists', async () => listPlaylists(db));

  app.post<{ Body: { name: string } }>('/api/playlists', { schema: { body: nameBody } }, async (req) => createPlaylist(db, req.body.name));

  app.get<{ Params: { id: number } }>('/api/playlists/:id', { schema: { params: idParam } }, async (req, reply) => {
    return getPlaylist(db, req.params.id) ?? reply.code(404).send({ code: 'NOT_FOUND', error: 'Not found' });
  });

  app.patch<{ Params: { id: number }; Body: { name: string } }>(
    '/api/playlists/:id',
    { schema: { params: idParam, body: nameBody } },
    async (req, reply) => (renamePlaylist(db, req.params.id, req.body.name) ? { ok: true } : reply.code(404).send({ code: 'NOT_FOUND', error: 'Not found' })),
  );

  app.delete<{ Params: { id: number } }>('/api/playlists/:id', { schema: { params: idParam } }, async (req, reply) =>
    deletePlaylist(db, req.params.id) ? { ok: true } : reply.code(404).send({ code: 'NOT_FOUND', error: 'Not found' }),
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
      if (!getPlaylist(db, req.params.id)) return reply.code(404).send({ code: 'NOT_FOUND', error: 'Not found' });
      return { added: addToPlaylist(db, req.params.id, req.body.trackIds) };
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
      reorderPlaylist(db, req.params.id, req.body.itemIds);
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
      removeFromPlaylist(db, req.params.id, req.params.itemId) ? { ok: true } : reply.code(404).send({ code: 'NOT_FOUND', error: 'Not found' }),
  );

  // --- Metadata editing (FR-40 to FR-49) ---------------------------------------------------------
  const EDIT_ERROR_STATUS: Record<EditRequestError['code'], number> = {
    READ_ONLY: 403, SCAN_RUNNING: 409, EDIT_RUNNING: 409, TOO_MANY: 400, INVALID_PATTERN: 400, NOT_FOUND: 404,
    ALREADY_UNDONE: 409,
  };
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof EditRequestError) {
      return reply.code(EDIT_ERROR_STATUS[err.code]).send({ code: err.code, error: err.message, reason: err.reason });
    }
    if (err instanceof LookupError) return reply.code(LOOKUP_ERROR_STATUS[err.code]).send({ code: err.code, error: err.message });
    return reply.send(err);
  });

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
        checkLookupOn();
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

  // --- Online tag lookup (FR-55 to FR-59) -------------------------------------------------------
  // Every lookup is refused unless the user turned it on, so nothing is sent anywhere by default.
  function checkLookupOn() {
    if (!getUiSettings(db).onlineLookup) throw new LookupError('LOOKUP_OFF', 'Online lookup is turned off in Settings');
  }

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
      checkLookupOn();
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
      checkLookupOn();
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
      checkLookupOn();
      const cover = await lookup.cover(req.params.source, req.params.releaseId);
      if (!cover) return reply.code(404).send({ code: 'NOT_FOUND', error: 'No cover' });
      return reply.type(cover.mime).header('Cache-Control', 'private, max-age=3600').send(Buffer.from(cover.data));
    },
  );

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
