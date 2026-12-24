import type { ColorScheme, CustomColors } from './theme';
// Thin client for the core server API.

export interface Track {
  id: number;
  path: string;
  rel_path: string;
  filename: string;
  title: string | null;
  artist: string | null;
  album: string | null;
  album_artist: string | null;
  album_id: number | null;
  track_no: number | null;
  disc_no: number | null;
  year: number | null;
  genre: string | null;
  duration: number | null;
  format: string | null;
  bitrate: number | null;
  /** Unix time (seconds) the song was added to the library. */
  added_at?: number | null;
  /** 1 when the song is locked. */
  locked?: number;
}

export interface Album {
  id: number;
  name: string;
  artist: string | null;
  year: number | null;
  track_count: number;
  cover_track_id: number | null;
  matched_tracks?: number;
}

export interface TagFilter {
  key: string;
  values?: string[];
  /** Also match songs without this tag. */
  blank?: boolean;
  /** Folder filter only: include songs in subfolders (default true). */
  subfolders?: boolean;
  min?: number;
  max?: number;
  /** Values (or folders) whose songs are left out (FR-90). */
  exclude?: string[];
  /** Leave out the songs without this tag. */
  excludeBlank?: boolean;
  /** Leave out the songs inside min-max instead of keeping only those. */
  excludeRange?: boolean;
}

/** Filter key of the folder filter (FR-18); its values are folder paths. */
export const FOLDER_FILTER_KEY = '@folder';

/** Filter key of the "In an album" filter (FR-89); its one value is "in" or "out". */
export const ALBUM_FILTER_KEY = '@inalbum';

export interface FolderNode {
  path: string;
  name: string;
  /** Path below its library folder, shown in search results. */
  rel: string;
  /** Songs in the folder and its subfolders. */
  songs: number;
  /** Songs directly in the folder. */
  own: number;
  hasChildren: boolean;
}

export type ResultType = 'song' | 'album';
export type SortKey = 'artist' | 'title' | 'album' | 'year' | 'recent';

export interface SearchRequest {
  q?: string;
  filters?: TagFilter[];
  types?: ResultType[];
  /** Album order (and song order when songSort is not given). */
  sort?: SortKey;
  /** Song order by column (BL-5). */
  songSort?: SongSort;
  limit?: number;
  offset?: number;
  /** false: no totals in the response (they come from api.searchCounts). */
  counts?: boolean;
}

/** The text and filters of a search: what a filter's value counts are taken within. */
export type SearchScope = Pick<SearchRequest, 'q' | 'filters'>;

/** Song list column (BL-5): a built-in id or "tag:<key>". */
export interface SongColumn {
  id: string;
  /** Pixels, or null for automatic. */
  width: number | null;
}

export interface SongSort {
  key: string;
  dir: SortDir;
}

export type AlbumSortKey = 'artist' | 'album' | 'year' | 'recent';

export interface SearchResponse {
  /** total is null when the search asked for no counts; more says whether another page follows. */
  songs?: { total: number | null; more: boolean; items: Track[] };
  albums?: { total: number | null; more: boolean; items: Album[] };
}

export interface TagKey {
  key: string;
  label: string;
  trackCount: number;
  numeric: boolean;
}

export interface Folder {
  id: number;
  path: string;
  added_at: string;
  track_count: number;
}

/** A removed library folder whose songs are being deleted in the background (BL-31). */
export interface FolderRemovalStatus {
  state: 'idle' | 'running';
  folder: string | null;
  removed: number;
  total: number;
}

export type ScanPhase = '' | 'scanning' | 'cleaning' | 'aggregating' | 'done' | 'failed';
export type ScanErrorCode = 'FOLDER_MISSING' | 'FOLDER_UNREADABLE' | 'READ_FAILED' | 'SCAN_FAILED';

export interface ScanStatus {
  state: 'idle' | 'running';
  full: boolean;
  phase: ScanPhase;
  folder: string | null;
  filesFound: number;
  processed: number;
  added: number;
  updated: number;
  unchanged: number;
  removed: number;
  errors: { path: string; code: ScanErrorCode; message: string }[];
  startedAt: string | null;
  finishedAt: string | null;
}

export interface Playlist {
  id: number;
  name: string;
  track_count: number;
  created_at: string;
  updated_at: string;
}

export type PlaylistItem = Track & { item_id: number };

// --- Metadata editing (fields use TagLib names: TITLE, ARTIST, ALBUMARTIST, custom names…) ---
export type FieldMap = Record<string, string[]>;

