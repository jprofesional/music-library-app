// MusicBrainz as a tag source (FR-55), with covers from the Cover Art Archive.
//
// Both are free and need no account or key. MusicBrainz asks clients to make at most one request per second and to
// identify themselves with a User-Agent naming the application, its version and a way to reach its authors: the
// app's GitHub page, never anything about the user. https://musicbrainz.org/doc/MusicBrainz_API/Rate_Limiting
import type { FieldMap } from './tag-editor.js';
import {
  LookupError, type CoverImage, type LookupQuery, type ReleaseCandidate, type ReleaseDetails, type ReleaseTrack, type TagSource,
} from './lookup.js';

const API = 'https://musicbrainz.org/ws/2';
const COVERS = 'https://coverartarchive.org';
const HOMEPAGE = 'https://musicbrainz.org';
export const APP_URL = 'https://github.com/jprofesional/music-library-app';
/** Minimum time between two requests to MusicBrainz. */
const INTERVAL_MS = 1100;
const TIMEOUT_MS = 20000;
const MAX_COVER_BYTES = 10 * 1024 * 1024;
const SEARCH_LIMIT = 25;
const RECORDING_LIMIT = 100;
/** Releases listed for a title search (one song is on many releases). */
const RECORDING_RESULTS = 40;
/** Retries after a "busy" answer, and the longest wait before one. */
const MAX_RETRIES = 3;
const MAX_WAIT_MS = 10000;

export const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type Fetch = typeof fetch;

export interface MusicBrainzOptions {
  /** App version for the User-Agent. */
  version: string;
  /** For tests. */
  fetch?: Fetch;
  /** For tests: minimum time between requests. */
  intervalMs?: number;
}

// --- MusicBrainz JSON (only the parts used here) ----------------------------------------------------

interface MbCredit {
  name: string;
  joinphrase?: string;
  artist?: { id: string; name: string };
}
interface MbMedium {
  position?: number;
  format?: string | null;
  'track-count'?: number;
  tracks?: {
    id: string;
    position: number;
    number?: string;
    title: string;
    length?: number | null;
    'artist-credit'?: MbCredit[];
    recording?: { id: string; title?: string; length?: number | null; 'artist-credit'?: MbCredit[] };
  }[];
}
interface MbGenre {
  name: string;
  count?: number;
}
interface MbRelease {
  id: string;
  score?: number;
  title: string;
  date?: string;
  country?: string;
  disambiguation?: string;
  'track-count'?: number;
  'artist-credit'?: MbCredit[];
  'label-info'?: { 'catalog-number'?: string | null; label?: { id?: string; name?: string } | null }[];
  barcode?: string | null;
  media?: MbMedium[];
  genres?: MbGenre[];
  status?: string;
  'release-group'?: { id?: string; genres?: MbGenre[]; 'primary-type'?: string | null; 'secondary-types'?: string[] };
  'cover-art-archive'?: { front?: boolean };
}

// --- Turning MusicBrainz data into tags -------------------------------------------------------------

export const creditName = (credit: MbCredit[] = []): string => credit.map((c) => `${c.name}${c.joinphrase ?? ''}`).join('').trim();

const creditIds = (credit: MbCredit[] = []): string[] => [...new Set(credit.map((c) => c.artist?.id).filter((id): id is string => !!id))];

/** "CD", "2×CD", "CD + DVD". */
export function formatOf(media: MbMedium[] = []): string | undefined {
  const counts = new Map<string, number>();
  for (const m of media) {
    const f = m.format || '?';
    counts.set(f, (counts.get(f) ?? 0) + 1);
  }
  if (!counts.size) return undefined;
  return [...counts].map(([f, n]) => (n > 1 ? `${n}×${f}` : f)).join(' + ');
}

function labelsOf(r: MbRelease): string[] {
  const names = (r['label-info'] ?? []).map((l) => l.label?.name).filter((n): n is string => !!n && n !== '[no label]');
  return [...new Set(names)];
}

