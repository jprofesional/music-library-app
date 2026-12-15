// Tag suggestions from online databases (FR-49, FR-55 to FR-59).
//
// A source (MusicBrainz today; Discogs or others later) implements TagSource: it finds releases from what the user
// already has (artist, album, number of songs) and returns a release with its tracks as tag values. The table editor
// shows them as suggestions to accept or reject; nothing is written until the user saves.
//
// Lookups are network connections, so they only run when the user has turned them on (`onlineLookup` setting), and
// PRIVACY.md lists what is sent and to whom. Each source gets only the search terms below and the release id.
import type { FieldMap } from './tag-editor.js';

/** What a release search uses, taken from the songs being edited. */
export interface LookupQuery {
  artist?: string;
  album?: string;
  /** Song title: used only when there is no album, to find the releases a single song appears on. */
  title?: string;
  /** Number of songs being looked up together (results with the same track count come first). */
  trackCount: number;
}

/** One search result: enough to tell editions apart. */
export interface ReleaseCandidate {
  id: string;
  title: string;
  artist: string;
  /** Release date as the source gives it (YYYY, YYYY-MM or YYYY-MM-DD). */
  date?: string;
  country?: string;
  /** E.g. "CD", "2×CD", "Digital Media". */
  format?: string;
  label?: string;
  /** Catalog numbers and barcode, which tell apart editions that otherwise look the same. */
  catalogNumber?: string;
  barcode?: string;
  trackCount: number;
  /** Extra text that sets this release apart, e.g. "deluxe edition". */
  disambiguation?: string;
  /** Source's match score, 0–100. */
  score?: number;
}

export interface ReleaseTrack {
  disc: number;
  /** Position on its disc, 1-based. */
  number: number;
  title: string;
  artist: string;
  /** Seconds, when known. */
  length?: number;
  /** Tag values for this track (TITLE, ARTIST, TRACKNUMBER, DISCNUMBER, ids...). */
  fields: FieldMap;
}

export interface ReleaseDetails extends ReleaseCandidate {
  /** Web page of the release at the source. */
  url: string;
  /** Tag values shared by every track (ALBUM, ALBUMARTIST, DATE, LABEL, GENRE, ids...). */
  fields: FieldMap;
  tracks: ReleaseTrack[];
  /** True when the source has a front cover for this release. */
  hasCover: boolean;
}

export interface CoverImage {
  mime: 'image/jpeg' | 'image/png';
  data: Uint8Array;
}

export interface TagSource {
  id: string;
  name: string;
  /** Web page about the source (shown next to its results, and in the privacy policy). */
  homepage: string;
  searchReleases(query: LookupQuery, signal?: AbortSignal): Promise<ReleaseCandidate[]>;
  getRelease(id: string, signal?: AbortSignal): Promise<ReleaseDetails>;
  /** The release's front cover, or null when there is none. */
  getCover?(id: string, signal?: AbortSignal): Promise<CoverImage | null>;
}

export class LookupError extends Error {
  constructor(
    readonly code: 'LOOKUP_OFF' | 'LOOKUP_UNKNOWN_SOURCE' | 'LOOKUP_NOT_FOUND' | 'LOOKUP_UNAVAILABLE' | 'LOOKUP_FAILED',
    message: string,
  ) {
    super(message);
  }
}

// --- Matching songs to the release's tracks --------------------------------------------------------

/** A song being looked up, as the library knows it. */
export interface LookupSong {
  trackId: number;
  title?: string | null;
  track?: number | null;
  disc?: number | null;
  /** Seconds. */
  duration?: number | null;
}

