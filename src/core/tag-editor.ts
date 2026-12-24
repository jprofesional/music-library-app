// Reads and writes the tags of a music file with taglib-wasm (TagLib compiled to WebAssembly), see ADR-5.
//
// Fields use TagLib's property names (TITLE, ARTIST, ALBUMARTIST, TRACKNUMBER, any custom name), the same in every
// format: TagLib maps them to ID3 frames, Vorbis comments, MP4 atoms or RIFF INFO chunks.
//
// Files are never written in place: the file is copied to a hidden temporary file in the same folder, the copy is
// edited, and then it replaces the original with a rename. An interrupted save leaves the original untouched.
import { copyFile, open, rename, unlink } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { checkWritable } from './files.js';
import { isLockField, LOCK_FIELD, LOCK_VALUE } from './lock.js';
import { TagLib, getAllProperties, type Picture } from 'taglib-wasm';

/** Field name → values. Several values mean a multi-value field (e.g. two artists). */
export type FieldMap = Record<string, string[]>;

export interface CoverInfo {
  mime: string;
  size: number;
}

export interface FileTags {
  format: string;
  fields: FieldMap;
  /** The front cover (or the first picture if none is marked as front cover). */
  cover: CoverInfo | null;
  /** Locked against changes (BL-10). The lock's own tag is not among the fields. */
  locked: boolean;
}

export type CoverChange = { action: 'replace'; mime: string; data: Uint8Array } | { action: 'remove' };

export interface TagChanges {
  /** Fields to set; the given values replace all current values of the field. */
  set?: FieldMap;
  /** Fields to remove. */
  remove?: string[];
  cover?: CoverChange;
}

/** Everything an undo needs to restore a file: all fields and, when the cover changed, all pictures. */
export interface TagSnapshot {
  fields: FieldMap;
  pictures?: StoredPicture[];
}

export interface StoredPicture {
  mime: string;
  type: string;
  description: string;
  data: string; // base64
}

export class TagEditError extends Error {
  constructor(
    readonly code: 'UNSUPPORTED_FORMAT' | 'READ_ONLY_FILE' | 'FILE_MISSING' | 'FILE_UNAVAILABLE' | 'WRITE_FAILED' | 'INVALID_FIELD' | 'LOCKED',
    message: string,
  ) {
    super(message);
  }
}

/** Field names: letters, digits, space, _ . : - (what ID3 TXXX, Vorbis and MP4 freeform names all accept). */
const FIELD_NAME = /^[A-Z0-9 _.:-]{1,64}$/;

export function normalizeFieldName(name: string): string {
  return name.trim().toUpperCase();
}

export function isValidFieldName(name: string): boolean {
  return FIELD_NAME.test(name) && name.trim() === name;
}

// taglib-wasm reports known fields under camelCase names ("albumArtist") and unknown ones under their raw name.
// The editor always works with TagLib's canonical names ("ALBUMARTIST").
const CANONICAL: Record<string, string> = Object.fromEntries(
  getAllProperties().map(([camel, meta]) => [camel, (meta as { key: string }).key]),
);

const CAMEL: Record<string, string> = Object.fromEntries(Object.entries(CANONICAL).map(([camel, key]) => [key, camel]));

/** Makes the file's fields exactly `next`: removes fields not in it (setProperties only adds and replaces). */
function writeFields(file: AudioFile, next: FieldMap) {
  const current = canonicalFields(file.properties() as Record<string, string[]>);
  for (const key of Object.keys(current)) {
    if (!(key in next)) file.removeProperty(CAMEL[key] ?? key);
  }
  file.setProperties(next);
}

function canonicalFields(props: Record<string, string[] | undefined>): FieldMap {
  const out: FieldMap = {};
  for (const [name, values] of Object.entries(props)) {
    const key = CANONICAL[name] ?? normalizeFieldName(name);
    if (key === LOCK_FIELD) continue;
    const clean = (values ?? []).filter((v) => v !== '');
    if (clean.length) out[key] = [...(out[key] ?? []), ...clean];
  }
  return out;
}

/** The lock's tag as the file names it, or undefined if the file isn't locked. */
function lockName(file: AudioFile): string | undefined {
  const props = file.properties() as Record<string, string[] | undefined>;
  return Object.keys(props).find((name) => isLockField(name) && props[name]?.some(Boolean));
}

/** Refuses to change a locked file. Called on what is about to be written, not on what the library knows. */
function checkUnlocked(file: AudioFile) {
  if (lockName(file) !== undefined) throw new TagEditError('LOCKED', 'The song is locked');
}

