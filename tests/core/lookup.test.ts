import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { openDatabase, type DB } from '../../src/core/db.js';
import type { EditService } from '../../src/core/edits.js';
import { addFolder } from '../../src/core/library.js';
import { LookupError, LookupService, matchTracks, titleSimilarity, type ReleaseTrack, type TagSource } from '../../src/core/lookup.js';
import { musicBrainz, rankCandidates, releasesOfRecordings, searchQuery, toCandidate, toDetails } from '../../src/core/musicbrainz.js';
import { createApp } from '../../src/core/server.js';
import { readCoverData, readTags } from '../../src/core/tag-editor.js';
import { TINY_PNG, writeSampleLibrary } from '../helpers/fixtures.js';

const RELEASE_ID = '1e0eee38-a9f6-49bf-84d0-45d0647799af';

// A release as MusicBrainz returns it (shortened to the parts the app reads).
const MB_RELEASE = {
  id: RELEASE_ID,
  title: 'Synthwave Nights Vol. 2',
  date: '2019-05-21',
  country: 'XW',
  disambiguation: 'deluxe',
  'artist-credit': [
    { name: 'Neon Collective', joinphrase: ' & ', artist: { id: 'a1111111-1111-1111-1111-111111111111', name: 'Neon Collective' } },
    { name: 'Aurora Lane', joinphrase: '', artist: { id: 'a2222222-2222-2222-2222-222222222222', name: 'Aurora Lane' } },
  ],
  'label-info': [{ label: { name: 'Harbor Records' } }, { label: { name: 'Harbor Records' } }, { label: { name: '[no label]' } }],
  genres: [{ name: 'synthwave', count: 3 }, { name: 'electronic', count: 1 }],
  'release-group': { id: 'b3333333-3333-3333-3333-333333333333' },
  'cover-art-archive': { front: true },
  media: [
    {
      position: 1,
      format: 'Digital Media',
      'track-count': 2,
      tracks: [
        { id: 't1', position: 1, title: 'Velvet Circuit', length: 201000, recording: { id: 'r1' } },
        {
          id: 't2', position: 2, title: 'Chrome Sunset', length: 185400, recording: { id: 'r2' },
          'artist-credit': [{ name: 'Aurora Lane', artist: { id: 'a2222222-2222-2222-2222-222222222222', name: 'Aurora Lane' } }],
        },
      ],
    },
  ],
};

const track = (disc: number, number: number, title: string, length?: number): ReleaseTrack => ({
  disc, number, title, artist: '', length, fields: { TITLE: [title] },
});

describe('matching songs to tracks', () => {
  const tracks = [track(1, 1, 'Intro', 60), track(1, 2, 'Velvet Circuit', 200), track(1, 3, 'Chrome Sunset (Radio Edit)', 185)];

  it('pairs by track number first, then by title and length', () => {
    expect(
      matchTracks(
        [
          { trackId: 10, track: 2, title: 'Velvet Circuit' },
          { trackId: 11, title: 'chrome sunset', duration: 186 }, // no number: found by title
          { trackId: 12, title: 'Completely different', duration: 400 }, // nothing fits
        ],
        tracks,
      ),
    ).toEqual({ 10: 1, 11: 2, 12: null });
  });

  it('does not trust a track number when title and length both disagree', () => {
    expect(matchTracks([{ trackId: 1, track: 1, title: 'Velvet Circuit', duration: 200 }], tracks)).toEqual({ 1: 1 });
  });

  it('uses each track once and respects discs on multi-disc releases', () => {
    const twoDiscs = [track(1, 1, 'A'), track(2, 1, 'B')];
    expect(matchTracks([{ trackId: 1, track: 1, disc: 2 }, { trackId: 2, track: 1, disc: 2 }], twoDiscs)).toEqual({ 1: 1, 2: null });
  });

  it('compares titles without case, accents or punctuation', () => {
    expect(titleSimilarity('Canción del Río', 'cancion del rio!')).toBe(1);
    expect(titleSimilarity('Sunset', 'Chrome Sunset (Radio Edit)')).toBe(0.8);
    expect(titleSimilarity('', 'x')).toBe(0);
  });
});