export interface EditableFile {
  trackId: number;
  path: string;
  title: string | null;
  format: string | null;
  fields: FieldMap;
  cover: { mime: string; size: number } | null;
  error?: { code: string; message: string };
}

export interface EditCapabilities {
  editing: boolean;
  maxFiles: number;
  /** Online tag sources (FR-55). */
  sources: LookupSource[];
}

// --- Online tag lookup (FR-55 to FR-59) ---
export interface LookupSource {
  id: string;
  name: string;
  homepage: string;
}

export interface ReleaseCandidate {
  id: string;
  title: string;
  artist: string;
  date?: string;
  country?: string;
  format?: string;
  label?: string;
  catalogNumber?: string;
  barcode?: string;
  trackCount: number;
  disambiguation?: string;
  score?: number;
}

export interface ReleaseTrack {
  disc: number;
  number: number;
  title: string;
  artist: string;
  /** Seconds. */
  length?: number;
  fields: FieldMap;
}

export interface ReleaseDetails extends ReleaseCandidate {
  url: string;
  fields: FieldMap;
  tracks: ReleaseTrack[];
  hasCover: boolean;
}

/** A cover found by a lookup, saved by the core into the songs. */
export interface LookupCover {
  source: string;
  releaseId: string;
}

export interface TableSaveItem {
  trackId: number;
  set?: FieldMap;
  cover?: LookupCover;
}

export interface TagEditRequest {
  trackIds: number[];
  set?: FieldMap;
  remove?: string[];
  cover?: { action: 'replace'; mime: string; data: string } | { action: 'remove' };
}

export type EditKind = 'tags' | 'rename' | 'undo' | 'lock' | 'unlock';

export interface EditStatus {
  state: 'idle' | 'running';
  kind: EditKind | null;
  total: number;
  done: number;
  failed: number;
  errors: { trackId: number | null; path: string; code: string; message: string }[];
  batchId: number | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface EditBatch {
  id: number;
  kind: 'tags' | 'rename';
  summary: { fields?: string[]; cover?: 'replace' | 'remove'; pattern?: string; titles: string[] };
  file_count: number;
  created_at: string;
  undone_at: string | null;
}

export type RenameStatus = 'ok' | 'unchanged' | 'missing' | 'exists' | 'duplicate';

export interface RenamePreviewItem {
  trackId: number;
  from: string;
  to: string | null;
  status: RenameStatus;
  missing?: string[];
}

export interface UiSettings {
  /** Language code ("en", "es", …) or "system". */
  language: string;
  volume: number;
  /** Desktop app: check for new versions at startup. */
  autoUpdate: boolean;
  /** Last pattern used to rename files from tags. */
  renamePattern: string;
  /** Default sort of filter values (Settings). */
  filterSort: { by: ValueSort; countDir: SortDir; nameDir: SortDir };
  /** Sort picked inside each filter, by tag key. */
  filterSortByKey: Record<string, { by: ValueSort; dir: SortDir }>;
  /** Tags on the tag editor's first tab, in order. */
  editorFields: string[];
  /** Color scheme (FR-60). */
  colorScheme: ColorScheme;
  /** Accent color: a preset name or "#rrggbb" (FR-61). */
  accent: string;
  /** Colors of the Custom scheme (FR-63), null until it is first chosen. */
  customColors: CustomColors | null;
  /** Online tag lookup (FR-56), off until the user turns it on. */
  onlineLookup: boolean;
  /** Song list columns, in order (BL-5). */
  songColumns: SongColumn[];
  /** Song order chosen by clicking a column header. */
  songSort: SongSort;
  /** Order of the Albums section on the search page. */
  albumSort: AlbumSortKey;
}

export const DEFAULT_SONG_COLUMNS: SongColumn[] = ['title', 'artist', 'album', 'year', 'time'].map((id) => ({ id, width: null }));

export type ValueSort = 'count' | 'name';
export type SortDir = 'asc' | 'desc';

export const DEFAULT_EDITOR_FIELDS = ['TITLE', 'ALBUM', 'ARTIST', 'GENRE', 'DATE', 'TRACKNUMBER', 'MOOD', 'BPM'];

/** Used when the settings can't be loaded (same values as the server's defaults). */
export const DEFAULT_UI_SETTINGS: UiSettings = {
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

/** What the desktop app can do about updates. */
export interface UpdatesInfo {
  version: string;
  /** False in development builds or when MLA_DISABLE_UPDATES=1. */
  supported: boolean;
  reason: 'dev' | 'env' | null;
}

/** Error from the API. `code` (e.g. FOLDER_NOT_FOUND) is translated by the UI; `message` is the server's English text. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string | undefined,
    readonly status: number,
    /** More detail for some codes (e.g. INVALID_PATTERN: which problem). */
    readonly reason?: string,
  ) {
    super(message);
  }
}

