import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isCustomTag, readMetadata } from '../../src/core/metadata.js';
import { applyChanges } from '../../src/core/tag-editor.js';
import { emptyFlac, SAMPLE_SONGS, silentWav, writeSong } from '../helpers/fixtures.js';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mla-meta-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const file = (name: string, data: Buffer) => {
  const path = join(dir, name);
  writeFileSync(path, data);
  return path;
};

describe('custom tags', () => {
  it.each([
    ['mp3', () => writeSong(dir, SAMPLE_SONGS[0]), 'TXXX:'],
    ['flac', () => file('a.flac', emptyFlac()), ''],
    ['wav', () => file('a.wav', silentWav()), 'TXXX:'],
  ])('are kept in %s when their value equals another tag\'s', async (_format, create, prefix) => {
    const path = create();
    await applyChanges(path, { set: { TITLE: ['Blue'], TRACKNUMBER: ['1'], COLOR: ['blue'], MYRATING: ['1'], SOURCE: ['CD'] } });
    const { tags } = await readMetadata(path);
    const values = (key: string) => tags.filter((t) => t.key === key).map((t) => t.value);
    expect(values(`${prefix}COLOR`)).toEqual(['blue']);
    expect(values(`${prefix}MYRATING`)).toEqual(['1']);
    expect(values(`${prefix}SOURCE`)).toEqual(['CD']);
    // The standard tags are still listed once, not again under the name they have in the file.
    expect(tags.filter((t) => t.value === 'Blue').map((t) => t.key)).toEqual(['title']);
    expect(tags.filter((t) => t.value === '1').map((t) => t.key).sort()).toEqual([`${prefix}MYRATING`, 'tracknumber'].sort());
  });

  it('are told apart from standard tags by name, in every format', () => {
    expect(isCustomTag('ID3v2.3', 'TXXX:SOURCE')).toBe(true);
    expect(isCustomTag('ID3v2.2', 'TXX:SOURCE')).toBe(true);
    expect(isCustomTag('ID3v2.4', 'TIT2')).toBe(false);
    expect(isCustomTag('ID3v2.4', 'TXXX:MusicBrainz Album Id')).toBe(false);
    expect(isCustomTag('iTunes', '----:com.apple.iTunes:SOURCE')).toBe(true);
    expect(isCustomTag('iTunes', '\u00a9nam')).toBe(false);
    expect(isCustomTag('vorbis', 'ALBUM ARTIST')).toBe(false);
    expect(isCustomTag('vorbis', 'RATING')).toBe(true);
    expect(isCustomTag('asf', 'WM/AlbumTitle')).toBe(false);
    expect(isCustomTag('exif', 'INAM')).toBe(false);
  });

  it('know every name that music-metadata turns into a common field', async () => {
    // Not part of the library's public API, so it is loaded by its path; an update that adds names fails here.
    const mapper = '../../node_modules/music-metadata/lib/common/CombinedTagMapper.js';
    const { CombinedTagMapper } = (await import(/* @vite-ignore */ mapper)) as {
      CombinedTagMapper: new () => { tagMappers: Record<string, { tagMap: Record<string, string> }> };
    };
    const names = Object.entries(new CombinedTagMapper().tagMappers).flatMap(([format, { tagMap }]) =>
      Object.entries(tagMap).filter(([, common]) => common !== 'rating').map(([id]) => ({ format, id })),
    );
    expect(names.length).toBeGreaterThan(500);
    expect(names.filter(({ format, id }) => isCustomTag(format, id))).toEqual([]);
  });
});
