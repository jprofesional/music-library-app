import { describe, expect, it } from 'vitest';
import {
  applyChanges, autoNumber, cellText, changesFor, fillDown, findReplace, moveColumn, parseTsv, pasteTargets, saveItems, toTsv,
  type Edits, type TableRow,
} from '../../src/ui/table-model.js';

const rows: TableRow[] = [
  { trackId: 1, fields: { TITLE: ['One'], ALBUM: ['A'], ARTIST: ['X', 'Y'] } },
  { trackId: 2, fields: { TITLE: ['Two'], ALBUM: ['A'] } },
  { trackId: 3, fields: { TITLE: ['Three'], ALBUM: ['B'] } },
  { trackId: 4, fields: {}, error: 'unreadable' },
];
const fields = ['TITLE', 'ALBUM', 'ARTIST'];
const set = (edits: Edits, cells: { row: number; field: string; text: string }[]) => applyChanges(edits, changesFor(edits, rows, cells));

describe('table editor model', () => {
  it('keeps only cells that differ from the file, and skips read-only rows', () => {
    let e = set({}, [{ row: 0, field: 'TITLE', text: 'Uno' }, { row: 3, field: 'TITLE', text: 'x' }]);
    expect(e).toEqual({ 1: { TITLE: 'Uno' } });
    expect(cellText(e, rows[0], 'ARTIST')).toBe('X; Y');
    e = set(e, [{ row: 0, field: 'TITLE', text: 'One' }]); // back to the file's value
    expect(e).toEqual({});
    expect(changesFor(e, rows, [{ row: 1, field: 'TITLE', text: 'Two' }])).toEqual([]);
  });

  it('undoes and redoes a change', () => {
    const changes = changesFor({}, rows, [{ row: 1, field: 'ALBUM', text: 'C' }, { row: 2, field: 'ALBUM', text: 'C' }]);
    const e = applyChanges({}, changes);
    expect(applyChanges(e, changes, 'before')).toEqual({});
    expect(applyChanges(applyChanges(e, changes, 'before'), changes)).toEqual(e);
  });

  it('copies and pastes tab-separated text, like spreadsheets', () => {
    expect(toTsv([['a', 'b\tc'], ['d', 'e']])).toBe('a\tb c\nd\te');
    expect(parseTsv('a\tb\r\nc\td\r\n')).toEqual([['a', 'b'], ['c', 'd']]);
    // A block is placed from the selection's top-left cell and cut at the edges.
    expect(pasteTargets([['p', 'q', 'r', 's']], { r1: 2, c1: 1, r2: 2, c2: 1 }, 4, fields)).toEqual([
      { row: 2, field: 'ALBUM', text: 'p' },
      { row: 2, field: 'ARTIST', text: 'q' },
    ]);
    // One value over a selection fills it.
    expect(pasteTargets([['z']], { r1: 0, c1: 0, r2: 1, c2: 0 }, 4, fields)).toHaveLength(2);
  });

  it('fills down from the first selected row', () => {
    expect(fillDown({}, rows, fields, { r1: 0, c1: 1, r2: 2, c2: 1 })).toEqual([
      { row: 1, field: 'ALBUM', text: 'A' },
      { row: 2, field: 'ALBUM', text: 'A' },
    ]);
  });

  it('finds and replaces, with case and whole-cell options', () => {
    const opts = { find: 'o', replace: '0', matchCase: false, wholeCell: false };
    expect(findReplace({}, rows, [0, 1, 2, 3], ['TITLE'], opts).map((c) => c.text)).toEqual(['0ne', 'Tw0']);
    expect(findReplace({}, rows, [0, 1, 2], ['TITLE'], { ...opts, find: 'O', matchCase: true }).map((c) => c.text)).toEqual(['0ne']);
    expect(findReplace({}, rows, [0, 1, 2], ['TITLE'], { ...opts, replace: 'o', matchCase: true })).toEqual([]); // nothing would change
    expect(findReplace({}, rows, [0, 1, 2], ['ALBUM'], { find: 'a', replace: 'Z', matchCase: false, wholeCell: true }).map((c) => c.row)).toEqual([0, 1]);
    expect(findReplace({}, rows, [0], ['TITLE'], { ...opts, find: '(' })).toEqual([]); // special characters are plain text
  });

  it('numbers tracks in table order, restarting for each album', () => {
    const texts = (perAlbum: boolean) => autoNumber({}, rows, [0, 1, 2, 3], { perAlbum }).map((c) => c.text);
    expect(texts(false)).toEqual(['1', '2', '3']);
    expect(texts(true)).toEqual(['1', '2', '1']);
  });

  it('turns edits into save items; an empty cell removes the field', () => {
    expect(saveItems({ 1: { ARTIST: 'X; Z', GENRE: '' } })).toEqual([{ trackId: 1, set: { ARTIST: ['X', 'Z'], GENRE: [] } }]);
  });

  it('moves a column to the gap it is dropped on', () => {
    const cols = ['A', 'B', 'C', 'D'];
    expect(moveColumn(cols, 0, 4)).toEqual({ columns: ['B', 'C', 'D', 'A'], index: 3 });
    expect(moveColumn(cols, 3, 0)).toEqual({ columns: ['D', 'A', 'B', 'C'], index: 0 });
    expect(moveColumn(cols, 1, 3)).toEqual({ columns: ['A', 'C', 'B', 'D'], index: 2 });
    // Dropping a column next to itself leaves the order unchanged.
    expect(moveColumn(cols, 1, 1).columns).toBe(cols);
    expect(moveColumn(cols, 1, 2).columns).toBe(cols);
  });
});
