// Pure logic of the table editor (BL-4): cell edits with undo, copy/paste as tab-separated text, fill, find and
// replace, track numbering, and turning the edits into save requests. No React here, so it can be unit-tested.
import { joinValues, splitValues } from './values';

export interface TableRow {
  trackId: number;
  /** Values as read from the file (TagLib names). */
  fields: Record<string, string[]>;
  /** Set when the file can't be edited. */
  error?: string;
}

/** Edited text per song and field: edits[trackId][field]. Only cells that differ from the file are kept. */
export type Edits = Record<number, Record<string, string>>;

export interface CellChange {
  trackId: number;
  field: string;
  /** Text before and after; null = not edited (shows the file's value). */
  before: string | null;
  after: string | null;
}

export interface Range {
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

export const normRange = (a: { r: number; c: number }, b: { r: number; c: number }): Range => ({
  r1: Math.min(a.r, b.r),
  c1: Math.min(a.c, b.c),
  r2: Math.max(a.r, b.r),
  c2: Math.max(a.c, b.c),
});

export const originalText = (row: TableRow, field: string): string => joinValues(row.fields[field] ?? []);

export const cellText = (edits: Edits, row: TableRow, field: string): string => edits[row.trackId]?.[field] ?? originalText(row, field);

export const isEdited = (edits: Edits, row: TableRow, field: string): boolean => edits[row.trackId]?.[field] !== undefined;

/**
 * The changes that set cells to new texts. Read-only rows are skipped; a text equal to the file's value clears the
 * edit. Cells that end up unchanged are left out.
 */
export function changesFor(edits: Edits, rows: TableRow[], cells: { row: number; field: string; text: string }[]): CellChange[] {
  const out: CellChange[] = [];
  const seen = new Set<string>();
  for (const { row: r, field, text } of cells) {
    const row = rows[r];
    if (!row || row.error) continue;
    const key = `${row.trackId}\u0000${field}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const before = edits[row.trackId]?.[field] ?? null;
    const after = text === originalText(row, field) ? null : text;
    if (before !== after) out.push({ trackId: row.trackId, field, before, after });
  }
  return out;
}

/** Applies changes (direction 'after') or reverts them ('before'), returning new edits. */
export function applyChanges(edits: Edits, changes: CellChange[], direction: 'after' | 'before' = 'after'): Edits {
  const next: Edits = { ...edits };
  for (const ch of changes) {
    const value = ch[direction];
    const rowEdits = { ...(next[ch.trackId] ?? {}) };
    if (value === null) delete rowEdits[ch.field];
    else rowEdits[ch.field] = value;
    if (Object.keys(rowEdits).length) next[ch.trackId] = rowEdits;
    else delete next[ch.trackId];
  }
  return next;
}

export const countEditedRows = (edits: Edits): number => Object.keys(edits).length;

/** Moves the column at `from` so it lands before the column now at `gap` (0..length; length = the end). */
export function moveColumn<T>(columns: T[], from: number, gap: number): { columns: T[]; index: number } {
  const index = gap > from ? gap - 1 : gap;
  if (from < 0 || from >= columns.length || index === from) return { columns, index: from };
  const next = columns.slice();
  const [item] = next.splice(from, 1);
  next.splice(index, 0, item);
  return { columns: next, index };
}

// --- Clipboard -----------------------------------------------------------------------------------

/** Cells as tab-separated text, the format spreadsheets use for copy and paste. */
export function toTsv(values: string[][]): string {
  return values.map((row) => row.map((v) => v.replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');
}

/** Parses pasted text into rows of cells. A trailing line break (as spreadsheets add) is ignored. */
export function parseTsv(text: string): string[][] {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
  return lines.map((l) => l.split('\t'));
}

/**
 * Where pasted cells go. One value pasted over a selection fills the whole selection. A block is placed from the
 * selection's top-left cell and cut off at the table's edges.
 */
export function pasteTargets(
  data: string[][],
  sel: Range,
  rowCount: number,
  fields: string[],
): { row: number; field: string; text: string }[] {
  const out: { row: number; field: string; text: string }[] = [];
  if (data.length === 1 && data[0].length === 1) {
    for (let r = sel.r1; r <= sel.r2; r++) for (let c = sel.c1; c <= sel.c2; c++) out.push({ row: r, field: fields[c], text: data[0][0].trim() });
    return out;
  }
  data.forEach((line, i) =>
    line.forEach((text, j) => {
      const r = sel.r1 + i;
      const c = sel.c1 + j;
      if (r < rowCount && c < fields.length) out.push({ row: r, field: fields[c], text: text.trim() });
    }),
  );
  return out;
}

// --- Bulk helpers --------------------------------------------------------------------------------

/** Copies the first row's value of each selected column down to the other selected rows. */
export function fillDown(edits: Edits, rows: TableRow[], fields: string[], sel: Range) {
  const cells: { row: number; field: string; text: string }[] = [];
  for (let c = sel.c1; c <= sel.c2; c++) {
    const text = cellText(edits, rows[sel.r1], fields[c]);
    for (let r = sel.r1 + 1; r <= sel.r2; r++) cells.push({ row: r, field: fields[c], text });
  }
  return cells;
}

export interface FindOptions {
  find: string;
  replace: string;
  matchCase: boolean;
  /** Only cells whose whole text matches. */
  wholeCell: boolean;
}

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** New texts for the cells where `find` occurs, in the given rows and columns. */
export function findReplace(
  edits: Edits,
  rows: TableRow[],
  rowIndexes: number[],
  fields: string[],
  opts: FindOptions,
): { row: number; field: string; text: string }[] {
  if (!opts.find) return [];
  const flags = opts.matchCase ? 'g' : 'gi';
  const re = new RegExp(opts.wholeCell ? `^${escapeRegExp(opts.find)}$` : escapeRegExp(opts.find), flags);
  const out: { row: number; field: string; text: string }[] = [];
  for (const r of rowIndexes) {
    if (rows[r].error) continue;
    for (const field of fields) {
      const text = cellText(edits, rows[r], field);
      re.lastIndex = 0;
      if (!re.test(text)) continue;
      re.lastIndex = 0;
      const next = text.replace(re, () => opts.replace);
      if (next !== text) out.push({ row: r, field, text: next });
    }
  }
  return out;
}

/**
 * Track numbers 1, 2, 3… for the given rows, in order. With `perAlbum`, numbering starts again at 1 whenever the
 * album changes (the album as shown in the table, edits included).
 */
export function autoNumber(
  edits: Edits,
  rows: TableRow[],
  rowIndexes: number[],
  opts: { perAlbum: boolean; field?: string; albumField?: string },
): { row: number; field: string; text: string }[] {
  const field = opts.field ?? 'TRACKNUMBER';
  const albumField = opts.albumField ?? 'ALBUM';
  const out: { row: number; field: string; text: string }[] = [];
  let n = 0;
  let album: string | null = null;
  for (const r of rowIndexes) {
    if (rows[r].error) continue;
    const a = cellText(edits, rows[r], albumField);
    if (opts.perAlbum && a !== album) n = 0;
    album = a;
    out.push({ row: r, field, text: String(++n) });
  }
  return out;
}

// --- Saving --------------------------------------------------------------------------------------

export interface TableSaveItem {
  trackId: number;
  set?: Record<string, string[]>;
  /** A cover found by an online lookup, saved as the song's front cover. */
  cover?: { source: string; releaseId: string };
}

/** Covers waiting to be saved, per song. */
export type PendingCovers = Record<number, { source: string; releaseId: string }>;

/** One save item per edited song (cells, a new cover or both). An empty cell removes the field. */
export function saveItems(edits: Edits, covers: PendingCovers = {}): TableSaveItem[] {
  const ids = [...new Set([...Object.keys(edits), ...Object.keys(covers)].map(Number))];
  return ids.map((trackId) => {
    const fields = edits[trackId];
    return {
      trackId,
      ...(fields ? { set: Object.fromEntries(Object.entries(fields).map(([field, text]) => [field, splitValues(text, field)])) } : {}),
      ...(covers[trackId] ? { cover: covers[trackId] } : {}),
    };
  });
}
