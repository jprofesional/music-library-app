// Metadata editing jobs: saving tags, renaming files from tags, and undoing either (FR-40 to FR-48, ADR-5).
// One job runs at a time, never during a scan. Changed files are re-read right away (reindexTracks).
import { copyFile, mkdir, rename, rmdir, stat, unlink } from 'node:fs/promises';
import { basename, dirname, extname, relative } from 'node:path';
import { transaction, type DB } from './db.js';
import { reindexTracks } from './indexer.js';
import { PatternError, resolvePattern, targetPath, validatePattern, type TokenValues } from './rename.js';
import type { Scanner } from './scanner.js';
import {
  applyChanges, prefetchTags, readTags, restoreSnapshot, sameFields, TagEditError, type CoverInfo, type FieldMap, type TagChanges,
  type TagSnapshot,
} from './tag-editor.js';

export type EditKind = 'tags' | 'rename' | 'undo';

export type EditErrorCode =
  | TagEditError['code']
  | 'CHANGED_SINCE' // undo: the file was changed again after the edit
  | 'TARGET_EXISTS' // rename/undo: a file with the new name already exists
  | 'NOT_FOUND' // the song is no longer in the library
  | 'EDIT_FAILED';

export interface EditError {
  trackId: number | null;
  path: string;
  code: EditErrorCode;
  message: string;
}

export interface EditStatus {
  state: 'idle' | 'running';
  kind: EditKind | null;
  total: number;
  done: number;
  failed: number;
  errors: EditError[];
  /** History entry created by the job (tags/rename), or the one undone. */
  batchId: number | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface BatchSummary {
  /** Fields set or removed (tags). */
  fields?: string[];
  cover?: 'replace' | 'remove';
  /** Rename pattern. */
  pattern?: string;
  /** Titles of the first songs, for the history list. */
  titles: string[];
}

export interface EditBatch {
  id: number;
  kind: 'tags' | 'rename';
  summary: BatchSummary;
  file_count: number;
  created_at: string;
  undone_at: string | null;
}

export interface EditableFile {
  trackId: number;
  path: string;
  title: string | null;
  format: string | null;
  fields: FieldMap;
  cover: CoverInfo | null;
  error?: { code: EditErrorCode; message: string };
}

export type RenameStatus = 'ok' | 'unchanged' | 'missing' | 'exists' | 'duplicate';

export interface RenamePreviewItem {
  trackId: number;
  from: string; // relative to the library folder
  to: string | null;
  status: RenameStatus;
  /** Tokens without a value (status "missing"). */
  missing?: string[];
}

/** Error with a code for the HTTP layer. */
export class EditRequestError extends Error {
  constructor(
    readonly code: 'READ_ONLY' | 'SCAN_RUNNING' | 'EDIT_RUNNING' | 'TOO_MANY' | 'INVALID_PATTERN' | 'NOT_FOUND' | 'ALREADY_UNDONE',
    message: string,
    /** More detail for the UI (e.g. which problem the rename pattern has). */
    readonly reason?: string,
  ) {
    super(message);
  }
}

export const MAX_FILES_PER_EDIT = 5000;
const HISTORY_KEPT = 100;
const MAX_ERRORS_KEPT = 200;

interface TrackRow {
  id: number;
  path: string;
  title: string | null;
  format: string | null;
  folder_id: number;
  root: string;
}

/** Files fetched at the same time when reading tags for the editors (see prefetchTags). */
const PREFETCH_AT_ONCE = 16;

/** Runs at most `max` of the given tasks at once, in the order they were asked for. */
function limiter(max: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (active >= max) await new Promise<void>((go) => waiting.push(go));
    active++;
    try {
      return await task();
    } finally {
      active--;
      waiting.shift()?.();
    }
  };
}

function idle(): EditStatus {
  return { state: 'idle', kind: null, total: 0, done: 0, failed: 0, errors: [], batchId: null, startedAt: null, finishedAt: null };
}