/** The most-voted genres (ties included, at most three), from the release or else its release group. */
function genresOf(r: MbRelease): string[] {
  const list = r.genres?.length ? r.genres : (r['release-group']?.genres ?? []);
  const top = Math.max(0, ...list.map((g) => g.count ?? 0));
  return list
    .filter((g) => (g.count ?? 0) === top)
    .map((g) => g.name.replace(/(^|[\s-])\p{L}/gu, (s) => s.toUpperCase()))
    .slice(0, 3);
}

function catalogNumbersOf(r: MbRelease): string[] {
  const numbers = (r['label-info'] ?? []).map((l) => l['catalog-number']).filter((n): n is string => !!n && n !== '[none]');
  return [...new Set(numbers)];
}

function trackCount(r: MbRelease): number {
  return r['track-count'] ?? (r.media ?? []).reduce((n, m) => n + (m['track-count'] ?? m.tracks?.length ?? 0), 0);
}

export function toCandidate(r: MbRelease): ReleaseCandidate {
  return {
    id: r.id,
    title: r.title,
    artist: creditName(r['artist-credit']),
    date: r.date || undefined,
    country: r.country || undefined,
    format: formatOf(r.media),
    label: labelsOf(r).join(', ') || undefined,
    catalogNumber: catalogNumbersOf(r).join(', ') || undefined,
    barcode: r.barcode || undefined,
    trackCount: trackCount(r),
    disambiguation: r.disambiguation || undefined,
    score: r.score,
  };
}

/** Fields without empty values (an empty list would remove the tag). */
function clean(fields: Record<string, (string | undefined)[]>): FieldMap {
  const out: FieldMap = {};
  for (const [k, vs] of Object.entries(fields)) {
    const values = vs.filter((v): v is string => !!v && !!v.trim());
    if (values.length) out[k] = values;
  }
  return out;
}

export function toDetails(r: MbRelease): ReleaseDetails {
  const media = r.media ?? [];
  const manyDiscs = media.length > 1;
  const tracks: ReleaseTrack[] = media.flatMap((m, mi) =>
    (m.tracks ?? []).map((t) => {
      const credit = t['artist-credit'] ?? t.recording?.['artist-credit'] ?? r['artist-credit'];
      const disc = m.position ?? mi + 1;
      const ms = t.length ?? t.recording?.length;
      return {
        disc,
        number: t.position,
        title: t.title,
        artist: creditName(credit),
        length: ms ? Math.round(ms / 1000) : undefined,
        fields: clean({
          TITLE: [t.title],
          ARTIST: [creditName(credit)],
          TRACKNUMBER: [String(t.position)],
          DISCNUMBER: manyDiscs ? [String(disc)] : [],
          MUSICBRAINZ_TRACKID: [t.recording?.id],
          MUSICBRAINZ_RELEASETRACKID: [t.id],
          MUSICBRAINZ_ARTISTID: creditIds(credit),
        }),
      };
    }),
  );
  return {
    ...toCandidate(r),
    trackCount: tracks.length || trackCount(r),
    url: `${HOMEPAGE}/release/${r.id}`,
    hasCover: !!r['cover-art-archive']?.front,
    tracks,
    fields: clean({
      ALBUM: [r.title],
      ALBUMARTIST: [creditName(r['artist-credit'])],
      DATE: [r.date?.slice(0, 4)], // the year only, as agreed for BL-4
      LABEL: labelsOf(r),
      GENRE: genresOf(r),
      MUSICBRAINZ_ALBUMID: [r.id],
      MUSICBRAINZ_ALBUMARTISTID: creditIds(r['artist-credit']),
      MUSICBRAINZ_RELEASEGROUPID: [r['release-group']?.id],
    }),
  };
}

/** Escapes text for a quoted Lucene phrase. */
const phrase = (s: string) => `"${s.replace(/[\\"]/g, '\\$&')}"`;

/**
 * The search to run: releases by album (and artist), or, for a song without an album, recordings by title (and
 * artist), whose results list the releases they appear on.
 */
