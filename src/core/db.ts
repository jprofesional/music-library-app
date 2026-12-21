import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type DB = DatabaseSync;

/** Reserved filter key of the folder filter (FR-18). Tag keys never use it. */
export const FOLDER_FILTER_KEY = '@folder';

const SCHEMA_VERSION = 5;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS folders (
  id INTEGER PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  added_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS albums (
  id INTEGER PRIMARY KEY,
  album_key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  artist TEXT,
  year INTEGER,
  track_count INTEGER NOT NULL DEFAULT 0,
  cover_track_id INTEGER
);

CREATE TABLE IF NOT EXISTS tracks (
  id INTEGER PRIMARY KEY,
  folder_id INTEGER NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
  path TEXT NOT NULL UNIQUE,
  rel_path TEXT NOT NULL,
  filename TEXT NOT NULL,
  size INTEGER NOT NULL,
  mtime INTEGER NOT NULL,
  format TEXT,
  duration REAL,
  bitrate INTEGER,
  title TEXT,
  artist TEXT,
  album TEXT,
  album_artist TEXT,
  album_id INTEGER REFERENCES albums(id) ON DELETE SET NULL,
  track_no INTEGER,
  disc_no INTEGER,
  year INTEGER,
  genre TEXT,
  scan_id INTEGER NOT NULL,
  error TEXT
);
CREATE INDEX IF NOT EXISTS tracks_folder_scan ON tracks(folder_id, scan_id);
CREATE INDEX IF NOT EXISTS tracks_album ON tracks(album_id, disc_no, track_no);
CREATE INDEX IF NOT EXISTS tracks_sort ON tracks(artist, album, disc_no, track_no);

-- Every metadata value of every track: common (cross-format) fields and native frames.
CREATE TABLE IF NOT EXISTS tags (
  track_id INTEGER NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  num REAL
);
CREATE INDEX IF NOT EXISTS tags_key_value ON tags(key, value, track_id);
CREATE INDEX IF NOT EXISTS tags_key_num ON tags(key, num, track_id) WHERE num IS NOT NULL;
CREATE INDEX IF NOT EXISTS tags_track ON tags(track_id);

-- Full-text index: rowid = tracks.id. Text = file name, relative path and all tag values.
CREATE VIRTUAL TABLE IF NOT EXISTS track_fts USING fts5(
  text,
  tokenize = 'unicode61 remove_diacritics 2',
  prefix = '2 3'
);

-- Pre-computed list of known tag keys (rebuilt after each scan).
CREATE TABLE IF NOT EXISTS tag_keys (
  key TEXT PRIMARY KEY,
  track_count INTEGER NOT NULL,
  numeric INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS playlists (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS playlist_items (
  id INTEGER PRIMARY KEY,
  playlist_id INTEGER NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
  track_id INTEGER NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
  position INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS playlist_items_order ON playlist_items(playlist_id, position);
`;

// Version 2: edit history for undo (metadata editor, ADR-5).
const SCHEMA_V2 = `
CREATE TABLE IF NOT EXISTS edit_batches (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,                -- 'tags' or 'rename'
  summary TEXT NOT NULL,             -- JSON: what changed, for the history list
  file_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  undone_at TEXT
);

CREATE TABLE IF NOT EXISTS edit_items (
  id INTEGER PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES edit_batches(id) ON DELETE CASCADE,
  track_id INTEGER,                  -- not a foreign key: history outlives removed tracks
  path_before TEXT NOT NULL,
  path_after TEXT NOT NULL,
  before TEXT,                       -- JSON TagSnapshot (tags edits)
  after TEXT                         -- JSON TagSnapshot (tags edits)
);
CREATE INDEX IF NOT EXISTS edit_items_batch ON edit_items(batch_id);
`;

// Version 3: folder filter (FR-18, ADR-6). Every track gets its folder as a generated column, and `dirs` lists the
// folders that directly hold songs with their counts, kept up to date by triggers on every insert, delete and move.
const SCHEMA_V3 = `
ALTER TABLE tracks ADD COLUMN dir TEXT GENERATED ALWAYS AS (substr(path, 1, length(path) - length(filename) - 1)) VIRTUAL;
CREATE INDEX IF NOT EXISTS tracks_dir ON tracks(dir);

CREATE TABLE IF NOT EXISTS dirs (
  path TEXT PRIMARY KEY,             -- folder path, without a trailing separator
  tracks INTEGER NOT NULL            -- songs directly in this folder (not in subfolders)
) WITHOUT ROWID;
INSERT INTO dirs(path, tracks) SELECT dir, count(*) FROM tracks GROUP BY dir;

CREATE TRIGGER IF NOT EXISTS dirs_track_insert AFTER INSERT ON tracks BEGIN
  INSERT INTO dirs(path, tracks) VALUES (NEW.dir, 1) ON CONFLICT(path) DO UPDATE SET tracks = tracks + 1;
END;
CREATE TRIGGER IF NOT EXISTS dirs_track_delete AFTER DELETE ON tracks BEGIN
  UPDATE dirs SET tracks = tracks - 1 WHERE path = OLD.dir;
  DELETE FROM dirs WHERE path = OLD.dir AND tracks <= 0;
END;
CREATE TRIGGER IF NOT EXISTS dirs_track_move AFTER UPDATE OF path, filename ON tracks WHEN OLD.dir IS NOT NEW.dir BEGIN
  UPDATE dirs SET tracks = tracks - 1 WHERE path = OLD.dir;
  DELETE FROM dirs WHERE path = OLD.dir AND tracks <= 0;
  INSERT INTO dirs(path, tracks) VALUES (NEW.dir, 1) ON CONFLICT(path) DO UPDATE SET tracks = tracks + 1;
END;
`;

// Version 4 (BL-5): when each song was added to the library ("Date added" column; songs already in the library get
// the date their library folder was added, which is when they were first scanned), and an index for sorting by tags.
const SCHEMA_V4 = `
ALTER TABLE tracks ADD COLUMN added_at INTEGER;
UPDATE tracks SET added_at = (SELECT unixepoch(f.added_at) FROM folders f WHERE f.id = tracks.folder_id);
-- Sorting the song list by a text tag reads this index in order (numeric tags use tags_key_num). Long values such as
-- lyrics are left out to keep it small; they sort with the blanks.
CREATE INDEX IF NOT EXISTS tags_key_text ON tags(key, value COLLATE NOCASE, track_id) WHERE length(value) <= 120;
`;

// Version 5 (BL-31): removing a library folder marks it first, which hides its songs at once; its songs are then
// deleted in the background (folder-removal.ts) and the folder's row last.
const SCHEMA_V5 = `
ALTER TABLE folders ADD COLUMN removed_at TEXT;
`;

export function openDatabase(path: string): DB {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = NORMAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  const { user_version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  if (user_version < SCHEMA_VERSION) {
    if (user_version < 1) db.exec(SCHEMA);
    if (user_version < 2) db.exec(SCHEMA_V2);
    if (user_version < 3) {
      transaction(db, () => {
        db.exec(SCHEMA_V3);
        // The folder filter is shown first, also for people who already picked their own filters.
        const saved = getSetting<string[] | null>(db, 'filterKeys', null);
        if (saved && !saved.includes(FOLDER_FILTER_KEY)) setSetting(db, 'filterKeys', [FOLDER_FILTER_KEY, ...saved]);
      });
    }
    if (user_version < 4) transaction(db, () => db.exec(SCHEMA_V4));
    if (user_version < 5) transaction(db, () => db.exec(SCHEMA_V5));
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  }
  // Databases from earlier versions have no statistics; small ones get them now, large ones at their next scan (ADR-11).
  if (!hasStatistics(db)) {
    const { n } = db.prepare('SELECT count(*) AS n FROM tracks').get() as { n: number };
    if (n > 0 && n <= ANALYZE_AT_OPEN_MAX_TRACKS) analyze(db);
  }
  return db;
}

/** Up to this many songs, a database without statistics is analyzed when it is opened (about 1 s at 50,000 songs). */
export const ANALYZE_AT_OPEN_MAX_TRACKS = 50_000;

/**
 * Gathers SQLite's statistics about the data (ANALYZE), which it uses to choose how to run each query. Without them,
 * some searches on a 1M-song library took minutes instead of a fraction of a second. The whole data is read
 * (about 2 s at 100,000 songs, 30 s at 1M): sampled statistics (analysis_limit) make every tag name look rare and
 * lead to slow plans too.
 */
export function analyze(db: DB): void {
  db.exec('PRAGMA analysis_limit = 0');
  db.exec('ANALYZE');
}

/** Whether the database has statistics from ANALYZE. */
export function hasStatistics(db: DB): boolean {
  const table = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sqlite_stat1'").get();
  return !!table && !!db.prepare('SELECT 1 FROM sqlite_stat1 LIMIT 1').get();
}

/** Runs fn inside a transaction (BEGIN/COMMIT, ROLLBACK on error). */
export function transaction<T>(db: DB, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function getSetting<T>(db: DB, key: string, fallback: T): T {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? (JSON.parse(row.value) as T) : fallback;
}

export function setSetting(db: DB, key: string, value: unknown): void {
  db.prepare('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    JSON.stringify(value),
  );
}