function toEditError(trackId: number | null, path: string, err: unknown): EditError {
  if (err instanceof TagEditError) return { trackId, path, code: err.code, message: err.message };
  const code = (err as NodeJS.ErrnoException).code;
  if (code === 'ENOENT') return { trackId, path, code: 'FILE_MISSING', message: 'The file is missing' };
  if (code === 'EEXIST') return { trackId, path, code: 'TARGET_EXISTS', message: 'A file with that name already exists' };
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
    return { trackId, path, code: 'READ_ONLY_FILE', message: 'The file or its folder cannot be written' };
  }
  return { trackId, path, code: 'EDIT_FAILED', message: err instanceof Error ? err.message : String(err) };
}

const exists = (path: string) => stat(path).then(() => true, () => false);

/** Same file (e.g. a rename that only changes upper/lower case on a case-insensitive disk)? */
async function sameFile(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([stat(a).catch(() => null), stat(b).catch(() => null)]);
  return !!x && !!y && x.ino === y.ino && x.dev === y.dev;
}

/** Moves a file, creating folders; across disks it copies then deletes. Refuses to overwrite. */
async function moveFile(from: string, to: string): Promise<void> {
  await mkdir(dirname(to), { recursive: true });
  if (from.toLowerCase() === to.toLowerCase() && (await sameFile(from, to))) {
    // Case-only change: go through a temporary name so case-insensitive disks apply it.
    const tmp = `${from}.mla-rename`;
    await rename(from, tmp);
    await rename(tmp, to);
    return;
  }
  if (await exists(to)) throw Object.assign(new Error('A file with that name already exists'), { code: 'EEXIST' });
  try {
    await rename(from, to);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err;
    await copyFile(from, to);
    await unlink(from);
  }
}

/** Removes folders left empty by a move, up to (not including) the library folder. */
async function removeEmptyFolders(dir: string, root: string): Promise<void> {
  let current = dir;
  while (relative(root, current) && !relative(root, current).startsWith('..')) {
    try {
      await rmdir(current); // fails if not empty
    } catch {
      return;
    }
    current = dirname(current);
  }
}

export class EditService {
  private status: EditStatus = idle();
  private running: Promise<EditStatus> | null = null;

  constructor(
    private readonly db: DB,
    private readonly scanner: Scanner,
    private readonly options: { readOnly?: boolean } = {},
  ) {}

  get readOnly(): boolean {
    return !!this.options.readOnly;
  }

  getStatus(): EditStatus {
    return { ...this.status, errors: [...this.status.errors] };
  }

  isRunning(): boolean {
    return this.running !== null;
  }

  /** Waits for the running job (tests). */
  async idle(): Promise<EditStatus> {
    return this.running ?? this.getStatus();
  }

  private tracks(trackIds: number[]): TrackRow[] {
    if (trackIds.length > MAX_FILES_PER_EDIT) {
      throw new EditRequestError('TOO_MANY', `At most ${MAX_FILES_PER_EDIT} songs can be edited at once`);
    }
    const rows = this.db
      .prepare(
        `SELECT t.id, t.path, t.title, t.format, t.folder_id, f.path AS root FROM tracks t JOIN folders f ON f.id = t.folder_id
         WHERE t.id IN (SELECT value FROM json_each(?))`,
      )
      .all(JSON.stringify(trackIds)) as unknown as TrackRow[];
    const byId = new Map(rows.map((r) => [r.id, r]));
    return trackIds.map((id) => byId.get(id)).filter((r): r is TrackRow => !!r); // keep the caller's order
  }

  private checkCanWrite() {
    if (this.readOnly) throw new EditRequestError('READ_ONLY', 'Editing is turned off for this installation');
    if (this.scanner.isRunning()) throw new EditRequestError('SCAN_RUNNING', 'A scan is running');
    if (this.running) throw new EditRequestError('EDIT_RUNNING', 'Another edit is running');
  }