// The desktop app opens the UI with ?token=...; keep it for the session and hide it from the URL.
const TOKEN_KEY = 'mla-token';
const urlToken = new URLSearchParams(location.search).get('token');
if (urlToken) {
  sessionStorage.setItem(TOKEN_KEY, urlToken);
  history.replaceState(null, '', location.pathname + location.hash);
}
const token = sessionStorage.getItem(TOKEN_KEY) ?? '';

// The profile signed in in this window or tab (BL-18). Kept for the window only: each start signs in again.
const SESSION_KEY = 'mla-session';
let session = sessionStorage.getItem(SESSION_KEY) ?? '';

/** Keeps the session of the profile that signed in (or forgets it, signing out). */
export function setSession(value: string | null): void {
  session = value ?? '';
  if (value) sessionStorage.setItem(SESSION_KEY, value);
  else sessionStorage.removeItem(SESSION_KEY);
}

/** `signal` cancels the request when its answer is no longer needed; the core then drops the work behind it. */
async function request<T>(method: string, url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, {
    method,
    signal,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { 'x-mla-token': token } : {}),
      ...(session ? { 'x-mla-session': session } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(err.error ?? err.message ?? res.statusText, err.code, res.status, err.reason);
  }
  return res.json() as Promise<T>;
}

/** A URL the browser loads by itself (audio, pictures): the token and the session go in the query. */
const withToken = (url: string) => {
  const params = new URLSearchParams();
  if (token) params.set('token', token);
  if (session) params.set('session', session);
  const query = params.toString();
  return query ? `${url}?${query}` : url;
};

/** Whether an error only says that a request was cancelled because its answer was no longer needed. */
export const isAborted = (err: unknown) => err instanceof DOMException && err.name === 'AbortError';

