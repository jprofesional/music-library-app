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
  min?: number;
  max?: number;
}

export type ResultType = 'song' | 'album';
export type SortKey = 'artist' | 'title' | 'album' | 'year' | 'recent';

export interface SearchRequest {
  q?: string;
  filters?: TagFilter[];
  types?: ResultType[];
  sort?: SortKey;
  limit?: number;
  offset?: number;
}

export interface SearchResponse {
  songs?: { total: number; items: Track[] };
  albums?: { total: number; items: Album[] };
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

export interface UiSettings {
  /** Language code ("en", "es", …) or "system". */
  language: string;
  volume: number;
  /** Desktop app: check for new versions at startup. */
  autoUpdate: boolean;
}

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

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { 'x-mla-token': token } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(err.error ?? err.message ?? res.statusText, err.code, res.status);
  }
  return res.json() as Promise<T>;
}

const withToken = (url: string) => (token ? `${url}?token=${encodeURIComponent(token)}` : url);

export const api = {
  search: (req: SearchRequest) => request<SearchResponse>('POST', '/api/search', req),
  tags: () => request<{ keys: TagKey[]; filterKeys: string[] }>('GET', '/api/tags'),
  tagValues: (key: string, prefix = '') =>
    request<{ values: { value: string; count: number }[]; range: { min: number | null; max: number | null } }>(
      'GET',
      `/api/tags/${encodeURIComponent(key)}/values?prefix=${encodeURIComponent(prefix)}&limit=200`,
    ),
  setFilterKeys: (filterKeys: string[]) => request<{ filterKeys: string[] }>('PUT', '/api/settings/filters', { filterKeys }),
  track: (id: number) => request<Track & { tags: { key: string; label: string; value: string }[] }>('GET', `/api/tracks/${id}`),
  album: (id: number) => request<Album & { tracks: Track[] }>('GET', `/api/albums/${id}`),
  folders: () => request<Folder[]>('GET', '/api/folders'),
  addFolder: (path: string) => request<Folder>('POST', '/api/folders', { path }),
  removeFolder: (id: number) => request<{ ok: true }>('DELETE', `/api/folders/${id}`),
  uiSettings: () => request<UiSettings>('GET', '/api/settings/ui'),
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
  streamUrl: (id: number) => withToken(`/api/tracks/${id}/stream`),
  coverUrl: (trackId: number) => withToken(`/api/tracks/${trackId}/cover`),
};

/** Bridge exposed by the Electron preload script (absent when running in a normal browser). */
export const desktop = (
  window as unknown as {
    mla?: {
      pickFolder(title: string): Promise<string | null>;
      setLanguage(language: string): void;
      updatesInfo(): Promise<UpdatesInfo>;
      setAutoUpdate(enabled: boolean): void;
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
