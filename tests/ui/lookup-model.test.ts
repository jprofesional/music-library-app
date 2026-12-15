import { describe, expect, it } from 'vitest';
import {
  countSuggestions, dropSuggestions, formatLength, groupRows, leadingNumber, mergeSuggestions, suggestedFields, suggestionsFor,
  takeSuggestions,
} from '../../src/ui/lookup-model';
import { saveItems } from '../../src/ui/table-model';

const row = (trackId: number, fields: Record<string, string[]>, path = `/m/a/${trackId}.mp3`, error?: string) => ({ trackId, fields, path, error });

describe('lookup model', () => {
  const rows = [
    row(1, { ALBUM: ['Night Drive'], ALBUMARTIST: ['Neon'], TITLE: ['One'] }),
    row(2, { ALBUM: ['night drive'], ARTIST: ['Neon'], ALBUMARTIST: ['Neon'], TITLE: ['Two'] }),
    row(3, { ALBUM: ['Other'], ARTIST: ['Someone'] }),
    row(4, {}, '/m/loose/4.mp3'),
    row(5, {}, '/m/loose/5.mp3'),
    row(6, { ALBUM: ['Broken'] }, '/m/x.mp3', 'unreadable'),
  ];

  it('groups rows by album and album artist, or by folder when there is no album', () => {
    const groups = groupRows({}, rows, [0, 1, 2, 3, 4, 5]);
    expect(groups.map((g) => [g.album, g.artist, g.rows])).toEqual([
      ['Night Drive', 'Neon', [0, 1]],
      ['Other', 'Someone', [2]],
      ['', '', [3, 4]],
    ]);
    // Unsaved edits count: renaming the album in the table moves the song to that group.
    expect(groupRows({ 2: { ALBUM: 'Other', ALBUMARTIST: '' } }, rows, [0, 1, 2]).map((g) => g.rows)).toEqual([[0], [1, 2]]);
  });

  const release = {
    fields: { ALBUM: ['Night Drive'], DATE: ['2020'], GENRE: ['Synthwave', 'Electronic'] },
    tracks: [{ fields: { TITLE: ['One'], TRACKNUMBER: ['1'] } }, { fields: { TITLE: ['Two (Remix)'], TRACKNUMBER: ['2'] } }],
  };

  it('suggests only values that differ from the cells, for matched songs', () => {
    const s = suggestionsFor({}, rows.slice(0, 3), release, { 1: 0, 2: 1, 3: null });
    expect(s).toEqual({
      1: { DATE: '2020', GENRE: 'Synthwave; Electronic', TRACKNUMBER: '1' },
      2: { ALBUM: 'Night Drive', DATE: '2020', GENRE: 'Synthwave; Electronic', TITLE: 'Two (Remix)', TRACKNUMBER: '2' },
    });
    expect(countSuggestions(s)).toBe(8);
    expect(suggestedFields(s)).toEqual(['DATE', 'GENRE', 'TRACKNUMBER', 'ALBUM', 'TITLE']);
    // A value already typed into the table is not suggested again.
    expect(suggestionsFor({ 1: { DATE: '2020' } }, rows.slice(0, 1), release, { 1: 0 })[1].DATE).toBeUndefined();
  });

  it('accepts or rejects suggestions per cell, per selection or all at once', () => {
    const s = { 1: { DATE: '2020', GENRE: 'Synthwave' }, 2: { DATE: '2020' } };
    const sel = takeSuggestions(s, rows, [{ row: 0, field: 'DATE' }, { row: 1, field: 'DATE' }, { row: 2, field: 'DATE' }]);
    expect(sel.taken).toEqual([{ row: 0, field: 'DATE', text: '2020' }, { row: 1, field: 'DATE', text: '2020' }]);
    expect(sel.rest).toEqual({ 1: { GENRE: 'Synthwave' } });
    expect(takeSuggestions(s, rows, null).rest).toEqual({});
    expect(takeSuggestions(s, rows, null).taken).toHaveLength(3);
  });

  it('lets a hand edit replace a suggestion, and a new lookup replace an old one', () => {
    const s = { 1: { DATE: '2020', GENRE: 'Synthwave' } };
    expect(dropSuggestions(s, [{ trackId: 1, field: 'DATE' }])).toEqual({ 1: { GENRE: 'Synthwave' } });
    expect(dropSuggestions(s, [{ trackId: 1, field: 'DATE' }, { trackId: 1, field: 'GENRE' }])).toEqual({});
    expect(dropSuggestions(s, [{ trackId: 9, field: 'DATE' }])).toBe(s);
    expect(mergeSuggestions(s, { 1: { DATE: '2021' }, 2: { TITLE: 'x' } })).toEqual({ 1: { DATE: '2021', GENRE: 'Synthwave' }, 2: { TITLE: 'x' } });
  });

  it('reads numbers and lengths', () => {
    expect(leadingNumber('3/12')).toBe(3);
    expect(leadingNumber(' 07')).toBe(7);
    expect(leadingNumber('A1')).toBeNull();
    expect(formatLength(185.4)).toBe('3:05');
    expect(formatLength(undefined)).toBe('');
  });

  it('saves covers with or without cell edits', () => {
    const cover = { source: 'musicbrainz', releaseId: 'r' };
    expect(saveItems({ 1: { DATE: '2020' } }, { 1: cover, 2: cover })).toEqual([
      { trackId: 1, set: { DATE: ['2020'] }, cover },
      { trackId: 2, cover },
    ]);
  });
});