describe('MusicBrainz data', () => {
  it('turns a release into album and track tags (year only, labels and top genre)', () => {
    const r = toDetails(MB_RELEASE);
    expect(r).toMatchObject({
      id: RELEASE_ID, title: 'Synthwave Nights Vol. 2', artist: 'Neon Collective & Aurora Lane', date: '2019-05-21', country: 'XW',
      format: 'Digital Media', label: 'Harbor Records', trackCount: 2, hasCover: true, url: `https://musicbrainz.org/release/${RELEASE_ID}`,
    });
    expect(r.fields).toEqual({
      ALBUM: ['Synthwave Nights Vol. 2'],
      ALBUMARTIST: ['Neon Collective & Aurora Lane'],
      DATE: ['2019'],
      LABEL: ['Harbor Records'],
      GENRE: ['Synthwave'],
      MUSICBRAINZ_ALBUMID: [RELEASE_ID],
      MUSICBRAINZ_ALBUMARTISTID: ['a1111111-1111-1111-1111-111111111111', 'a2222222-2222-2222-2222-222222222222'],
      MUSICBRAINZ_RELEASEGROUPID: ['b3333333-3333-3333-3333-333333333333'],
    });
    expect(r.tracks[0]).toMatchObject({ disc: 1, number: 1, length: 201, artist: 'Neon Collective & Aurora Lane' });
    expect(r.tracks[1].fields).toEqual({
      TITLE: ['Chrome Sunset'], ARTIST: ['Aurora Lane'], TRACKNUMBER: ['2'], MUSICBRAINZ_TRACKID: ['r2'],
      MUSICBRAINZ_RELEASETRACKID: ['t2'], MUSICBRAINZ_ARTISTID: ['a2222222-2222-2222-2222-222222222222'],
    });
  });

  it('adds disc numbers only to multi-disc releases', () => {
    const two = toDetails({ ...MB_RELEASE, media: [MB_RELEASE.media[0], { ...MB_RELEASE.media[0], position: 2, format: 'Digital Media' }] });
    expect(two.format).toBe('2×Digital Media');
    expect(two.tracks.map((t) => t.fields.DISCNUMBER)).toEqual([['1'], ['1'], ['2'], ['2']]);
    expect(toDetails(MB_RELEASE).tracks[0].fields.DISCNUMBER).toBeUndefined();
  });

  it('builds a search from album and artist, escaping quotes', () => {
    expect(searchQuery({ album: 'Say "Hi"', artist: ' A\\B ', trackCount: 3 })).toEqual({
      kind: 'release', query: 'release:"Say \\"Hi\\"" AND artist:"A\\\\B"',
    });
    expect(searchQuery({ album: ' ', trackCount: 3 }).query).toBe('');
    // A single song without an album is found by its title; with an album, the title is not sent.
    expect(searchQuery({ title: 'Velvet Circuit', artist: 'Neon', trackCount: 1 })).toEqual({
      kind: 'recording', query: 'recording:"Velvet Circuit" AND artist:"Neon"',
    });
    expect(searchQuery({ album: 'Night', title: 'Velvet Circuit', trackCount: 1 })).toEqual({ kind: 'release', query: 'release:"Night"' });
  });

  it('shows catalog numbers and the barcode, which tell editions apart', () => {
    const c = toCandidate({
      ...MB_RELEASE,
      barcode: '0724384260927',
      'label-info': [{ 'catalog-number': 'NODATA 02', label: { name: 'Parlophone' } }, { 'catalog-number': '[none]', label: null }],
    });
    expect(c).toMatchObject({ catalogNumber: 'NODATA 02', barcode: '0724384260927', label: 'Parlophone' });
    expect(toCandidate({ ...MB_RELEASE, barcode: '' }).barcode).toBeUndefined();
  });

  it('lists each release of recording results once, with the recording artist when the release has none', () => {
    const credit = [{ name: 'Neon Collective', artist: { id: 'a1', name: 'Neon Collective' } }];
    const list = releasesOfRecordings([
      { score: 100, 'artist-credit': credit, releases: [{ id: 'r1', title: 'Night', 'track-count': 9 }, { id: 'r2', title: 'Best Of', 'track-count': 20 }] },
      { score: 80, releases: [{ id: 'r1', title: 'Night' }] },
    ]);
    expect(list.map((c) => [c.id, c.artist, c.score, c.trackCount])).toEqual([['r1', 'Neon Collective', 100, 9], ['r2', 'Neon Collective', 100, 20]]);

    // The original studio album by the searched artist comes before compilations, live albums and others' releases.
    const nc = credit;
    const va = [{ name: 'Various Artists' }];
    const ranked = releasesOfRecordings(
      [
        {
          score: 100,
          'artist-credit': nc,
          releases: [
            { id: 'comp', title: 'Chillout', date: '2002', 'artist-credit': va, 'release-group': { 'primary-type': 'Album', 'secondary-types': ['Compilation'] } },
            { id: 'live', title: 'Live', date: '1999', 'release-group': { 'primary-type': 'Album', 'secondary-types': ['Live'] } },
            { id: 'reissue', title: 'Night', date: '2009', status: 'Official', 'release-group': { 'primary-type': 'Album' } },
            { id: 'original', title: 'Night', date: '1998', status: 'Official', 'release-group': { 'primary-type': 'Album', 'secondary-types': [] } },
          ],
        },
      ],
      'neon collective',
    );
    expect(ranked.map((c) => c.id)).toEqual(['original', 'reissue', 'live', 'comp']);
  });

  it('ranks by score, then by the closest track count', () => {
    const c = (id: string, score: number, trackCount: number) => ({ id, title: id, artist: '', score, trackCount });
    expect(rankCandidates([c('a', 90, 12), c('b', 100, 20), c('c', 100, 12), c('d', 100, 11)], 12).map((x) => x.id)).toEqual(['c', 'd', 'b', 'a']);
  });
});