let taglibPromise: Promise<TagLib> | null = null;
function taglib(): Promise<TagLib> {
  taglibPromise ??= TagLib.initialize();
  return taglibPromise;
}

type AudioFile = Awaited<ReturnType<TagLib['open']>>;

async function openFile(path: string): Promise<AudioFile> {
  const tl = await taglib();
  try {
    const file = await tl.open(path);
    if (!file.isValid()) {
      file.dispose();
      throw new TagEditError('UNSUPPORTED_FORMAT', 'The file format is not supported or the file is damaged');
    }
    return file;
  } catch (err) {
    if (err instanceof TagEditError) throw err;
    const known = fileError(err);
    if (known instanceof TagEditError) throw known;
    throw new TagEditError('UNSUPPORTED_FORMAT', err instanceof Error ? err.message : String(err));
  }
}

function frontCover(pictures: Picture[]): Picture | undefined {
  return pictures.find((p) => p.type === 'FrontCover') ?? pictures[0];
}

function readFrom(file: AudioFile): FileTags {
  const cover = frontCover(file.getPictures());
  return {
    format: String(file.getFormat()),
    fields: canonicalFields(file.properties() as Record<string, string[]>),
    cover: cover ? { mime: cover.mimeType, size: cover.data.length } : null,
    locked: lockName(file) !== undefined,
  };
}

/** File-system errors of files that exist but can't be read now: cloud storage that doesn't answer, a dropped share. */
const UNAVAILABLE = new Set(['ETIMEDOUT', 'EIO', 'ENOTCONN', 'EHOSTDOWN', 'ENETDOWN', 'ENETUNREACH', 'ECONNRESET', 'ESTALE']);

/**
 * Reads the start and the end of the file (where the tags are) without blocking, so the data is on the disk before
 * TagLib reads it. TagLib reads synchronously, one file at a time; this lets many files in cloud storage (Google
 * Drive, iCloud, OneDrive...) be downloaded at once, and a file that can't be fetched fails here quickly.
 */
export async function prefetchTags(path: string): Promise<void> {
  const PART = 128 * 1024;
  let fh: Awaited<ReturnType<typeof open>>;
  try {
    fh = await open(path, 'r');
  } catch (err) {
    throw fileError(err);
  }
  try {
    const { size } = await fh.stat();
    const buf = Buffer.alloc(Math.min(size, PART));
    await fh.read(buf, 0, buf.length, 0);
    if (size > PART) await fh.read(buf, 0, buf.length, size - buf.length);
  } catch (err) {
    throw fileError(err);
  } finally {
    await fh.close().catch(() => undefined);
  }
}

function fileError(err: unknown): unknown {
  const code = (err as NodeJS.ErrnoException).code;
  if (code === 'ENOENT') return new TagEditError('FILE_MISSING', 'The file is missing');
  if (code && UNAVAILABLE.has(code)) return new TagEditError('FILE_UNAVAILABLE', `The file could not be read (${code})`);
  return err;
}

export async function readTags(path: string): Promise<FileTags> {
  const file = await openFile(path);
  try {
    return readFrom(file);
  } finally {
    file.dispose();
  }
}

/** The front cover's bytes, read through TagLib (works for every writable format). */
export async function readCoverData(path: string): Promise<{ mime: string; data: Uint8Array } | null> {
  const file = await openFile(path);
  try {
    const cover = frontCover(file.getPictures());
    return cover ? { mime: cover.mimeType, data: cover.data } : null;
  } finally {
    file.dispose();
  }
}

function toStored(p: Picture): StoredPicture {
  return { mime: p.mimeType, type: String(p.type), description: p.description ?? '', data: Buffer.from(p.data).toString('base64') };
}

function fromStored(p: StoredPicture): Picture {
  return { mimeType: p.mime, type: p.type as Picture['type'], description: p.description, data: new Uint8Array(Buffer.from(p.data, 'base64')) };
}

function writeError(err: unknown): TagEditError {
  if (err instanceof TagEditError) return err;
  const code = (err as NodeJS.ErrnoException).code;
  if (code === 'ENOENT') return new TagEditError('FILE_MISSING', 'The file is missing');
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
    return new TagEditError('READ_ONLY_FILE', 'The file or its folder cannot be written');
  }
  return new TagEditError('WRITE_FAILED', err instanceof Error ? err.message : String(err));
}

