// UI preferences (language, volume, colors, song list...). A new setting goes in UiSettings, its default and the schema:
// the schema refuses unknown settings (additionalProperties: false).
import type { FastifyInstance } from 'fastify';
import { getSetting, setSetting, type DB } from '../db.js';
import { activeWorkingProfile, defaultProfile, firstWorkingProfile, getProfileSetting, setProfileSetting } from '../profiles.js';
import { lastProfile, pickerLanguage } from './profiles.js';
import type { SortDir, ValueSort } from '../search.js';
import { MAX_SONG_COLUMNS, SONG_COLUMN_ID, SONG_SORT, SORT_BY, SORT_DIR, type RouteContext } from './context.js';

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

/**
 * A profile's UI settings (BL-18). Automatic updates belong to the whole computer and are stored apart (later set by the
 * admin profile); everything else is the profile's own.
 */
export function getUiSettings(db: DB, profileId = defaultProfile(db)): UiSettings {
  return {
    ...DEFAULT_UI_SETTINGS,
    ...getProfileSetting<Partial<UiSettings>>(db, profileId, 'ui', {}),
    autoUpdate: getSetting(db, 'autoUpdate', DEFAULT_UI_SETTINGS.autoUpdate),
  };
}

function saveUiSettings(db: DB, profileId: number, settings: UiSettings): void {
  const { autoUpdate, ...own } = settings;
  setSetting(db, 'autoUpdate', autoUpdate);
  setProfileSetting(db, profileId, 'ui', own);
}


const HEX_COLOR = { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' } as const;

export function settingsRoutes(app: FastifyInstance, { db, profileOf }: RouteContext): void {
  // UI preferences (language, volume, automatic updates, colors). Stored in the database because the desktop app's web origin
  // (random port) changes on every launch, so browser storage would not persist.
  app.get('/api/settings/ui', async (req) => getUiSettings(db, profileOf(req)));

  // Before anyone signs in (the desktop window, the profile picker): the language and colors of the last working
  // profile that signed in on this computer, or of the profile signed in automatically (BL-18). The admin can fix the
  // language instead.
  app.get('/api/settings/startup', async () => {
    const last = lastProfile(db);
    const id = last !== null && activeWorkingProfile(db, last) ? last : firstWorkingProfile(db);
    // No working profile at all (the admin deleted them): the defaults.
    const ui = id === null ? { ...DEFAULT_UI_SETTINGS, autoUpdate: getSetting(db, 'autoUpdate', true) } : getUiSettings(db, id);
    const { colorScheme, accent, customColors, autoUpdate } = ui;
    const fixed = pickerLanguage(db);
    return { language: fixed === 'last' ? ui.language : fixed, colorScheme, accent, customColors, autoUpdate };
  });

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
      const profile = profileOf(req);
      const next = { ...getUiSettings(db, profile), ...req.body };
      saveUiSettings(db, profile, next);
      return next;
    },
  );
}
