import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { openDatabase, type DB } from '../../src/core/db.js';
import { createApp } from '../../src/core/server.js';
import { writeSampleLibrary } from '../helpers/fixtures.js';

let dir: string;
let db: DB;
let app: FastifyInstance;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'mla-api-'));
  writeSampleLibrary(join(dir, 'music'));
  db = openDatabase(':memory:');
  ({ app } = createApp({ db }));
  const add = await app.inject({ method: 'POST', url: '/api/folders', payload: { path: join(dir, 'music') } });
  expect(add.statusCode).toBe(200);
  await app.inject({ method: 'POST', url: '/api/scan' });
  for (let i = 0; i < 50; i++) {
    const s = (await app.inject({ url: '/api/scan/status' })).json();
    if (s.state === 'idle' && s.finishedAt) break;
    await new Promise((r) => setTimeout(r, 50));
  }
});

afterAll(async () => {
  await app.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const find = async (body: object) => (await app.inject({ method: 'POST', url: '/api/search', payload: body })).json();
const titles = (res: { songs?: { items: { title: string | null; filename: string }[] } }) =>
  res.songs!.items.map((s) => s.title ?? s.filename).sort();

describe('search', () => {
  it('free text matches title, artist, comment, lyrics, custom tags and file names', async () => {
    expect(titles(await find({ q: 'velvet', types: ['song'] }))).toEqual(['Velvet Circuit']);
    expect(titles(await find({ q: 'driving', types: ['song'] }))).toEqual(['Velvet Circuit']); // COMM
    expect(titles(await find({ q: 'luna', types: ['song'] }))).toEqual(['Canción del Río']); // USLT lyrics
    expect(titles(await find({ q: 'vinyl', types: ['song'] }))).toEqual(['Velvet Circuit']); // TXXX:SOURCE
    expect(titles(await find({ q: 'melancholic', types: ['song'] }))).toEqual(['Midnight Harbor']); // TXXX:MOOD
    expect(titles(await find({ q: 'untagged', types: ['song'] }))).toEqual(['untagged_track_42.mp3']); // file name
    expect(titles(await find({ q: 'Unsorted', types: ['song'] }))).toEqual(['untagged_track_42.mp3']); // folder
  });

  it('ignores accents and case, matches word prefixes, requires all words', async () => {
    expect(titles(await find({ q: 'CANCION rio', types: ['song'] }))).toEqual(['Canción del Río']);
    expect(titles(await find({ q: 'harb', types: ['song'] }))).toEqual(['Lantern Song', 'Midnight Harbor']); // label Harbor Records
    expect(titles(await find({ q: 'harbor lantern', types: ['song'] }))).toEqual(['Lantern Song']);
    expect((await find({ q: '"*()', types: ['song'] })).songs.total).toBe(6); // punctuation only = no text filter
  });

  it('can leave the counts out of the first page and give them in a second request', async () => {
    const page = await find({ types: ['song', 'album'], limit: 2, counts: false });
    expect(page.songs).toMatchObject({ total: null, more: true });
    expect(page.songs.items).toHaveLength(2);
    expect(page.albums).toMatchObject({ total: null, more: true });
    const last = await find({ types: ['song'], limit: 2, offset: 4, counts: false });
    expect(last.songs).toMatchObject({ more: false });
    const counts = (await app.inject({ method: 'POST', url: '/api/search/counts', payload: { types: ['song', 'album'] } })).json();
    expect(counts).toEqual({ songs: 6, albums: 3 });
    expect((await find({ types: ['song'] })).songs).toMatchObject({ total: 6, more: false });
    const synth = (await app.inject({ method: 'POST', url: '/api/search/counts', payload: { q: 'synthwave', types: ['song'] } })).json();
    expect(synth).toEqual({ songs: 2 });
  });

  it('filters by tag values (OR within a tag, AND across tags) and numeric ranges', async () => {
    expect(titles(await find({ types: ['song'], filters: [{ key: 'mood', values: ['energetic', 'calm'] }] }))).toEqual([
      'Chrome Sunset', 'Lantern Song', 'Velvet Circuit',
    ]);
    expect(
      titles(await find({ types: ['song'], filters: [{ key: 'mood', values: ['energetic'] }, { key: 'artist', values: ['Neon Fields'] }] })),
    ).toEqual(['Velvet Circuit']);
    expect(titles(await find({ types: ['song'], filters: [{ key: 'bpm', min: 100, max: 115 }] }))).toEqual(['Chrome Sunset']);
    expect(titles(await find({ types: ['song'], filters: [{ key: 'year', max: 2000 }] }))).toEqual(['Canción del Río']);
    expect(titles(await find({ q: 'synthwave', types: ['song'], filters: [{ key: 'TXXX:SOURCE', values: ['vinyl rip'] }] }))).toEqual([
      'Velvet Circuit',
    ]);
  });

  it('matches songs without a tag with "blank", alone or with values', async () => {
    const all = titles(await find({ types: ['song'], limit: 100 }));
    const withGenre = titles(await find({ types: ['song'], filters: [{ key: 'genre', values: ['Indie Folk', 'Synthwave', 'Flamenco'] }] }));
    const blank = titles(await find({ types: ['song'], filters: [{ key: 'genre', blank: true }] }));
    expect(blank.length).toBeGreaterThan(0);
    expect([...blank, ...withGenre].sort()).toEqual(all);
    expect(titles(await find({ types: ['song'], filters: [{ key: 'genre', blank: true, values: ['Flamenco'] }] }))).toEqual(
      [...blank, 'Canción del Río'].sort(),
    );
  });

  it('leaves out songs by value, blank and range, alone or with included values (FR-90)', async () => {
    const kept = async (...filters: object[]) => titles(await find({ types: ['song'], filters }));
    expect(await kept({ key: 'genre', exclude: ['Synthwave', 'Flamenco'] })).toEqual(['Lantern Song', 'Midnight Harbor', 'untagged_track_42.mp3']);
    expect(await kept({ key: 'genre', exclude: ['Synthwave'], excludeBlank: true })).toEqual(['Canción del Río', 'Lantern Song', 'Midnight Harbor']);
    // Songs without a year stay when a range of years is left out.
    expect(await kept({ key: 'year', min: 2019, max: 2021, excludeRange: true })).toEqual(['Canción del Río', 'untagged_track_42.mp3']);
    expect(await kept({ key: 'year', min: 2020, excludeRange: true })).toEqual([
      'Canción del Río', 'Lantern Song', 'Midnight Harbor', 'untagged_track_42.mp3',
    ]);
    // Included and excluded in one filter: a range without one of its years.
    expect(await kept({ key: 'year', min: 1990, max: 2020, exclude: ['2019'] })).toEqual(['Canción del Río']);
    expect(await kept({ key: 'mood', values: ['energetic', 'calm'] }, { key: 'artist', exclude: ['Neon Fields'] })).toEqual([
      'Chrome Sunset', 'Lantern Song',
    ]);
    expect(titles(await find({ q: 'harbor', types: ['song'], filters: [{ key: 'mood', exclude: ['calm'] }] }))).toEqual(['Midnight Harbor']);
    const albums = await find({ types: ['album'], filters: [{ key: 'genre', exclude: ['Synthwave'] }] });
    expect(albums.albums.items.map((a: { name: string }) => a.name).sort()).toEqual(['Live at the Pier', 'Raíces']);
    // A song with an included and an excluded value is left out.
    const both = db.prepare("INSERT INTO tags(track_id, key, value) SELECT id, 'genre', 'Christmas' FROM tracks WHERE title = 'Lantern Song' RETURNING rowid AS id").get() as { id: number };
    expect(await kept({ key: 'genre', values: ['Indie Folk'], exclude: ['Christmas'] })).toEqual(['Midnight Harbor']);
    db.prepare('DELETE FROM tags WHERE rowid = ?').run(both.id);
  });

  it('counts filter values without the excluded songs, but keeps the count of the excluded values', async () => {
    const values = async (key: string, body: object) =>
      (await app.inject({ method: 'POST', url: `/api/tags/${key}/values`, payload: body })).json().values as { value: string; count: number }[];
    const filters = [{ key: 'genre', exclude: ['Synthwave'] }];
    expect((await values('mood', { filters })).map((v) => v.value).sort()).toEqual(['calm', 'melancholic', 'nostalgic']);
    expect(await values('genre', { filters })).toContainEqual({ value: 'Synthwave', count: 2 });
    const { blank } = (await app.inject({ method: 'POST', url: '/api/tags/composer/blank', payload: { filters } })).json();
    expect(blank).toBe(2);
  });

  it('finds the songs that are in an album, or are not, with their counts (FR-89)', async () => {
    const choice = (value: string) => ({ key: '@inalbum', values: [value] });
    expect(titles(await find({ types: ['song'], filters: [choice('out')] }))).toEqual(['untagged_track_42.mp3']);
    expect((await find({ types: ['song', 'album'], filters: [choice('in')] }))).toMatchObject({ songs: { total: 5 }, albums: { total: 3 } });
    expect((await find({ types: ['album'], filters: [choice('out')] })).albums.total).toBe(0);
    const counts = async (body: object) => (await app.inject({ method: 'POST', url: '/api/tags/@inalbum/values', payload: body })).json().values;
    expect(await counts({})).toEqual([{ value: 'in', count: 5 }, { value: 'out', count: 1 }]);
    // Within the search, but not its own choice.
    expect(await counts({ filters: [choice('out'), { key: 'genre', exclude: ['Synthwave'] }] })).toEqual([
      { value: 'in', count: 3 }, { value: 'out', count: 1 },
    ]);
  });

  it('lists the ids of every matching song, in the search order', async () => {
    const res = (await app.inject({ method: 'POST', url: '/api/search/ids', payload: { filters: [{ key: 'genre', values: ['Synthwave'] }], sort: 'title' } })).json();
    expect(res.total).toBe(2);
    const songs = (await find({ types: ['song'], filters: [{ key: 'genre', values: ['Synthwave'] }], sort: 'title' })).songs.items;
    expect(res.ids).toEqual(songs.map((s: { id: number }) => s.id));
  });

  it('returns albums, songs or both', async () => {
    const both = await find({ q: 'synthwave' });
    expect(both.songs.total).toBe(2);
    expect(both.albums.items).toEqual([expect.objectContaining({ name: 'Synthwave Nights Vol. 2', matched_tracks: 2, track_count: 2 })]);

    const albumsOnly = await find({ q: 'velvet', types: ['album'] });
    expect(albumsOnly.songs).toBeUndefined();
    expect(albumsOnly.albums.items.map((a: { name: string }) => a.name)).toEqual(['Synthwave Nights Vol. 2']);

    const all = await find({ types: ['album'] });
    expect(all.albums.total).toBe(3); // untagged file has no album
  });

  it('paginates', async () => {
    const page1 = await find({ types: ['song'], limit: 4, offset: 0 });
    const page2 = await find({ types: ['song'], limit: 4, offset: 4 });
    expect(page1.songs.total).toBe(6);
    expect(page1.songs.items).toHaveLength(4);
    expect(page2.songs.items).toHaveLength(2);
  });
});

describe('tags and settings', () => {
  it('lists tag keys with labels and the configured filter keys', async () => {
    const res = (await app.inject({ url: '/api/tags' })).json();
    const keys = Object.fromEntries(res.keys.map((k: { key: string }) => [k.key, k]));
    expect(keys.mood).toMatchObject({ label: 'Mood', trackCount: 5, numeric: false });
    expect(keys.bpm).toMatchObject({ label: 'BPM', numeric: true });
    expect(keys['TXXX:SOURCE']).toMatchObject({ label: 'SOURCE (custom)' });
    expect(res.filterKeys).toContain('genre');
  });

  it('lists tag values with counts and numeric range', async () => {
    const res = (await app.inject({ url: '/api/tags/genre/values' })).json();
    expect(res.values).toEqual([
      { value: 'Indie Folk', count: 2 },
      { value: 'Synthwave', count: 2 },
      { value: 'Flamenco', count: 1 },
    ]);
    const filtered = (await app.inject({ url: '/api/tags/genre/values?prefix=synth' })).json();
    expect(filtered.values).toEqual([{ value: 'Synthwave', count: 2 }]);
    const bpm = (await app.inject({ url: '/api/tags/bpm/values' })).json();
    expect(bpm.range).toEqual({ min: 76, max: 118 });
  });

  it('sorts tag values by count or name, either way, and counts songs without the tag', async () => {
    const values = async (q: string) => (await app.inject({ url: `/api/tags/genre/values?${q}` })).json();
    const names = (r: { values: { value: string }[] }) => r.values.map((v) => v.value);
    expect(names(await values('sort=count&dir=asc'))).toEqual(['Flamenco', 'Indie Folk', 'Synthwave']);
    expect(names(await values('sort=name&dir=asc'))).toEqual(['Flamenco', 'Indie Folk', 'Synthwave']);
    expect(names(await values('sort=name&dir=desc'))).toEqual(['Synthwave', 'Indie Folk', 'Flamenco']);
    const total = (await find({ types: ['song'] })).songs.total;
    expect((await values('')).blank).toBe(total - 5);
    // Numeric tags sort by value, not as text.
    const bpm = (await (await app.inject({ url: '/api/tags/bpm/values?sort=name&dir=asc' })).json()).values.map((v: { value: string }) => Number(v.value));
    expect(bpm).toEqual([...bpm].sort((a, b) => a - b));
    expect((await app.inject({ url: '/api/tags/genre/values?sort=random' })).statusCode).toBe(400);
  });

  it('counts filter values within the search: text and other filters, not the filter\'s own selection', async () => {
    const scoped = async (key: string, body: object) =>
      (await app.inject({ method: 'POST', url: `/api/tags/${key}/values`, payload: body })).json();
    const blank = async (key: string, body: object) =>
      (await app.inject({ method: 'POST', url: `/api/tags/${key}/blank`, payload: body })).json().blank;
    const synthwave = { key: 'genre', values: ['Synthwave'] };
    // Mood within the Synthwave songs only; values no Synthwave song has are left out.
    expect((await scoped('mood', { filters: [synthwave] })).values).toEqual([{ value: 'energetic', count: 2 }]);
    // Genre ignores its own selection, so other genres can still be added, but follows the text search.
    expect((await scoped('genre', { filters: [synthwave] })).values).toHaveLength(3);
    expect((await scoped('genre', { q: 'harbor', filters: [synthwave] })).values).toEqual([{ value: 'Indie Folk', count: 2 }]);
    // Blank: songs without a composer among the Indie Folk songs, and among all songs.
    expect(await blank('composer', { filters: [{ key: 'genre', values: ['Indie Folk'] }] })).toBe(1);
    expect(await blank('composer', {})).toBe(4);
    // With nothing selected, the same counts as the plain list.
    expect((await scoped('genre', {})).values).toEqual((await app.inject({ url: '/api/tags/genre/values' })).json().values);
    expect((await app.inject({ method: 'POST', url: '/api/tags/genre/values', payload: { sort: 'random' } })).statusCode).toBe(400);
  });

  it('saves the filter keys', async () => {
    await app.inject({ method: 'PUT', url: '/api/settings/filters', payload: { filterKeys: ['mood', 'TXXX:SOURCE'] } });
    expect((await app.inject({ url: '/api/tags' })).json().filterKeys).toEqual(['mood', 'TXXX:SOURCE']);
  });
});

describe('tracks, albums and streaming', () => {
  const firstSong = async (q: string) => (await find({ q, types: ['song'] })).songs.items[0];

  it('returns a track with all its tags', async () => {
    const song = await firstSong('velvet');
    const track = (await app.inject({ url: `/api/tracks/${song.id}` })).json();
    expect(track.tags).toEqual(expect.arrayContaining([{ key: 'TXXX:SOURCE', label: 'SOURCE (custom)', value: 'vinyl rip' }]));
  });

  it('returns an album with its tracks in order', async () => {
    const album = (await find({ q: 'pier', types: ['album'] })).albums.items[0];
    const res = (await app.inject({ url: `/api/albums/${album.id}` })).json();
    expect(res.tracks.map((t: { title: string }) => t.title)).toEqual(['Midnight Harbor', 'Lantern Song']);
  });

  it('streams audio with range support', async () => {
    const song = await firstSong('velvet');
    const full = await app.inject({ url: `/api/tracks/${song.id}/stream` });
    expect(full.statusCode).toBe(200);
    expect(full.headers['content-type']).toBe('audio/mpeg');
    const part = await app.inject({ url: `/api/tracks/${song.id}/stream`, headers: { range: 'bytes=0-99' } });
    expect(part.statusCode).toBe(206);
    expect(part.headers['content-range']).toMatch(/^bytes 0-99\/\d+$/);
    expect(part.rawPayload.length).toBe(100);
  });
});

describe('playlists', () => {
  it('creates, fills, reorders and deletes a playlist', async () => {
    const pl = (await app.inject({ method: 'POST', url: '/api/playlists', payload: { name: 'Road trip' } })).json();
    const songs = (await find({ q: 'synthwave', types: ['song'], sort: 'title' })).songs.items;
    const add = await app.inject({ method: 'POST', url: `/api/playlists/${pl.id}/items`, payload: { trackIds: songs.map((s: { id: number }) => s.id) } });
    expect(add.json()).toEqual({ added: 2 });

    let full = (await app.inject({ url: `/api/playlists/${pl.id}` })).json();
    expect(full.items.map((i: { title: string }) => i.title)).toEqual(['Chrome Sunset', 'Velvet Circuit']);

    await app.inject({ method: 'PUT', url: `/api/playlists/${pl.id}/items`, payload: { itemIds: full.items.map((i: { item_id: number }) => i.item_id).reverse() } });
    full = (await app.inject({ url: `/api/playlists/${pl.id}` })).json();
    expect(full.items.map((i: { title: string }) => i.title)).toEqual(['Velvet Circuit', 'Chrome Sunset']);

    await app.inject({ method: 'DELETE', url: `/api/playlists/${pl.id}/items/${full.items[0].item_id}` });
    expect((await app.inject({ url: `/api/playlists/${pl.id}` })).json().track_count).toBe(1);

    expect((await app.inject({ method: 'DELETE', url: `/api/playlists/${pl.id}` })).statusCode).toBe(200);
    expect((await app.inject({ url: `/api/playlists/${pl.id}` })).statusCode).toBe(404);
  });
});

describe('security options', () => {
  it('requires the token and an allowed Host when configured', async () => {
    const secured = createApp({ db, token: 'secret-token', allowedHosts: ['127.0.0.1', 'localhost', '[::1]'] }).app;
    const ok = { host: '127.0.0.1:1234' };
    expect((await secured.inject({ url: '/api/health', headers: ok })).statusCode).toBe(401);
    expect((await secured.inject({ url: '/api/health', headers: { ...ok, 'x-mla-token': 'secret-token' } })).statusCode).toBe(200);
    expect((await secured.inject({ url: '/api/health?token=secret-token', headers: ok })).statusCode).toBe(200);
    expect((await secured.inject({ url: '/api/health?token=secret-token', headers: { host: 'evil.example:1234' } })).statusCode).toBe(403);
    // Any port of an allowed host name (Docker can publish the core on another port); other names are refused.
    for (const host of ['localhost:5173', '[::1]:4610', 'LOCALHOST', '127.0.0.1'])
      expect((await secured.inject({ url: '/api/health?token=secret-token', headers: { host } })).statusCode).toBe(200);
    for (const host of ['127.0.0.1.evil.example', 'localhost.evil.example:1234', '192.168.1.10:4610'])
      expect((await secured.inject({ url: '/api/health?token=secret-token', headers: { host } })).statusCode).toBe(403);
    await secured.close();
  });

  it('rejects adding a folder that does not exist', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/folders', payload: { path: join(dir, 'nope') } });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('FOLDER_NOT_FOUND');
  });
});

const LIST_DEFAULTS = {
  filterSort: { by: 'count', countDir: 'desc', nameDir: 'asc' },
  filterSortByKey: {},
  editorFields: ['TITLE', 'ALBUM', 'ARTIST', 'GENRE', 'DATE', 'TRACKNUMBER', 'MOOD', 'BPM'],
  colorScheme: 'system',
  accent: 'blue',
  customColors: null,
  onlineLookup: false,
  songColumns: ['title', 'artist', 'album', 'year', 'time'].map((id) => ({ id, width: null })),
  songSort: { key: 'artist', dir: 'asc' },
  albumSort: 'artist',
};

describe('UI settings', () => {
  it('defaults to the system language and stores changes', async () => {
    expect((await app.inject({ url: '/api/settings/ui' })).json()).toEqual({ language: 'system', volume: 1, autoUpdate: true, renamePattern: '{albumartist}/{album}/{track:2} - {title}', ...LIST_DEFAULTS });
    const res = await app.inject({ method: 'PUT', url: '/api/settings/ui', payload: { language: 'es' } });
    expect(res.json()).toEqual({ language: 'es', volume: 1, autoUpdate: true, renamePattern: '{albumartist}/{album}/{track:2} - {title}', ...LIST_DEFAULTS });
    await app.inject({ method: 'PUT', url: '/api/settings/ui', payload: { volume: 0.4 } });
    expect((await app.inject({ url: '/api/settings/ui' })).json()).toEqual({ language: 'es', volume: 0.4, autoUpdate: true, renamePattern: '{albumartist}/{album}/{track:2} - {title}', ...LIST_DEFAULTS });
  });

  it('stores the automatic updates setting', async () => {
    const res = await app.inject({ method: 'PUT', url: '/api/settings/ui', payload: { autoUpdate: false } });
    expect(res.json()).toMatchObject({ autoUpdate: false });
    expect((await app.inject({ url: '/api/settings/ui' })).json()).toMatchObject({ autoUpdate: false });
    await app.inject({ method: 'PUT', url: '/api/settings/ui', payload: { autoUpdate: true } });
    expect((await app.inject({ url: '/api/settings/ui' })).json()).toMatchObject({ autoUpdate: true });
  });

  it('stores the color scheme and accent, and rejects unknown values', async () => {
    const put = (payload: object) => app.inject({ method: 'PUT', url: '/api/settings/ui', payload });
    expect((await put({ colorScheme: 'hc-light', accent: '#12ab9f' })).json()).toMatchObject({ colorScheme: 'hc-light', accent: '#12ab9f' });
    expect((await put({ accent: 'green' })).json()).toMatchObject({ colorScheme: 'hc-light', accent: 'green' });
    expect((await put({ colorScheme: 'sepia' })).statusCode).toBe(400);
    expect((await put({ accent: 'red; background: url(x)' })).statusCode).toBe(400);
    expect((await app.inject({ url: '/api/settings/ui' })).json()).toMatchObject({ colorScheme: 'hc-light', accent: 'green' });
    const custom = { background: '#0b1d2a', sections: '#12324a', borders: '#2a5578' };
    expect((await put({ colorScheme: 'custom', customColors: custom })).json()).toMatchObject({ colorScheme: 'custom', customColors: custom });
    expect((await put({ customColors: { ...custom, borders: 'red' } })).statusCode).toBe(400);
    expect((await put({ customColors: { background: '#000000' } })).statusCode).toBe(400);
    await put({ colorScheme: 'system', accent: 'blue', customColors: null });
  });

  it('stores filter sorting and the tag editor fields', async () => {
    const patch = {
      filterSort: { by: 'name', countDir: 'asc', nameDir: 'desc' },
      filterSortByKey: { genre: { by: 'name', dir: 'asc' }, 'TXXX:SOURCE': { by: 'count', dir: 'desc' } },
      editorFields: ['TITLE', 'ALBUMARTIST', 'MY CUSTOM'],
    };
    expect((await app.inject({ method: 'PUT', url: '/api/settings/ui', payload: patch })).json()).toMatchObject(patch);
    expect((await app.inject({ url: '/api/settings/ui' })).json()).toMatchObject(patch);
    await app.inject({ method: 'PUT', url: '/api/settings/ui', payload: LIST_DEFAULTS });
  });

  it('rejects invalid values', async () => {
    const put = (payload: object) => app.inject({ method: 'PUT', url: '/api/settings/ui', payload });
    expect((await put({ filterSort: { by: 'name', countDir: 'up', nameDir: 'asc' } })).statusCode).toBe(400);
    expect((await put({ filterSort: { by: 'name' } })).statusCode).toBe(400);
    expect((await put({ filterSortByKey: { genre: { by: 'size', dir: 'asc' } } })).statusCode).toBe(400);
    expect((await put({ editorFields: ['title'] })).statusCode).toBe(400);
    expect((await put({ editorFields: ['TITLE', 'TITLE'] })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PUT', url: '/api/settings/ui', payload: { language: '../etc' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PUT', url: '/api/settings/ui', payload: { volume: 3 } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PUT', url: '/api/settings/ui', payload: { autoUpdate: 'maybe' } })).statusCode).toBe(400);
    // Unknown properties are dropped (Fastify's default), never stored.
    expect((await app.inject({ method: 'PUT', url: '/api/settings/ui', payload: { other: 1 } })).json()).not.toHaveProperty('other');
  });
});

describe('song list columns (BL-5)', () => {
  const songs = async (songSort: object) =>
    ((await find({ types: ['song'], songSort })).songs.items as { title: string | null; filename: string }[]).map((s) => s.title ?? s.filename);

  it('sorts songs by any column, both ways, with blanks last', async () => {
    expect(await songs({ key: 'title', dir: 'asc' })).toEqual([
      'Canción del Río', 'Chrome Sunset', 'Lantern Song', 'Midnight Harbor', 'untagged_track_42.mp3', 'Velvet Circuit',
    ]);
    // Songs with no year stay last in both directions.
    const byYear = await songs({ key: 'year', dir: 'desc' });
    expect(byYear.slice(0, 2).sort()).toEqual(['Chrome Sunset', 'Velvet Circuit']);
    expect(byYear.at(-1)).toBe('untagged_track_42.mp3');
    expect((await songs({ key: 'year', dir: 'asc' })).at(-1)).toBe('untagged_track_42.mp3');
    expect((await songs({ key: 'genre', dir: 'asc' }))[0]).toBe('Canción del Río'); // Flamenco
  });

  it('sorts by any tag: numbers as numbers, text as text', async () => {
    expect(await songs({ key: 'tag:bpm', dir: 'asc' })).toEqual([
      'Lantern Song', 'Midnight Harbor', 'Chrome Sunset', 'Velvet Circuit', expect.anything(), expect.anything(),
    ]);
    const byMood = await songs({ key: 'tag:mood', dir: 'desc' });
    expect(byMood.slice(0, 2)).toEqual(['Canción del Río', 'Midnight Harbor']); // nostalgic, melancholic
    expect(byMood.at(-1)).toBe('untagged_track_42.mp3');
  });

  it('sorts the whole library by a tag (fast path) in the same order as a filtered list', async () => {
    // Matches every song, but takes the normal path.
    const all = { key: 'genre', values: ['Indie Folk', 'Synthwave', 'Flamenco'], blank: true };
    const names = (items: { title: string | null; filename: string }[]) => items.map((x) => x.title ?? x.filename);
    for (const songSort of [{ key: 'tag:mood', dir: 'asc' }, { key: 'tag:mood', dir: 'desc' }, { key: 'tag:bpm', dir: 'asc' }, { key: 'tag:bpm', dir: 'desc' }]) {
      const fast = await songs(songSort);
      const ids = ((await find({ types: ['song'], songSort, filters: [all] })).songs.items as { title: string | null; filename: string }[]).map((x) => x.title ?? x.filename);
      expect(fast).toEqual(ids);
      // Paging across the end of the songs with a value gives the same list.
      const page1 = (await find({ types: ['song'], songSort, limit: 4 })).songs.items;
      const page2 = (await find({ types: ['song'], songSort, limit: 4, offset: 4 })).songs.items;
      expect([...page1, ...page2].map((x: { title: string | null; filename: string }) => x.title ?? x.filename)).toEqual(fast);
      // The same with exclusions, which take the fast path too (BL-32).
      const without = [{ key: 'genre', exclude: ['Synthwave'] }, { key: 'year', min: 1990, max: 1999, excludeRange: true }];
      const kept = names((await find({ types: ['song'], songSort, filters: without })).songs.items);
      expect(kept).toHaveLength(3);
      expect(kept).toEqual(names((await find({ types: ['song'], songSort, filters: [all, ...without.slice(1), { key: 'artist', exclude: ['Neon Fields', 'Pulse Driver'] }] })).songs.items));
      const pages = [];
      for (const offset of [0, 1, 2]) pages.push(...(await find({ types: ['song'], songSort, filters: without, limit: 1, offset })).songs.items);
      expect(names(pages)).toEqual(kept);
    }
    // A condition that names the songs to keep ("has a composer", "not in an album").
    for (const filters of [[{ key: 'composer', excludeBlank: true }], [{ key: '@inalbum', values: ['out'] }], [{ key: '@inalbum', values: ['in'] }]]) {
      const songSort = { key: 'tag:bpm', dir: 'asc' };
      const fast = names((await find({ types: ['song'], songSort, filters })).songs.items);
      expect(fast).toEqual(names((await find({ types: ['song'], songSort, filters: [...filters, all] })).songs.items));
      expect(fast.length).toBeGreaterThan(0);
    }
  });

  it('dates songs when they are added and sorts by it', async () => {
    const res = (await find({ types: ['song'], songSort: { key: 'added', dir: 'desc' } })).songs.items as { added_at: number }[];
    expect(res.every((s) => Math.abs(s.added_at - Date.now() / 1000) < 600)).toBe(true);
  });

  it('returns tag values for the listed songs, and rejects unknown columns', async () => {
    const ids = (await find({ types: ['song'], songSort: { key: 'title', dir: 'asc' } })).songs.items.map((s: { id: number }) => s.id);
    const res = await app.inject({ method: 'POST', url: '/api/tracks/tag-values', payload: { ids, keys: ['mood', 'TXXX:SOURCE', 'source'] } });
    expect(res.statusCode).toBe(200);
    const values = res.json().values as Record<number, Record<string, string[]>>;
    expect(values[ids[0]]).toMatchObject({ mood: ['nostalgic'] });
    expect(Object.values(values).filter((v) => v.mood)).toHaveLength(5);
    expect((await app.inject({ method: 'POST', url: '/api/search', payload: { songSort: { key: 'drop table', dir: 'asc' } } })).statusCode).toBe(400);
  });

  it('stores the column layout and both sorts, and rejects invalid layouts', async () => {
    const layout = { songColumns: [{ id: 'title', width: 240 }, { id: 'tag:mood', width: null }], songSort: { key: 'tag:mood', dir: 'desc' }, albumSort: 'year' };
    const res = await app.inject({ method: 'PUT', url: '/api/settings/ui', payload: layout });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject(layout);
    for (const bad of [{ songColumns: [] }, { songColumns: [{ id: 'nope', width: null }] }, { songColumns: [{ id: 'title', width: 5 }] }, { albumSort: 'title' }]) {
      expect((await app.inject({ method: 'PUT', url: '/api/settings/ui', payload: bad })).statusCode).toBe(400);
    }
  });
});

describe('folder filter counts within a search (FR-19)', () => {
  it('counts the folder tree and found folders within the search text and other filters', async () => {
    const tree = (body: object) => app.inject({ method: 'POST', url: '/api/folder-tree', payload: body }).then((r) => r.json());
    const music = join(dir, 'music');
    expect((await tree({ q: 'midnight' })).folders.map((f: { songs: number }) => f.songs)).toEqual([1]);
    const children = (await tree({ parent: music, filters: [{ key: 'genre', values: ['Synthwave'] }] })).folders;
    expect(children.map((f: { name: string; songs: number }) => [f.name, f.songs])).toEqual([
      ['Aurora Lane', 0], ['Compilations', 2], ['Marisol Vega', 0], ['Unsorted', 0],
    ]);
    expect((await tree({ find: 'raices', q: 'luna' })).folders.map((f: { songs: number }) => f.songs)).toEqual([1]);
    // Without text or other filters: the whole library's counts.
    expect((await tree({ filters: [{ key: '@folder', values: [music] }] })).folders[0].songs).toBe(6);
    expect((await app.inject({ method: 'POST', url: '/api/folder-tree', payload: { find: 'x'.repeat(201) } })).statusCode).toBe(400);
  });
});

describe('removing a library folder (BL-31)', () => {
  it('hides its songs at once, deletes them in the background and carries on after a restart', async () => {
    const music = join(dir, 'removal');
    writeSampleLibrary(music);
    const file = join(dir, 'removal.db');
    let own = openDatabase(file);
    let server = createApp({ db: own, readWorkers: 0 }).app;
    const { id } = (await server.inject({ method: 'POST', url: '/api/folders', payload: { path: music } })).json();
    await server.inject({ method: 'POST', url: '/api/scan' });
    for (let i = 0; i < 50 && !(await server.inject({ url: '/api/scan/status' })).json().finishedAt; i++) {
      await new Promise((r) => setTimeout(r, 50));
    }

    // The app closes right after removing it: the folder is marked, its songs are not deleted yet.
    own.prepare("UPDATE folders SET removed_at = datetime('now') WHERE id = ?").run(id);
    await server.close();
    own.close();

    own = openDatabase(file);
    expect(own.prepare('SELECT count(*) AS n FROM tracks').get()).toEqual({ n: 6 });
    server = createApp({ db: own, readWorkers: 0 }).app;
    const songs = await server.inject({ method: 'POST', url: '/api/search', payload: { types: ['song'] } });
    expect(songs.json().songs.total).toBe(0);
    for (let i = 0; i < 50 && (await server.inject({ url: '/api/folders/removal' })).json().state === 'running'; i++) {
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(own.prepare('SELECT (SELECT count(*) FROM tracks) + (SELECT count(*) FROM folders) AS n').get()).toEqual({ n: 0 });
    expect((await server.inject({ method: 'DELETE', url: `/api/folders/${id}` })).statusCode).toBe(404);
    expect((await server.inject({ url: '/api/folders/removal' })).json()).toEqual({ state: 'idle', folder: null, removed: 0, total: 0 });

    // Through the API: added again, scanned, removed.
    const again = (await server.inject({ method: 'POST', url: '/api/folders', payload: { path: music } })).json();
    await server.inject({ method: 'POST', url: '/api/scan' });
    for (let i = 0; i < 50 && !(await server.inject({ url: '/api/scan/status' })).json().finishedAt; i++) {
      await new Promise((r) => setTimeout(r, 50));
    }
    expect((await server.inject({ method: 'DELETE', url: `/api/folders/${again.id}` })).json()).toEqual({ ok: true });
    expect((await server.inject({ url: '/api/folders' })).json()).toEqual([]);
    for (let i = 0; i < 50 && (await server.inject({ url: '/api/folders/removal' })).json().state === 'running'; i++) {
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(own.prepare('SELECT (SELECT count(*) FROM tracks) + (SELECT count(*) FROM folders) AS n').get()).toEqual({ n: 0 });
    await server.close();
    own.close();
  });
});
