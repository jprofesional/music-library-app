import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type DB = DatabaseSync;

/** Reserved filter key of the folder filter (FR-18). Tag keys never use it. */
export const FOLDER_FILTER_KEY = '@folder';
/** Key of the "In an album" filter (FR-89) in the filter list. Not a tag either. */
export const ALBUM_FILTER_KEY = '@inalbum';

const SCHEMA_VERSION = 9;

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

// Version 6 (BL-18, ADR-15): local user profiles. The scanned songs stay shared; each working profile has its own
// library folders, settings and playlists. The admin profile only manages profiles (its password is kept in a file of
// its own, see BL-18). Existing settings, folders and playlists become the first working profile's.
const SCHEMA_V6 = `
CREATE TABLE IF NOT EXISTS profiles (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('admin', 'working')),
  name TEXT,                          -- null until it is given one (shown with a default name)
  avatar TEXT NOT NULL DEFAULT '',    -- one of the built-in avatars ('' = the default)
  password_hash TEXT,                 -- working profiles only; null = no password
  active INTEGER NOT NULL DEFAULT 1,  -- 0 = deactivated by the admin
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS profiles_one_admin ON profiles(kind) WHERE kind = 'admin';

-- Each profile's library folders. A folder (and its songs) stays while any profile has it.
CREATE TABLE IF NOT EXISTS profile_folders (
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  folder_id INTEGER NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
  added_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (profile_id, folder_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS profile_folders_folder ON profile_folders(folder_id);

-- Each profile's settings (the UI settings, its filters); settings for the whole computer stay in settings.
CREATE TABLE IF NOT EXISTS profile_settings (
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (profile_id, key)
) WITHOUT ROWID;

ALTER TABLE playlists ADD COLUMN profile_id INTEGER REFERENCES profiles(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS playlists_profile ON playlists(profile_id);

INSERT INTO profiles(kind) VALUES ('admin');
INSERT INTO profiles(kind) VALUES ('working');
INSERT INTO profile_folders(profile_id, folder_id, added_at)
  SELECT (SELECT id FROM profiles WHERE kind = 'working'), id, added_at FROM folders WHERE removed_at IS NULL;
-- Automatic updates belong to the computer; everything else in the UI settings to the profile.
INSERT INTO settings(key, value)
  SELECT 'autoUpdate', json_type(value, '$.autoUpdate') FROM settings
  WHERE key = 'ui' AND json_type(value, '$.autoUpdate') IN ('true', 'false');
INSERT INTO profile_settings(profile_id, key, value)
  SELECT (SELECT id FROM profiles WHERE kind = 'working'), key,
    CASE WHEN key = 'ui' THEN json_remove(value, '$.autoUpdate') ELSE value END
  FROM settings WHERE key IN ('ui', 'filterKeys');
DELETE FROM settings WHERE key IN ('ui', 'filterKeys');
UPDATE playlists SET profile_id = (SELECT id FROM profiles WHERE kind = 'working');
`;

/**
 * Schema version 7 (no change to the tables): the "In an album" filter (BL-32) is also shown to profiles that already
 * picked their own filters, after the Folder filter, or first.
 */
function offerAlbumFilter(db: DB): void {
  const save = db.prepare('UPDATE profile_settings SET value = ? WHERE profile_id = ? AND key = ?');
  const rows = db.prepare("SELECT profile_id, value FROM profile_settings WHERE key = 'filterKeys'").all() as { profile_id: number; value: string }[];
  for (const { profile_id, value } of rows) {
    const keys = JSON.parse(value) as string[];
    if (keys.includes(ALBUM_FILTER_KEY)) continue;
    keys.splice(keys.indexOf(FOLDER_FILTER_KEY) + 1, 0, ALBUM_FILTER_KEY);
    save.run(JSON.stringify(keys), profile_id, 'filterKeys');
  }
}