/** Lower case, no accents, only letters and digits separated by single spaces. */
export function normalizeTitle(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 0–1: how alike two titles are (word overlap, with containment counted as a strong match). */
export function titleSimilarity(a: string, b: string): number {
  const x = normalizeTitle(a);
  const y = normalizeTitle(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.includes(y) || y.includes(x)) return 0.8;
  const wa = new Set(x.split(' '));
  const wb = new Set(y.split(' '));
  let common = 0;
  for (const w of wa) if (wb.has(w)) common++;
  return common / (wa.size + wb.size - common);
}

/**
 * Pairs each song with a track of the release: first by disc and track number, then the rest by title and length.
 * Returns the track index (in `tracks`) per song, or null when no track fits. A track is used at most once.
 */
export function matchTracks(songs: LookupSong[], tracks: ReleaseTrack[]): Record<number, number | null> {
  const out: Record<number, number | null> = {};
  const used = new Set<number>();
  const discs = new Set(tracks.map((t) => t.disc));
  const rest: LookupSong[] = [];

  for (const song of songs) {
    const disc = discs.size === 1 ? tracks[0]?.disc : (song.disc ?? 1);
    const i = song.track ? tracks.findIndex((t, i) => !used.has(i) && t.disc === disc && t.number === song.track) : -1;
    // A number match is trusted unless the title and the length both say it is another song.
    if (i >= 0 && !(song.title && titleSimilarity(song.title, tracks[i].title) < 0.2 && lengthScore(song, tracks[i]) === 0)) {
      out[song.trackId] = i;
      used.add(i);
    } else rest.push(song);
  }

  const pairs: { song: LookupSong; i: number; score: number }[] = [];
  for (const song of rest) {
    tracks.forEach((t, i) => {
      if (used.has(i)) return;
      const score = (song.title ? titleSimilarity(song.title, t.title) : 0) * 0.75 + lengthScore(song, t) * 0.25;
      if (score >= 0.5) pairs.push({ song, i, score });
    });
  }
  pairs.sort((a, b) => b.score - a.score);
  for (const { song, i } of pairs) {
    if (song.trackId in out || used.has(i)) continue;
    out[song.trackId] = i;
    used.add(i);
  }
  for (const song of songs) out[song.trackId] ??= null;
  return out;
}

/** 1 when the lengths are within 3 seconds, falling to 0 at 15 seconds apart (0 when either is unknown). */
function lengthScore(song: LookupSong, track: ReleaseTrack): number {
  if (!song.duration || !track.length) return 0;
  const diff = Math.abs(song.duration - track.length);
  return diff <= 3 ? 1 : Math.max(0, 1 - (diff - 3) / 12);
}

// --- Service ---------------------------------------------------------------------------------------

const COVERS_KEPT = 20;

/** Runs lookups and keeps recently fetched covers, so the preview and the save use the same image. */
export class LookupService {
  private readonly covers = new Map<string, Promise<CoverImage | null>>();

  constructor(readonly sources: readonly TagSource[]) {}

  list(): { id: string; name: string; homepage: string }[] {
    return this.sources.map(({ id, name, homepage }) => ({ id, name, homepage }));
  }

  source(id: string): TagSource {
    const source = this.sources.find((s) => s.id === id);
    if (!source) throw new LookupError('LOOKUP_UNKNOWN_SOURCE', `Unknown source: ${id}`);
    return source;
  }

  search(sourceId: string, query: LookupQuery, signal?: AbortSignal) {
    return this.source(sourceId).searchReleases(query, signal);
  }

  async release(sourceId: string, releaseId: string, songs: LookupSong[], signal?: AbortSignal) {
    const release = await this.source(sourceId).getRelease(releaseId, signal);
    return { release, match: matchTracks(songs, release.tracks) };
  }

  /** The release's front cover, fetched once and kept for the next few lookups. */
  cover(sourceId: string, releaseId: string): Promise<CoverImage | null> {
    const source = this.source(sourceId);
    const key = `${sourceId}:${releaseId}`;
    let cover = this.covers.get(key);
    if (!cover) {
      cover = source.getCover ? source.getCover(releaseId) : Promise.resolve(null);
      cover.catch(() => this.covers.delete(key)); // a failed download is tried again next time
      this.covers.set(key, cover);
      while (this.covers.size > COVERS_KEPT) this.covers.delete(this.covers.keys().next().value!);
    }
    return cover;
  }
}