  /** Current tags of the songs, read from the files, for the editor. */
  async readForEditing(trackIds: number[]): Promise<EditableFile[]> {
    const rows = this.tracks(trackIds);
    // Files are fetched PREFETCH_AT_ONCE at a time (see prefetchTags) while TagLib reads them in order.
    const slot = limiter(PREFETCH_AT_ONCE);
    const ready = rows.map((row) => slot(() => prefetchTags(row.path)).then(() => null, (err: unknown) => err));
    const out: EditableFile[] = [];
    for (const [i, row] of rows.entries()) {
      const base = { trackId: row.id, path: row.path, title: row.title, format: row.format };
      try {
        const prefetchError = await ready[i];
        if (prefetchError) throw prefetchError;
        const tags = await readTags(row.path);
        out.push({ ...base, fields: tags.fields, cover: tags.cover });
      } catch (err) {
        const e = toEditError(row.id, row.path, err);
        out.push({ ...base, fields: {}, cover: null, error: { code: e.code, message: e.message } });
      }
    }
    return out;
  }

  // --- Jobs ------------------------------------------------------------------------------------

  private startJob(kind: EditKind, total: number, run: (s: EditStatus) => Promise<void>): EditStatus {
    this.checkCanWrite();
    const s: EditStatus = (this.status = { ...idle(), state: 'running', kind, total, startedAt: new Date().toISOString() });
    this.running = run(s)
      .catch((err) => {
        this.addError(s, toEditError(null, '', err));
      })
      .then(() => {
        s.state = 'idle';
        s.finishedAt = new Date().toISOString();
        return this.getStatus();
      })
      .finally(() => {
        this.running = null;
      });
    return this.getStatus();
  }

  private addError(s: EditStatus, e: EditError) {
    s.failed++;
    if (s.errors.length < MAX_ERRORS_KEPT) s.errors.push(e);
  }

  private createBatch(kind: 'tags' | 'rename', summary: BatchSummary): number {
    return (this.db.prepare('INSERT INTO edit_batches(kind, summary) VALUES (?, ?) RETURNING id').get(kind, JSON.stringify(summary)) as {
      id: number;
    }).id;
  }

  /** Records the batch's file count, deletes it if nothing changed, and keeps only the latest entries. */
  private finishBatch(batchId: number, fileCount: number) {
    transaction(this.db, () => {
      if (fileCount === 0) this.db.prepare('DELETE FROM edit_batches WHERE id = ?').run(batchId);
      else this.db.prepare('UPDATE edit_batches SET file_count = ? WHERE id = ?').run(fileCount, batchId);
      this.db
        .prepare(`DELETE FROM edit_batches WHERE id NOT IN (SELECT id FROM edit_batches ORDER BY id DESC LIMIT ${HISTORY_KEPT})`)
        .run();
    });
  }

  /** Saves the same changes into every song (FR-40 to FR-43). */
  startTagEdit(trackIds: number[], changes: TagChanges): EditStatus {
    const rows = this.tracks(trackIds);
    return this.runTagJob(rows.map((row) => ({ row, changes })), changes.cover?.action);
  }

  /** Saves different changes into each song, as one undoable batch (table editor, BL-4). */
  startTableEdit(items: { trackId: number; changes: TagChanges }[]): EditStatus {
    const byId = new Map(items.map((i) => [i.trackId, i.changes]));
    const rows = this.tracks([...byId.keys()]);
    const cover = items.some((i) => i.changes.cover) ? 'replace' : undefined;
    return this.runTagJob(rows.map((row) => ({ row, changes: byId.get(row.id)! })), cover);
  }

  private runTagJob(jobs: { row: TrackRow; changes: TagChanges }[], cover?: NonNullable<TagChanges['cover']>['action']): EditStatus {
    if (!jobs.length) throw new EditRequestError('NOT_FOUND', 'No songs to edit');
    return this.startJob('tags', jobs.length, async (s) => {
      const fields = [...new Set(jobs.flatMap(({ changes }) => [...Object.keys(changes.set ?? {}), ...(changes.remove ?? [])]))];
      const batchId = (s.batchId = this.createBatch('tags', {
        fields, cover, titles: jobs.slice(0, 3).map(({ row }) => row.title ?? basename(row.path)),
      }));
      const insert = this.db.prepare(
        'INSERT INTO edit_items(batch_id, track_id, path_before, path_after, before, after) VALUES (?, ?, ?, ?, ?, ?)',
      );
      const changed: number[] = [];
      for (const { row, changes } of jobs) {
        try {
          const { before, after } = await applyChanges(row.path, changes);
          insert.run(batchId, row.id, row.path, row.path, JSON.stringify(before), JSON.stringify(after));
          changed.push(row.id);
        } catch (err) {
          this.addError(s, toEditError(row.id, row.path, err));
        }
        s.done++;
      }
      await reindexTracks(this.db, changed);
      this.finishBatch(batchId, changed.length);
      if (!changed.length) s.batchId = null;
    });
  }