describe('MusicBrainz source', () => {
  type Call = { url: string; headers: Record<string, string>; at: number };
  const fakeFetch = (answers: (url: string) => Response | Promise<Response>, calls: Call[]) =>
    (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), headers: (init?.headers ?? {}) as Record<string, string>, at: Date.now() });
      return answers(String(url));
    }) as typeof fetch;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  it('identifies the app, waits between requests and reads search results', async () => {
    const calls: Call[] = [];
    const mb = musicBrainz({ version: '1.2.3', intervalMs: 80, fetch: fakeFetch(() => json({ releases: [{ ...MB_RELEASE, score: 100 }] }), calls) });
    const [a, b] = await Promise.all([
      mb.searchReleases({ album: 'Synthwave Nights', artist: 'Neon', trackCount: 2 }),
      mb.searchReleases({ album: 'Other', trackCount: 2 }),
    ]);
    expect(a[0]).toMatchObject({ id: RELEASE_ID, trackCount: 2, score: 100 });
    expect(b).toHaveLength(1);
    expect(calls[0].headers['User-Agent']).toBe('MusicLibraryApp/1.2.3 ( https://github.com/jprofesional/music-library-app )');
    expect(decodeURIComponent(calls[0].url)).toContain('query=release:"Synthwave Nights" AND artist:"Neon"');
    expect(calls[1].at - calls[0].at).toBeGreaterThanOrEqual(75);
  });

  it('sends nothing for an empty search', async () => {
    const calls: Call[] = [];
    const mb = musicBrainz({ version: 'x', fetch: fakeFetch(() => json({}), calls) });
    expect(await mb.searchReleases({ trackCount: 1 })).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it('retries when the service is busy, and reports errors with codes', async () => {
    const calls: Call[] = [];
    let n = 0;
    const mb = musicBrainz({ version: 'x', intervalMs: 5, fetch: fakeFetch(() => (n++ < 2 ? json({}, 503) : json(MB_RELEASE)), calls) });
    expect((await mb.getRelease(RELEASE_ID)).title).toBe('Synthwave Nights Vol. 2');
    expect(calls).toHaveLength(3);

    const busy = musicBrainz({ version: 'x', intervalMs: 5, fetch: fakeFetch(() => json({}, 503), []) });
    await expect(busy.getRelease(RELEASE_ID)).rejects.toMatchObject({ code: 'LOOKUP_UNAVAILABLE' });
    const missing = musicBrainz({ version: 'x', intervalMs: 5, fetch: fakeFetch(() => json({}, 404), []) });
    await expect(missing.getRelease(RELEASE_ID)).rejects.toMatchObject({ code: 'LOOKUP_NOT_FOUND' });
    const offline = musicBrainz({ version: 'x', intervalMs: 5, fetch: fakeFetch(() => Promise.reject(new TypeError('fetch failed')), []) });
    await expect(offline.searchReleases({ album: 'x', trackCount: 1 })).rejects.toMatchObject({ code: 'LOOKUP_UNAVAILABLE' });
    await expect(missing.getRelease('not-an-id')).rejects.toBeInstanceOf(LookupError);
  });

  it('downloads the front cover, and returns null when there is none', async () => {
    const calls: Call[] = [];
    const mb = musicBrainz({
      version: 'x',
      fetch: fakeFetch((url) => (url.includes(RELEASE_ID) ? new Response(TINY_PNG, { headers: { 'content-type': 'image/png' } }) : new Response('', { status: 404 })), calls),
    });
    const cover = await mb.getCover!(RELEASE_ID);
    expect(cover?.mime).toBe('image/png');
    expect(Buffer.from(cover!.data).equals(TINY_PNG)).toBe(true);
    expect(calls[0].url).toBe(`https://coverartarchive.org/release/${RELEASE_ID}/front-500`);
    expect(await mb.getCover!('00000000-0000-0000-0000-000000000000')).toBeNull();
  });
});

