// Pure logic of the online lookup in the table editor (FR-55 to FR-59): grouping the songs by album, turning a
// release into suggested cell values, and accepting or rejecting suggestions. No React here, so it can be unit-tested.
import { cellText, type Edits, type TableRow } from './table-model';
import { joinValues } from './values';

/** Suggested text per song and field: suggestions[trackId][field]. Only values that differ from the cell are kept. */
export type Suggestions = Record<number, Record<string, string>>;

export interface ReleaseLike {
  fields: Record<string, string[]>;
  tracks: { fields: Record<string, string[]> }[];
}

export interface LookupGroup {
  key: string;
  album: string;
  artist: string;
  /** Row indexes in the table, in table order. */
  rows: number[];
}

/** The most common non-empty text, or ''. */
function mostCommon(texts: string[]): string {
  const counts = new Map<string, number>();
  for (const t of texts) if (t) counts.set(t, (counts.get(t) ?? 0) + 1);
  let best = '';
  let n = 0;
  for (const [t, c] of counts) if (c > n) [best, n] = [t, c];
  return best;
}

const folderOf = (path: string) => path.replace(/[\\/][^\\/]*$/, '');

/**
 * Splits the rows into albums, each looked up on its own. Songs with an album name are grouped by album and album
 * artist (as shown in the table, edits included); songs without one are grouped by folder.
 */
export function groupRows(edits: Edits, rows: (TableRow & { path: string })[], rowIndexes: number[]): LookupGroup[] {
  const groups = new Map<string, LookupGroup & { artists: string[] }>();
  for (const r of rowIndexes) {
    const row = rows[r];
    if (!row || row.error) continue;
    const album = cellText(edits, row, 'ALBUM').trim();
    const albumArtist = cellText(edits, row, 'ALBUMARTIST').trim();
    const key = album ? `a\u0000${album.toLowerCase()}\u0000${albumArtist.toLowerCase()}` : `f\u0000${folderOf(row.path)}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, album, artist: '', rows: [], artists: [] }));
    g.rows.push(r);
    g.artists.push(albumArtist || cellText(edits, row, 'ARTIST').trim());
  }
  return [...groups.values()].map(({ artists, ...g }) => ({ ...g, artist: mostCommon(artists) }));
}

/** First number in a cell ("3/12" → 3), or null. */
export function leadingNumber(text: string): number | null {
  const m = /^\s*(\d+)/.exec(text);
  return m ? Number(m[1]) : null;
}

/**
 * Suggested values for the matched songs: the release's shared fields plus the matched track's. Songs without a
 * track get nothing. Values equal to what the cell shows are left out.
 */
export function suggestionsFor(
  edits: Edits,
  rows: TableRow[],
  release: ReleaseLike,
  match: Record<number, number | null>,
): Suggestions {
  const out: Suggestions = {};
  for (const row of rows) {
    const i = match[row.trackId];
    if (i == null || row.error) continue;
    const track = release.tracks[i];
    if (!track) continue;
    const fields = { ...release.fields, ...track.fields };
    const cells: Record<string, string> = {};
    for (const [field, values] of Object.entries(fields)) {
      const text = joinValues(values);
      if (text && text !== cellText(edits, row, field)) cells[field] = text;
    }
    if (Object.keys(cells).length) out[row.trackId] = cells;
  }
  return out;
}

/** Adds new suggestions over old ones (a second lookup of the same songs replaces the first one's values). */
export function mergeSuggestions(a: Suggestions, b: Suggestions): Suggestions {
  const out: Suggestions = { ...a };
  for (const [id, cells] of Object.entries(b)) out[Number(id)] = { ...(out[Number(id)] ?? {}), ...cells };
  return out;
}

export const countSuggestions = (s: Suggestions): number => Object.values(s).reduce((n, c) => n + Object.keys(c).length, 0);

/** Fields that have at least one suggestion, in first-seen order. */
export function suggestedFields(s: Suggestions): string[] {
  const set = new Set<string>();
  for (const cells of Object.values(s)) for (const f of Object.keys(cells)) set.add(f);
  return [...set];
}

/**
 * Takes the suggestions of the given cells (null = all) out of `s`. Returns them as cell texts to write into the
 * table (accept) or to drop (reject), and the suggestions that remain.
 */
export function takeSuggestions(
  s: Suggestions,
  rows: TableRow[],
  cells: { row: number; field: string }[] | null,
): { taken: { row: number; field: string; text: string }[]; rest: Suggestions } {
  const index = new Map(rows.map((r, i) => [r.trackId, i]));
  const wanted = cells && new Set(cells.map((c) => `${rows[c.row]?.trackId}\u0000${c.field}`));
  const taken: { row: number; field: string; text: string }[] = [];
  const rest: Suggestions = {};
  for (const [idText, fields] of Object.entries(s)) {
    const id = Number(idText);
    for (const [field, text] of Object.entries(fields)) {
      if (!wanted || wanted.has(`${id}\u0000${field}`)) {
        const row = index.get(id);
        if (row !== undefined) taken.push({ row, field, text });
      } else (rest[id] ??= {})[field] = text;
    }
  }
  return { taken, rest };
}

/** Removes the suggestions of cells that were just edited by hand (the user's value wins). */
export function dropSuggestions(s: Suggestions, changed: { trackId: number; field: string }[]): Suggestions {
  if (!changed.some((c) => s[c.trackId]?.[c.field] !== undefined)) return s;
  const out: Suggestions = { ...s };
  for (const { trackId, field } of changed) {
    if (out[trackId]?.[field] === undefined) continue;
    const { [field]: _, ...others } = out[trackId];
    if (Object.keys(others).length) out[trackId] = others;
    else delete out[trackId];
  }
  return out;
}

/** "3:05" for a length in seconds. */
export function formatLength(seconds?: number): string {
  if (!seconds) return '';
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
