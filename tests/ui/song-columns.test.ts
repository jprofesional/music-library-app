import { describe, expect, it } from 'vitest';
import type { Track } from '../../src/ui/api';
import { columnValue, moveColumn, nextSort, setWidth, sortTracks, toggleColumn } from '../../src/ui/song-columns';

const track = (id: number, over: Partial<Track>): Track => ({
  id, path: `/m/${id}.mp3`, rel_path: `A/${id}.mp3`, filename: `${id}.mp3`, title: null, artist: null, album: null, album_artist: null,
  album_id: null, track_no: null, disc_no: null, year: null, genre: null, duration: null, format: 'mp3', bitrate: null, ...over,
});

describe('song list columns', () => {
  const list = [track(1, { title: 'b', year: 2001 }), track(2, { title: 'A', year: null }), track(3, { title: 'c', year: 1999 }), track(4, { title: 'a2', year: 2001 })];

  it('sorts in the page with blanks last and ties in list order', () => {
    expect(sortTracks(list, { key: 'title', dir: 'asc' }).map((t) => t.id)).toEqual([2, 4, 1, 3]);
    expect(sortTracks(list, { key: 'year', dir: 'desc' }).map((t) => t.id)).toEqual([1, 4, 3, 2]);
    expect(sortTracks(list, { key: 'year', dir: 'asc' }).map((t) => t.id)).toEqual([3, 1, 4, 2]);
    expect(sortTracks(list, null)).toBe(list);
  });

  it('sorts tag columns by number when the values are numbers', () => {
    const tags = { 1: { bpm: ['120'] }, 2: { bpm: ['95'] }, 3: { bpm: ['100'] } };
    expect(sortTracks(list, { key: 'tag:bpm', dir: 'asc' }, tags).map((t) => t.id)).toEqual([2, 3, 1, 4]);
    expect(columnValue('tag:mood', list[0], { 1: { mood: ['calm', 'warm'] } })).toBe('calm; warm');
    expect(columnValue('folder', list[0])).toBe('A');
  });

  it('cycles header clicks: one way, the other way, then (in pages that allow it) the list order', () => {
    expect(nextSort(null, 'title', true)).toEqual({ key: 'title', dir: 'asc' });
    expect(nextSort({ key: 'title', dir: 'asc' }, 'title', true)).toEqual({ key: 'title', dir: 'desc' });
    expect(nextSort({ key: 'title', dir: 'desc' }, 'title', true)).toBeNull();
    expect(nextSort({ key: 'title', dir: 'desc' }, 'title', false)).toEqual({ key: 'title', dir: 'asc' });
    expect(nextSort({ key: 'title', dir: 'asc' }, 'added', false)).toEqual({ key: 'added', dir: 'desc' }); // newest first
  });

  it('moves, shows, hides and resizes columns', () => {
    const cols = ['title', 'artist', 'album'].map((id) => ({ id, width: null }));
    expect(moveColumn(cols, 0, 3).map((c) => c.id)).toEqual(['artist', 'album', 'title']);
    expect(moveColumn(cols, 2, 0).map((c) => c.id)).toEqual(['album', 'title', 'artist']);
    expect(moveColumn(cols, 1, 2)).toBe(cols);
    expect(toggleColumn(cols, 'artist').map((c) => c.id)).toEqual(['title', 'album']);
    expect(toggleColumn(cols, 'tag:mood').at(-1)).toEqual({ id: 'tag:mood', width: null });
    expect(toggleColumn([cols[0]], 'title')).toEqual([cols[0]]); // the last column stays
    expect(setWidth(cols, 'artist', 12)[1].width).toBe(50);
  });
});