describe('lookup API', () => {
  let dir: string;
  let db: DB;
  let app: FastifyInstance;
  let edits: EditService;
  const sent: unknown[] = [];

  const fakeSource: TagSource = {
    id: 'musicbrainz',
    name: 'MusicBrainz',
    homepage: 'https://musicbrainz.org',
    async searchReleases(q) {
      sent.push(q);
      return [{ id: RELEASE_ID, title: 'Synthwave Nights Vol. 2', artist: 'Neon Collective', trackCount: 2 }];
    },
    async getRelease(id) {
      sent.push(id);
      return toDetails(MB_RELEASE);
    },
    async getCover() {
      return { mime: 'image/png', data: new Uint8Array(TINY_PNG) };
    },
  };

  beforeEach(async () => {
    sent.length = 0;
    dir = mkdtempSync(join(tmpdir(), 'mla-lookup-'));
    writeSampleLibrary(join(dir, 'music'));
    db = openDatabase(':memory:');
    addFolder(db, join(dir, 'music'));
    const created = createApp({ db, lookup: new LookupService([fakeSource]) });
    ({ app, edits } = created);
    await created.scanner.start();
  });

  afterEach(async () => {
    await app.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload });
  const turnOn = () => app.inject({ method: 'PUT', url: '/api/settings/ui', payload: { onlineLookup: true } });
  const albumIds = () =>
    (db.prepare("SELECT id FROM tracks WHERE album = 'Synthwave Nights Vol. 2' ORDER BY track_no").all() as { id: number }[]).map((r) => r.id);
  const pathOf = (id: number) => (db.prepare('SELECT path FROM tracks WHERE id = ?').get(id) as { path: string }).path;

  it('lists the sources and refuses every lookup until the user turns it on', async () => {
    expect((await app.inject({ url: '/api/edit/capabilities' })).json().sources).toEqual([
      { id: 'musicbrainz', name: 'MusicBrainz', homepage: 'https://musicbrainz.org' },
    ]);
    expect((await app.inject({ url: '/api/settings/ui' })).json().onlineLookup).toBe(false);
    const search = await post('/api/lookup/search', { source: 'musicbrainz', album: 'x', trackCount: 1 });
    expect(search.statusCode).toBe(403);
    expect(search.json().code).toBe('LOOKUP_OFF');
    expect((await post('/api/lookup/release', { source: 'musicbrainz', releaseId: RELEASE_ID, songs: [] })).statusCode).toBe(403);
    expect((await app.inject({ url: `/api/lookup/cover/musicbrainz/${RELEASE_ID}` })).statusCode).toBe(403);
    const [a] = albumIds();
    expect((await post('/api/edit/table', { items: [{ trackId: a, cover: { source: 'musicbrainz', releaseId: RELEASE_ID } }] })).statusCode).toBe(403);
    expect(sent).toEqual([]); // nothing reached the source
  });

  it('searches, loads a release matched to the songs, and serves its cover', async () => {
    await turnOn();
    const search = await post('/api/lookup/search', { source: 'musicbrainz', album: 'Synthwave Nights', artist: 'Neon', trackCount: 2 });
    expect(search.json().releases[0].id).toBe(RELEASE_ID);
    expect(sent[0]).toEqual({ album: 'Synthwave Nights', artist: 'Neon', trackCount: 2 });

    const [a, b] = albumIds();
    const release = await post('/api/lookup/release', {
      source: 'musicbrainz',
      releaseId: RELEASE_ID,
      songs: [{ trackId: b, title: 'Chrome Sunset', track: null }, { trackId: a, title: 'Velvet Circuit', track: 1 }],
    });
    expect(release.statusCode).toBe(200);
    expect(release.json().match).toEqual({ [a]: 0, [b]: 1 });
    expect(release.json().release.fields.DATE).toEqual(['2019']);

    const cover = await app.inject({ url: `/api/lookup/cover/musicbrainz/${RELEASE_ID}` });
    expect(cover.statusCode).toBe(200);
    expect(cover.headers['content-type']).toBe('image/png');
  });

  it('rejects bad requests', async () => {
    await turnOn();
    expect((await post('/api/lookup/search', { source: 'discogs', album: 'x', trackCount: 1 })).json().code).toBe('LOOKUP_UNKNOWN_SOURCE');
    expect((await post('/api/lookup/release', { source: 'musicbrainz', releaseId: '../etc', songs: [] })).statusCode).toBe(400);
    expect((await post('/api/lookup/search', { source: 'musicbrainz', trackCount: -1 })).statusCode).toBe(400);
  });

  it('saves a found cover with the table edit, as one undoable batch', async () => {
    await turnOn();
    const [a, b] = albumIds();
    const res = await post('/api/edit/table', {
      items: [
        { trackId: a, set: { DATE: ['2019'] }, cover: { source: 'musicbrainz', releaseId: RELEASE_ID } },
        { trackId: b, cover: { source: 'musicbrainz', releaseId: RELEASE_ID } },
      ],
    });
    expect(res.statusCode).toBe(200);
    expect(await edits.idle()).toMatchObject({ done: 2, failed: 0 });
    for (const id of [a, b]) expect(Buffer.from((await readCoverData(pathOf(id)))!.data).equals(TINY_PNG)).toBe(true);
    expect((await readTags(pathOf(a))).fields.DATE).toEqual(['2019']);

    const history = (await app.inject({ url: '/api/edit/history' })).json();
    expect(history[0]).toMatchObject({ file_count: 2, summary: { cover: 'replace', fields: ['DATE'] } });
    await post(`/api/edit/history/${history[0].id}/undo`, {});
    await edits.idle();
    expect(await readCoverData(pathOf(b))).toBeNull();
  });
});