  // --- Rename ----------------------------------------------------------------------------------

  private tokenValues(row: TrackRow): TokenValues {
    const t = this.db
      .prepare('SELECT artist, album_artist, album, title, track_no, disc_no, year, genre FROM tracks WHERE id = ?')
      .get(row.id) as Record<string, string | number | null>;
    const values: TokenValues = {};
    // Any tag stored for the song can be used, e.g. {composer}, {mood}, {label}.
    for (const tag of this.db.prepare('SELECT key, value FROM tags WHERE track_id = ? ORDER BY rowid').all(row.id) as {
      key: string;
      value: string;
    }[]) {
      const key = tag.key.toLowerCase();
      if (/^[a-z0-9_]+$/.test(key) && values[key] == null) values[key] = tag.value;
    }
    const name = basename(row.path, extname(row.path));
    Object.assign(values, {
      artist: t.artist, albumartist: t.album_artist ?? t.artist, album: t.album, title: t.title ?? name,
      track: t.track_no?.toString(), disc: t.disc_no?.toString(), year: t.year?.toString(), genre: t.genre,
      filename: name,
    });
    return values;
  }

  /** New names for the songs, with problems marked; nothing is renamed. */
  async previewRename(trackIds: number[], pattern: string): Promise<RenamePreviewItem[]> {
    try {
      validatePattern(pattern);
    } catch (err) {
      throw new EditRequestError('INVALID_PATTERN', (err as Error).message, (err as PatternError).reason);
    }
    const rows = this.tracks(trackIds);
    const items: RenamePreviewItem[] = [];
    const targets = new Map<string, number>(); // lower-case target -> count
    for (const row of rows) {
      const from = relative(row.root, row.path).split(/[\\/]/).join('/');
      const { relPath, missing } = resolvePattern(pattern, this.tokenValues(row), row.path);
      if (!relPath) {
        items.push({ trackId: row.id, from, to: null, status: 'missing', missing });
        continue;
      }
      const to = targetPath(row.root, relPath);
      const key = to.toLowerCase();
      targets.set(key, (targets.get(key) ?? 0) + 1);
      let status: RenameStatus = 'ok';
      if (to === row.path) status = 'unchanged';
      else if ((await exists(to)) && !(await sameFile(to, row.path))) status = 'exists';
      items.push({ trackId: row.id, from, to: relPath, status });
    }
    for (const item of items) {
      const row = rows.find((r) => r.id === item.trackId)!;
      if (item.to && item.status === 'ok' && targets.get(targetPath(row.root, item.to).toLowerCase())! > 1) item.status = 'duplicate';
    }
    return items;
  }

  /** Renames the songs whose preview is "ok" (FR-44). */
  async startRename(trackIds: number[], pattern: string): Promise<EditStatus> {
    this.checkCanWrite();
    const preview = await this.previewRename(trackIds, pattern);
    const rows = new Map(this.tracks(trackIds).map((r) => [r.id, r]));
    const todo = preview.filter((p) => p.status === 'ok');
    if (!todo.length) throw new EditRequestError('NOT_FOUND', 'No songs can be renamed with this pattern');
    return this.startJob('rename', todo.length, async (s) => {
      const batchId = (s.batchId = this.createBatch('rename', {
        pattern, titles: todo.slice(0, 3).map((p) => rows.get(p.trackId)!.title ?? basename(p.from)),
      }));
      const insert = this.db.prepare('INSERT INTO edit_items(batch_id, track_id, path_before, path_after) VALUES (?, ?, ?, ?)');
      const moved: number[] = [];
      for (const item of todo) {
        const row = rows.get(item.trackId)!;
        const to = targetPath(row.root, item.to!);
        try {
          await moveFile(row.path, to);
          this.setTrackPath(row.id, to, row.root);
          insert.run(batchId, row.id, row.path, to);
          moved.push(row.id);
          await removeEmptyFolders(dirname(row.path), row.root);
        } catch (err) {
          this.addError(s, toEditError(row.id, row.path, err));
        }
        s.done++;
      }
      await reindexTracks(this.db, moved);
      this.finishBatch(batchId, moved.length);
      if (!moved.length) s.batchId = null;
    });
  }

