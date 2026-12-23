import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync, rmSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseFile } from 'music-metadata';
import { applyChanges, readCoverData, readTags, restoreSnapshot, sameFields, TagEditError } from '../../src/core/tag-editor.js';
import { emptyFlac, SAMPLE_SONGS, silentWav, TINY_PNG, writeSong } from '../helpers/fixtures.js';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mla-tags-'));
});
afterEach(() => {
  chmodSync(dir, 0o755);
  rmSync(dir, { recursive: true, force: true });
});

const mp3 = () => writeSong(dir, SAMPLE_SONGS[0]); // Midnight Harbor, with a custom MOOD field

describe('tag editor', () => {
  it('reads every field under TagLib names, including custom ones', async () => {
    const tags = await readTags(mp3());
    expect(tags.format).toBe('MP3');
    expect(tags.fields).toMatchObject({
      TITLE: ['Midnight Harbor'],
      ARTIST: ['Aurora Lane'],
      ALBUMARTIST: ['Aurora Lane'],
      MOOD: ['melancholic'],
      INITIALKEY: ['Am'],
    });
    expect(tags.cover).toBeNull();
  });

  it('sets, adds and removes fields, with several values', async () => {
    const path = mp3();
    const { before, after } = await applyChanges(path, {
      set: { TITLE: ['Midnight Harbour'], ARTIST: ['Aurora Lane', 'Guest'], SOURCE: ['vinyl'] },
      remove: ['MOOD', 'BPM'],
    });
    expect(before.fields.TITLE).toEqual(['Midnight Harbor']);
    const now = await readTags(path);
    expect(now.fields.TITLE).toEqual(['Midnight Harbour']);
    expect(now.fields.ARTIST).toEqual(['Aurora Lane', 'Guest']);
    expect(now.fields.SOURCE).toEqual(['vinyl']);
    expect(now.fields.MOOD).toBeUndefined();
    expect(now.fields.BPM).toBeUndefined();
    expect(now.fields.ALBUM).toEqual(['Live at the Pier']); // untouched
    expect(sameFields(now.fields, after.fields)).toBe(true);

    // The scanner's reader (music-metadata) sees the change too.
    const mm = await parseFile(path);
    expect(mm.common.title).toBe('Midnight Harbour');
  });

  it('restores a snapshot (undo)', async () => {
    const path = mp3();
    const { before } = await applyChanges(path, { set: { TITLE: ['Changed'] }, remove: ['MOOD'] });
    await restoreSnapshot(path, before);
    expect(sameFields((await readTags(path)).fields, before.fields)).toBe(true);
  });

  it('adds, replaces and removes the cover, and restores it', async () => {
    const path = mp3();
    await applyChanges(path, { cover: { action: 'replace', mime: 'image/png', data: TINY_PNG } });
    expect((await readTags(path)).cover).toEqual({ mime: 'image/png', size: TINY_PNG.length });
    expect(Buffer.from((await readCoverData(path))!.data)).toEqual(TINY_PNG);

    const { before } = await applyChanges(path, { cover: { action: 'remove' } });
    expect((await readTags(path)).cover).toBeNull();
    expect(before.pictures).toHaveLength(1);
    await restoreSnapshot(path, before);
    expect((await readTags(path)).cover?.size).toBe(TINY_PNG.length);
  });

  it('edits FLAC and WAV files', async () => {
    for (const [name, data] of [['a.flac', emptyFlac()], ['b.wav', silentWav()]] as const) {
      const path = join(dir, name);
      writeFileSync(path, data);
      await applyChanges(path, { set: { TITLE: ['Hello'], ARTIST: ['Someone'], CUSTOMFIELD: ['x'] } });
      const tags = await readTags(path);
      expect(tags.fields.TITLE, name).toEqual(['Hello']);
      expect(tags.fields.ARTIST, name).toEqual(['Someone']);
      expect((await parseFile(path)).common.title, name).toBe('Hello');
    }
  });

  it('leaves no temporary files behind and reports errors with codes', async () => {
    const path = mp3();
    await applyChanges(path, { set: { TITLE: ['x'] } });
    await expect(applyChanges(join(dir, 'missing.mp3'), { set: { TITLE: ['x'] } })).rejects.toMatchObject({ code: 'FILE_MISSING' });
    await expect(applyChanges(path, { set: { 'BAD=NAME': ['x'] } })).rejects.toBeInstanceOf(TagEditError);
    const notAudio = join(dir, 'Aurora Lane', 'notes.mp3');
    writeFileSync(notAudio, 'not audio');
    await expect(applyChanges(notAudio, { set: { TITLE: ['x'] } })).rejects.toMatchObject({ code: 'UNSUPPORTED_FORMAT' });
    expect(readdirSync(join(dir, 'Aurora Lane', 'Live at the Pier')).filter((f) => f.endsWith('.mla-tmp'))).toEqual([]);
  });

  it('reports a read-only file in a folder that can be written, and leaves it as it was', async () => {
    if (process.getuid?.() === 0) return; // root can write to it
    const path = mp3();
    chmodSync(path, 0o444);
    try {
      await expect(applyChanges(path, { set: { TITLE: ['x'] } })).rejects.toMatchObject({ code: 'READ_ONLY_FILE' });
      expect((await readTags(path)).fields.TITLE).toEqual(['Midnight Harbor']);
      expect(readdirSync(join(dir, 'Aurora Lane', 'Live at the Pier')).filter((f) => f.endsWith('.mla-tmp'))).toEqual([]);
    } finally {
      chmodSync(path, 0o644);
    }
  });

  it('reports a read-only folder', async () => {
    if (process.platform === 'win32' || process.getuid?.() === 0) return; // permissions work differently
    const path = mp3();
    const folder = join(dir, 'Aurora Lane', 'Live at the Pier');
    chmodSync(folder, 0o555);
    try {
      await expect(applyChanges(path, { set: { TITLE: ['x'] } })).rejects.toMatchObject({ code: 'READ_ONLY_FILE' });
    } finally {
      chmodSync(folder, 0o755);
    }
  });
});