/**
 * Edits a temporary copy of the file and moves it over the original.
 * `edit` gets the opened copy and returns a value, which is passed through.
 */
async function safeEdit<T>(path: string, edit: (file: AudioFile) => T): Promise<T> {
  const tmp = join(dirname(path), `.${basename(path)}.${randomBytes(4).toString('hex')}.mla-tmp`);
  try {
    await checkWritable(path);
    await copyFile(path, tmp);
    const file = await openFile(tmp);
    let result: T;
    try {
      result = edit(file);
      if (!file.save()) throw new TagEditError('WRITE_FAILED', 'TagLib could not save the file');
    } finally {
      file.dispose();
    }
    await rename(tmp, path);
    return result;
  } catch (err) {
    await unlink(tmp).catch(() => undefined);
    throw writeError(err);
  }
}

function validateChanges(changes: TagChanges) {
  for (const name of [...Object.keys(changes.set ?? {}), ...(changes.remove ?? [])]) {
    if (!isValidFieldName(name) || isLockField(name)) throw new TagEditError('INVALID_FIELD', `Invalid field name: ${name}`);
  }
}

/** Applies changes and returns the file's state before and after, for the undo history. */
export async function applyChanges(path: string, changes: TagChanges): Promise<{ before: TagSnapshot; after: TagSnapshot }> {
  validateChanges(changes);
  const before = await safeEdit(path, (file) => {
    checkUnlocked(file);
    const fields = canonicalFields(file.properties() as Record<string, string[]>);
    const before: TagSnapshot = { fields: structuredClone(fields) };
    const next: FieldMap = { ...fields };
    for (const name of changes.remove ?? []) delete next[name];
    for (const [name, values] of Object.entries(changes.set ?? {})) {
      const clean = values.map((v) => v.trim()).filter(Boolean);
      if (clean.length) next[name] = clean;
      else delete next[name];
    }
    writeFields(file, next);

    if (changes.cover) {
      const pictures = file.getPictures();
      before.pictures = pictures.map(toStored);
      const others = pictures.filter((p) => p !== frontCover(pictures));
      if (changes.cover.action === 'remove') {
        file.setPictures(others);
      } else {
        const cover: Picture = { mimeType: changes.cover.mime, type: 'FrontCover', description: '', data: changes.cover.data };
        file.setPictures([cover, ...others]);
      }
    }
    return before;
  });
  // TagLib may normalize values on save, so "after" is what the file holds now.
  return { before, after: { fields: (await readTags(path)).fields } };
}

/** Writes a snapshot back: all fields, and all pictures if the snapshot has them. */
export async function restoreSnapshot(path: string, snapshot: TagSnapshot): Promise<void> {
  await safeEdit(path, (file) => {
    checkUnlocked(file);
    writeFields(file, snapshot.fields);
    if (snapshot.pictures) file.setPictures(snapshot.pictures.map(fromStored));
  });
}

/** Locks or unlocks a file. One that already is as asked is not written again; returns whether it was. */
export async function setLocked(path: string, locked: boolean): Promise<boolean> {
  if ((await isLocked(path)) === locked) return false;
  await safeEdit(path, (file) => {
    const name = lockName(file);
    if (locked) file.setProperties({ [LOCK_FIELD]: [LOCK_VALUE] });
    else if (name !== undefined) file.removeProperty(name);
  });
  // Checked in the file itself: a lock that wasn't kept would give false confidence.
  if ((await readTags(path)).locked !== locked) throw new TagEditError('WRITE_FAILED', 'The lock could not be saved in this file');
  return true;
}

/**
 * Whether the file is locked, read from the file. Damaged files and those of a type TagLib doesn't know have no lock; one
 * that can't be read now (missing, cloud storage not answering, no permission) fails instead of passing as unlocked.
 */
export async function isLocked(path: string): Promise<boolean> {
  await prefetchTags(path); // TagLib reports a file it can't open as damaged, so that is found out here
  try {
    return (await readTags(path)).locked;
  } catch (err) {
    if (err instanceof TagEditError && err.code === 'UNSUPPORTED_FORMAT') return false;
    throw err;
  }
}

/** True when the file's fields still match the snapshot (so an undo will not overwrite a later change). */
export function sameFields(a: FieldMap, b: FieldMap): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    const x = a[key] ?? [];
    const y = b[key] ?? [];
    if (x.length !== y.length || x.some((v, i) => v !== y[i])) return false;
  }
  return true;
}