  private setTrackPath(trackId: number, path: string, root: string) {
    this.db
      .prepare('UPDATE tracks SET path = ?, rel_path = ?, filename = ? WHERE id = ?')
      .run(path, relative(root, path), basename(path), trackId);
  }

  // --- History and undo ------------------------------------------------------------------------

  history(limit = 50): EditBatch[] {
    const rows = this.db
      .prepare('SELECT id, kind, summary, file_count, created_at, undone_at FROM edit_batches ORDER BY id DESC LIMIT ?')
      .all(limit) as unknown as (Omit<EditBatch, 'summary'> & { summary: string })[];
    return rows.map((r) => ({ ...r, summary: JSON.parse(r.summary) as BatchSummary }));
  }

  /** Undoes an edit or rename (FR-45). Files changed again since then are skipped and reported. */
  startUndo(batchId: number): EditStatus {
    const batch = this.db.prepare('SELECT kind, undone_at FROM edit_batches WHERE id = ?').get(batchId) as
      | { kind: 'tags' | 'rename'; undone_at: string | null }
      | undefined;
    if (!batch) throw new EditRequestError('NOT_FOUND', 'Not found');
    if (batch.undone_at) throw new EditRequestError('ALREADY_UNDONE', 'This edit was already undone');
    const items = this.db
      .prepare('SELECT track_id, path_before, path_after, before, after FROM edit_items WHERE batch_id = ? ORDER BY id DESC')
      .all(batchId) as { track_id: number | null; path_before: string; path_after: string; before: string | null; after: string | null }[];

    return this.startJob('undo', items.length, async (s) => {
      s.batchId = batchId;
      const restored: number[] = [];
      const currentPath = (trackId: number | null, fallback: string) =>
        (trackId != null && (this.db.prepare('SELECT path FROM tracks WHERE id = ?').get(trackId) as { path: string } | undefined)?.path) ||
        fallback;
      for (const item of items) {
        const path = currentPath(item.track_id, item.path_after);
        try {
          if (batch.kind === 'tags') {
            const after = JSON.parse(item.after!) as TagSnapshot;
            const now = await readTags(path);
            if (!sameFields(now.fields, after.fields)) {
              this.addError(s, { trackId: item.track_id, path, code: 'CHANGED_SINCE', message: 'The song was changed again after this edit' });
              s.done++;
              continue;
            }
            await restoreSnapshot(path, JSON.parse(item.before!) as TagSnapshot);
          } else {
            if (path !== item.path_after) {
              this.addError(s, { trackId: item.track_id, path, code: 'CHANGED_SINCE', message: 'The file was moved again after this rename' });
              s.done++;
              continue;
            }
            const root = this.rootOf(item.track_id);
            await moveFile(item.path_after, item.path_before);
            if (item.track_id != null && root) this.setTrackPath(item.track_id, item.path_before, root);
            if (root) await removeEmptyFolders(dirname(item.path_after), root);
          }
          if (item.track_id != null) restored.push(item.track_id);
        } catch (err) {
          this.addError(s, toEditError(item.track_id, path, err));
        }
        s.done++;
      }
      await reindexTracks(this.db, restored);
      if (restored.length) this.db.prepare("UPDATE edit_batches SET undone_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?").run(batchId);
    });
  }

  private rootOf(trackId: number | null): string | null {
    if (trackId == null) return null;
    return (
      (this.db.prepare('SELECT f.path FROM tracks t JOIN folders f ON f.id = t.folder_id WHERE t.id = ?').get(trackId) as
        | { path: string }
        | undefined)?.path ?? null
    );
  }
}

export { PatternError };