export const api = {
  search: (req: SearchRequest, signal?: AbortSignal) => request<SearchResponse>('POST', '/api/search', req, signal),
  /** Number of matching songs and albums (for searches made with counts: false). */
  searchCounts: (req: SearchRequest, signal?: AbortSignal) =>
    request<{ songs?: number; albums?: number }>('POST', '/api/search/counts', req, signal),
  /** Ids of every matching song, up to the edit limit. */
  searchIds: (req: SearchRequest) => request<{ ids: number[]; total: number }>('POST', '/api/search/ids', req),
  tags: () => request<{ keys: TagKey[]; filterKeys: string[] }>('GET', '/api/tags'),
  /** Values of tag columns for the listed songs: values[trackId][key]. */
  trackTagValues: (ids: number[], keys: string[]) =>
    request<{ values: Record<number, Record<string, string[]>> }>('POST', '/api/tracks/tag-values', { ids, keys }),
  /** A tag's values counted within a search (its text and other filters). */
  tagValuesIn: (key: string, scope: SearchScope, prefix: string, sort: ValueSort, dir: SortDir, signal?: AbortSignal) =>
    request<{ values: { value: string; count: number }[]; range: { min: number | null; max: number | null } }>(
      'POST',
      `/api/tags/${encodeURIComponent(key)}/values`,
      { ...scope, prefix, limit: 200, sort, dir },
      signal,
    ),
  /** Songs without a tag, within a search. */
  blankIn: (key: string, scope: SearchScope, signal?: AbortSignal) =>
    request<{ blank: number }>('POST', `/api/tags/${encodeURIComponent(key)}/blank`, scope, signal),
  /** The library folders, or the folders inside `parent`, counting the songs of a search (FR-19). */
  folderTree: (parent: string | undefined, scope: SearchScope, signal?: AbortSignal) =>
    request<{ folders: FolderNode[] }>('POST', '/api/folder-tree', { parent, ...scope }, signal),
  /** Folders whose name contains `find`, counting the songs of a search. */
  findFolders: (find: string, scope: SearchScope, signal?: AbortSignal) =>
    request<{ folders: FolderNode[] }>('POST', '/api/folder-tree', { find, ...scope }, signal),
  setFilterKeys: (filterKeys: string[]) => request<{ filterKeys: string[] }>('PUT', '/api/settings/filters', { filterKeys }),
  track: (id: number) => request<Track & { tags: { key: string; label: string; value: string }[] }>('GET', `/api/tracks/${id}`),
  album: (id: number) => request<Album & { tracks: Track[] }>('GET', `/api/albums/${id}`),
  folders: () => request<Folder[]>('GET', '/api/folders'),
  addFolder: (path: string) => request<Folder>('POST', '/api/folders', { path }),
  removeFolder: (id: number) => request<{ ok: true }>('DELETE', `/api/folders/${id}`),
  folderRemoval: () => request<FolderRemovalStatus>('GET', '/api/folders/removal'),
  uiSettings: () => request<UiSettings>('GET', '/api/settings/ui'),
  /** The last profile's language and colors, before anyone signs in. */
  startupSettings: () => request<StartupSettings>('GET', '/api/settings/startup'),
  /** The working profiles, for the profile picker, and the one signed in automatically, if any. */
  profiles: () => request<{ profiles: ProfileEntry[]; automatic: number | null }>('GET', '/api/profiles'),
  session: () => request<SessionInfo>('GET', '/api/session'),
  /** Signs in to a working profile, or to the admin profile (`admin: true`). */
  signIn: (body: { profileId?: number; admin?: boolean; password?: string }) =>
    request<{ token: string; kind: 'working' | 'admin'; mustChangePassword?: boolean }>('POST', '/api/session', body),
  signOut: () => request<{ ok: true }>('DELETE', '/api/session'),
  /** Sets, changes or (null) removes the signed-in profile's own password. */
  changePassword: (password: string | null, current?: string) =>
    request<{ ok: true }>('PUT', '/api/session/password', { password, current }),
  /** The signed-in profile's own name and avatar. */
  updateMyProfile: (changes: { name?: string; avatar?: string }) => request<ProfileEntry>('PATCH', '/api/session/profile', changes),
  adminProfiles: () => request<AdminProfile[]>('GET', '/api/admin/profiles'),
  adminCreateProfile: (profile: { name: string; avatar?: string; password?: string | null }) =>
    request<AdminProfile>('POST', '/api/admin/profiles', profile),
  adminUpdateProfile: (id: number, changes: { name?: string; avatar?: string; active?: boolean }) =>
    request<AdminProfile>('PATCH', `/api/admin/profiles/${id}`, changes),
  /** Sets a new password for a working profile, or removes it (null). */
  adminResetPassword: (id: number, password: string | null) => request<{ ok: true }>('PUT', `/api/admin/profiles/${id}/password`, { password }),
  adminDeleteProfile: (id: number) => request<{ ok: true }>('DELETE', `/api/admin/profiles/${id}`),
  adminSettings: () => request<ComputerSettings>('GET', '/api/admin/settings'),
  /** Where the data is and what happens to it at uninstall: the signed-in profile's, or the whole app's (admin). */
  myData: () => request<DataInfo>('GET', '/api/session/data'),
  saveMyData: (onUninstall: UninstallChoice) => request<DataInfo>('PUT', '/api/session/data', { onUninstall }),
  adminData: () => request<DataInfo>('GET', '/api/admin/data'),
  saveAdminData: (onUninstall: UninstallChoice) => request<DataInfo>('PUT', '/api/admin/data', { onUninstall }),
  /** "Delete my data now": deletes the signed-in profile and its data. */
  deleteMyProfile: () => request<{ ok: true }>('DELETE', '/api/session/profile'),
  /** "Delete all data now": back to a fresh install. */
  adminDeleteAll: () => request<{ ok: true }>('POST', '/api/admin/delete-all', {}),
  saveAdminSettings: (settings: Partial<ComputerSettings>) => request<ComputerSettings>('PUT', '/api/admin/settings', settings),
  saveUiSettings: (settings: Partial<UiSettings>) => request<UiSettings>('PUT', '/api/settings/ui', settings),
  scan: (full = false) => request<ScanStatus>('POST', '/api/scan', { full }),
  scanStatus: () => request<ScanStatus>('GET', '/api/scan/status'),
  playlists: () => request<Playlist[]>('GET', '/api/playlists'),
  playlist: (id: number) => request<Playlist & { items: PlaylistItem[] }>('GET', `/api/playlists/${id}`),
  createPlaylist: (name: string) => request<Playlist>('POST', '/api/playlists', { name }),
  renamePlaylist: (id: number, name: string) => request<{ ok: true }>('PATCH', `/api/playlists/${id}`, { name }),
  deletePlaylist: (id: number) => request<{ ok: true }>('DELETE', `/api/playlists/${id}`),
  addToPlaylist: (id: number, trackIds: number[]) => request<{ added: number }>('POST', `/api/playlists/${id}/items`, { trackIds }),
  reorderPlaylist: (id: number, itemIds: number[]) => request<{ ok: true }>('PUT', `/api/playlists/${id}/items`, { itemIds }),
  removeFromPlaylist: (id: number, itemId: number) => request<{ ok: true }>('DELETE', `/api/playlists/${id}/items/${itemId}`),
  editCapabilities: () => request<EditCapabilities>('GET', '/api/edit/capabilities'),
  readForEdit: (trackIds: number[]) => request<{ files: EditableFile[] }>('POST', '/api/edit/read', { trackIds }),
  saveTags: (req: TagEditRequest) => request<EditStatus>('POST', '/api/edit/tags', req),
  /** Table editor: different values per song, one undoable batch. */
  saveTable: (items: TableSaveItem[]) => request<EditStatus>('POST', '/api/edit/table', { items }),
  lookupSearch: (source: string, query: { artist?: string; album?: string; title?: string; trackCount: number }) =>
    request<{ releases: ReleaseCandidate[] }>('POST', '/api/lookup/search', { source, ...query }),
  lookupRelease: (source: string, releaseId: string, songs: { trackId: number; title?: string; track?: number | null; disc?: number | null }[]) =>
    request<{ release: ReleaseDetails; match: Record<number, number | null> }>('POST', '/api/lookup/release', { source, releaseId, songs }),
  lookupCoverUrl: (cover: LookupCover) => withToken(`/api/lookup/cover/${cover.source}/${cover.releaseId}`),
  renamePreview: (trackIds: number[], pattern: string) =>
    request<{ items: RenamePreviewItem[] }>('POST', '/api/edit/rename/preview', { trackIds, pattern }),
  rename: (trackIds: number[], pattern: string) => request<EditStatus>('POST', '/api/edit/rename', { trackIds, pattern }),
  editStatus: () => request<EditStatus>('GET', '/api/edit/status'),
  editHistory: () => request<EditBatch[]>('GET', '/api/edit/history'),
  undoEdit: (batchId: number) => request<EditStatus>('POST', `/api/edit/history/${batchId}/undo`, {}),
  streamUrl: (id: number) => withToken(`/api/tracks/${id}/stream`),
  /** `version` changes the URL after an edit, so the browser does not show a cached old cover. */
  coverUrl: (trackId: number, version = 0) => {
    const url = withToken(`/api/tracks/${trackId}/cover`);
    return version ? `${url}${url.includes('?') ? '&' : '?'}v=${version}` : url;
  },
};