export function searchQuery(q: LookupQuery): { kind: 'release' | 'recording'; query: string } {
  const album = q.album?.trim();
  const title = q.title?.trim();
  const kind = !album && title ? 'recording' : 'release';
  const parts: string[] = [];
  if (kind === 'release' && album) parts.push(`release:${phrase(album)}`);
  if (kind === 'recording') parts.push(`recording:${phrase(title!)}`);
  if (q.artist?.trim()) parts.push(`artist:${phrase(q.artist.trim())}`);
  return { kind, query: parts.join(' AND ') };
}

interface MbRecording {
  score?: number;
  'artist-credit'?: MbCredit[];
  releases?: MbRelease[];
}

/**
 * The releases of recording search results, once each, with the recording's score and artist when missing. Best
 * first: releases by the searched artist, then official studio albums (not compilations, live albums or singles),
 * then the oldest, so the album the song first came out on leads; the source's score only breaks ties (every live
 * recording of a song matches its title as well as the studio one does).
 */
export function releasesOfRecordings(recordings: MbRecording[], artist = ''): ReleaseCandidate[] {
  const seen = new Set<string>();
  const wanted = artist.trim().toLowerCase();
  const list: { c: ReleaseCandidate; rank: number[] }[] = [];
  for (const rec of recordings) {
    for (const r of rec.releases ?? []) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      const c = toCandidate({ ...r, score: rec.score, 'artist-credit': r['artist-credit'] ?? rec['artist-credit'] });
      const group = r['release-group'];
      const studioAlbum = group?.['primary-type'] === 'Album' && !group['secondary-types']?.length;
      list.push({
        c,
        rank: [
          wanted && c.artist.toLowerCase() !== wanted ? 1 : 0,
          studioAlbum ? 0 : 1,
          r.status && r.status !== 'Official' ? 1 : 0,
          Number((r.date ?? '9999').slice(0, 4)) || 9999,
          -(rec.score ?? 0),
        ],
      });
    }
  }
  const cmp = (a: number[], b: number[]) => a.reduce((d, x, i) => d || x - b[i], 0);
  return list.sort((a, b) => cmp(a.rank, b.rank)).map(({ c }) => c);
}

/** Best results first: the source's score, then the releases whose track count is closest to the songs'. */
export function rankCandidates(list: ReleaseCandidate[], trackCount: number): ReleaseCandidate[] {
  return list
    .map((c, i) => ({ c, i }))
    .sort(
      (a, b) =>
        (b.c.score ?? 0) - (a.c.score ?? 0) ||
        Math.abs(a.c.trackCount - trackCount) - Math.abs(b.c.trackCount - trackCount) ||
        a.i - b.i,
    )
    .map(({ c }) => c);
}

// --- The source ---------------------------------------------------------------------------------------