// Version 9 (BL-10, ADR-17): whether each song is locked. A copy of what its file says, read by the scan.
const SCHEMA_V9 = `
ALTER TABLE tracks ADD COLUMN locked INTEGER NOT NULL DEFAULT 0;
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
    if (user_version < 6) transaction(db, () => db.exec(SCHEMA_V6));
    if (user_version < 7) transaction(db, () => offerAlbumFilter(db));
    // Earlier versions left out custom tags whose value equalled another tag's. The next scan of each song's folder
    // reads it again, as it does with a file whose date changed.
    if (user_version < 8) db.exec('UPDATE tracks SET mtime = -1');
    if (user_version < 9) db.exec(SCHEMA_V9);
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  }
  // Databases from earlier versions have no statistics: small ones get them now, large ones get estimates until their
  // next scan (ADR-11, ADR-13).
  if (!hasStatistics(db)) refreshStatistics(db);
  return db;
}

/** Up to this many songs, statistics are gathered in full outside a scan (about 1 s at 50,000 songs). */
export const ANALYZE_AT_OPEN_MAX_TRACKS = 50_000;

/**
 * Gives SQLite statistics without a scan: in full for small libraries, estimated for larger ones, where a full ANALYZE
 * would hold the database's write lock for 30 s or more at 1M songs.
 */
export function refreshStatistics(db: DB, analyzeUpTo = ANALYZE_AT_OPEN_MAX_TRACKS): void {
  const { n } = db.prepare('SELECT count(*) AS n FROM tracks').get() as { n: number };
  if (n === 0) return;
  if (n <= analyzeUpTo) analyze(db);
  else estimateStatistics(db, n);
}

/** Setting that marks the statistics as estimated, so the next scan gathers them in full. */
const ESTIMATED = 'statisticsEstimated';

/**
 * Writes estimated statistics for the tags table's indexes from the tag-name totals (tag_keys), in milliseconds.
 * Those are the statistics that decide the slow plans: at 1M songs, a text search with a filter sorted by a tag took
 * 147 s without statistics, and with these estimates it runs as with a full ANALYZE (every captured query plan matched,
 * whatever the songs-per-value guess, from 1 to 10,000). The other tables' statistics changed no plan. SQLite allows
 * writing sqlite_stat1; the next scan replaces the estimates with a full ANALYZE (see statisticsEstimated).
 */
export function estimateStatistics(db: DB, songs: number): void {
  const t = db.prepare(
    'SELECT sum(track_count) AS rows, count(*) AS keys, sum(CASE WHEN numeric THEN track_count ELSE 0 END) AS numRows FROM tag_keys',
  ).get() as { rows: number | null; keys: number; numRows: number | null };
  const rows = t.rows ?? 0;
  if (!rows) return;
  const perKey = Math.max(1, Math.round(rows / t.keys));
  // Songs per tag value: not known from the totals, and no plan measured depended on it.
  const perValue = 10;
  const stats: [string, string][] = [
    ['tags_key_value', `${rows} ${perKey} ${perValue} 1`],
    ['tags_key_text', `${rows} ${perKey} ${perValue} 1`],
    ['tags_key_num', `${t.numRows ?? 0} ${perKey} ${perValue} 1`],
    ['tags_track', `${rows} ${Math.max(1, Math.round(rows / songs))}`],
  ];
  // Creates sqlite_stat1 if it doesn't exist yet (the settings table is tiny).
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sqlite_stat1'").get()) db.exec('ANALYZE settings');
  transaction(db, () => {
    db.exec("DELETE FROM sqlite_stat1 WHERE tbl = 'tags'");
    const insert = db.prepare("INSERT INTO sqlite_stat1 (tbl, idx, stat) VALUES ('tags', ?, ?)");
    for (const [idx, stat] of stats) insert.run(idx, stat);
    setSetting(db, ESTIMATED, true);
    statisticsChanged(db);
  });
  db.exec('ANALYZE sqlite_schema'); // loads the new statistics into this connection
}

/** Whether the statistics are estimates (estimateStatistics) that a scan should replace. */
export function statisticsEstimated(db: DB): boolean {
  return getSetting(db, ESTIMATED, false);
}

/**
 * Gathers SQLite's statistics about the data (ANALYZE), which it uses to choose how to run each query. Without them,
 * some searches on a 1M-song library took minutes instead of a fraction of a second. The whole data is read
 * (about 2 s at 100,000 songs, 30 s at 1M): sampled statistics (analysis_limit) make every tag name look rare and
 * lead to slow plans too.
 */
export function analyze(db: DB): void {
  db.exec('PRAGMA analysis_limit = 0');
  db.exec('ANALYZE');
  db.prepare('DELETE FROM settings WHERE key = ?').run(ESTIMATED);
  statisticsChanged(db);
}

/**
 * Other open connections keep the statistics they loaded, and read-only ones can't reload them; the read workers
 * reopen their connection when this number changes (read-worker.ts).
 */
export function statisticsVersion(db: DB): number {
  return getSetting(db, 'statisticsVersion', 0);
}

function statisticsChanged(db: DB): void {
  setSetting(db, 'statisticsVersion', statisticsVersion(db) + 1);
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