/** Bridge exposed by the Electron preload script (absent when running in a normal browser). */
/** A working profile as the profile picker shows it (BL-18). */
export interface ProfileEntry {
  id: number;
  /** Null until it is given a name: shown with a default one. */
  name: string | null;
  avatar: string;
  hasPassword: boolean;
  active: boolean;
}

export interface AdminProfile extends ProfileEntry {
  kind: 'admin' | 'working';
  created_at: string;
}

export type SessionInfo =
  | { kind: 'working'; profile: ProfileEntry }
  | { kind: 'admin'; mustChangePassword: boolean }
  | { kind: null };

/** What happens to data when the app is uninstalled (BL-18, FR-87). */
export type UninstallChoice = 'ask' | 'keep' | 'delete';

export interface DataInfo {
  /** The app's data folder (null in tests with an in-memory database). */
  folder: string | null;
  onUninstall: UninstallChoice;
}

/** Settings for the whole computer, set by the admin profile (BL-18). `pickerLanguage`: 'last' or a language code. */
export interface ComputerSettings {
  autoUpdate: boolean;
  pickerLanguage: string;
}

export type StartupSettings = Pick<UiSettings, 'language' | 'colorScheme' | 'accent' | 'customColors' | 'autoUpdate'>;

export const desktop = (
  window as unknown as {
    mla?: {
      pickFolder(title: string): Promise<string | null>;
      setLanguage(language: string): void;
      updatesInfo(): Promise<UpdatesInfo>;
      setAutoUpdate(enabled: boolean): void;
      /** Native parts (title bar, menus, dialogs) follow the color scheme; `background` is the window color. */
      setColorScheme?(source: 'system' | 'light' | 'dark', background: string): void;
      platform: string;
    };
  }
).mla;

export const displayTitle = (t: Track) => t.title ?? t.filename;

/** Duration as m:ss or h:mm:ss (language-neutral). */
export function formatDuration(sec: number | null | undefined): string {
  if (sec == null || !Number.isFinite(sec)) return '';
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}