export function musicBrainz(opts: MusicBrainzOptions): TagSource {
  const doFetch = opts.fetch ?? fetch;
  const interval = opts.intervalMs ?? INTERVAL_MS;
  const userAgent = `MusicLibraryApp/${opts.version} ( ${APP_URL} )`;
  // Requests go one after another, at least `interval` apart.
  let queue: Promise<unknown> = Promise.resolve();
  let last = 0;

  const throttled = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(async () => {
      const wait = last + interval - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      last = Date.now();
      return task();
    });
    queue = run.catch(() => undefined);
    return run;
  };

  async function get(url: string, signal?: AbortSignal, attempt = 0): Promise<Response> {
    let res: Response;
    try {
      const timeout = AbortSignal.timeout(TIMEOUT_MS);
      res = await throttled(() =>
        doFetch(url, {
          headers: { 'User-Agent': userAgent, Accept: 'application/json' },
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        }),
      );
    } catch (err) {
      if (signal?.aborted) throw err;
      throw new LookupError('LOOKUP_UNAVAILABLE', `Could not reach the service: ${err instanceof Error ? err.message : String(err)}`);
    }
    // 503 means "too many requests" at MusicBrainz, for this app or for everyone (its search service sheds load at
    // busy times). Wait as long as it asks (Retry-After) and try again, a few times.
    if ((res.status === 503 || res.status === 429) && attempt < MAX_RETRIES) {
      const asked = Number(res.headers.get('retry-after')) * 1000;
      const wait = Math.min(MAX_WAIT_MS, Math.max(interval * (attempt + 1), Number.isFinite(asked) ? asked : 0));
      await new Promise((r) => setTimeout(r, wait));
      if (signal?.aborted) throw signal.reason;
      return get(url, signal, attempt + 1);
    }
    if (res.status === 404) throw new LookupError('LOOKUP_NOT_FOUND', 'Not found');
    if (res.status === 503 || res.status === 429 || res.status >= 500) throw new LookupError('LOOKUP_UNAVAILABLE', `The service answered ${res.status}`);
    if (!res.ok) throw new LookupError('LOOKUP_FAILED', `The service answered ${res.status}`);
    return res;
  }

  async function json<T>(url: string, signal?: AbortSignal): Promise<T> {
    const res = await get(url, signal);
    try {
      return (await res.json()) as T;
    } catch {
      throw new LookupError('LOOKUP_FAILED', 'The service sent an answer that could not be read');
    }
  }

  return {
    id: 'musicbrainz',
    name: 'MusicBrainz',
    homepage: HOMEPAGE,

    async searchReleases(q, signal) {
      const { kind, query } = searchQuery(q);
      if (!query) return [];
      // A song has many recordings with the same score (live versions, remasters), returned in no fixed order, so
      // title searches ask for the most MusicBrainz allows and the ranking below picks the album versions.
      const limit = kind === 'recording' ? RECORDING_LIMIT : SEARCH_LIMIT;
      const url = `${API}/${kind}?fmt=json&limit=${limit}&query=${encodeURIComponent(query)}`;
      if (kind === 'recording') {
        const data = await json<{ recordings?: MbRecording[] }>(url, signal);
        return releasesOfRecordings(data.recordings ?? [], q.artist).slice(0, RECORDING_RESULTS);
      }
      const data = await json<{ releases?: MbRelease[] }>(url, signal);
      return rankCandidates((data.releases ?? []).map(toCandidate), q.trackCount);
    },

    async getRelease(id, signal) {
      if (!MBID.test(id)) throw new LookupError('LOOKUP_NOT_FOUND', 'Not a MusicBrainz release id');
      const inc = 'recordings+artist-credits+labels+release-groups+genres+media';
      return toDetails(await json<MbRelease>(`${API}/release/${id}?fmt=json&inc=${inc}`, signal));
    },

    // The Cover Art Archive has no rate limit of its own, so covers skip the MusicBrainz queue.
    async getCover(id, signal): Promise<CoverImage | null> {
      if (!MBID.test(id)) return null;
      let res: Response;
      try {
        const timeout = AbortSignal.timeout(TIMEOUT_MS);
        res = await doFetch(`${COVERS}/release/${id}/front-500`, {
          headers: { 'User-Agent': userAgent },
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
      } catch (err) {
        throw new LookupError('LOOKUP_UNAVAILABLE', `Could not reach the Cover Art Archive: ${err instanceof Error ? err.message : String(err)}`);
      }
      if (res.status === 404) return null;
      if (!res.ok) throw new LookupError(res.status >= 500 ? 'LOOKUP_UNAVAILABLE' : 'LOOKUP_FAILED', `The Cover Art Archive answered ${res.status}`);
      const type = (res.headers.get('content-type') ?? '').split(';')[0].trim();
      const mime = type === 'image/png' ? 'image/png' : type === 'image/jpeg' ? 'image/jpeg' : null;
      if (!mime) throw new LookupError('LOOKUP_FAILED', `The cover is not a JPEG or PNG image (${type || 'unknown type'})`);
      const data = new Uint8Array(await res.arrayBuffer());
      if (data.length > MAX_COVER_BYTES) throw new LookupError('LOOKUP_FAILED', 'The cover is too large');
      return { mime, data };
    },
  };
}
