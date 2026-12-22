// Local user profiles (BL-18, ADR-15). The scanned songs are stored once; each working profile sees the songs of its
// own library folders, and has its own settings and playlists. The admin profile only manages profiles.
//
// Songs belong to the deepest library folder that contains them, whichever profile added it. A profile sees its own
// library folders and every library folder inside them, so with nested folders (one profile has Music, another
// Music/Rock) each song is stored once and both profiles see it. Which songs a profile sees is decided by folder ids,
// which keeps the fast paths of ARCHITECTURE.md section 6.
import { sep } from 'node:path';
import { transaction, type DB } from './db.js';

export type ProfileKind = 'admin' | 'working';

export interface Profile {
  id: number;
  kind: ProfileKind;
  /** Null until the profile is given a name (the UI shows a default one). */
  name: string | null;
  avatar: string;
  hasPassword: boolean;
  active: boolean;
  created_at: string;
}

interface ProfileRow {
  id: number;
  kind: ProfileKind;
  name: string | null;
  avatar: string;
  password_hash: string | null;
  active: number;
  created_at: string;
}

const toProfile = (r: ProfileRow): Profile => ({
  id: r.id, kind: r.kind, name: r.name, avatar: r.avatar, hasPassword: r.password_hash !== null, active: !!r.active,
  created_at: r.created_at,
});

export function listProfiles(db: DB): Profile[] {
  return (db.prepare('SELECT * FROM profiles ORDER BY kind, id').all() as unknown as ProfileRow[]).map(toProfile);
}

export function getProfile(db: DB, id: number): Profile | null {
  const row = db.prepare('SELECT * FROM profiles WHERE id = ?').get(id) as ProfileRow | undefined;
  return row ? toProfile(row) : null;
}

/** Adds a working profile. */
export function createProfile(db: DB, name: string | null = null): Profile {
  const { id } = db.prepare("INSERT INTO profiles(kind, name) VALUES ('working', ?) RETURNING id").get(name) as { id: number };
  return getProfile(db, id)!;
}

/**
 * The working profile used when a request names none: the only active working profile, when it has no password (the
 * profile picker is skipped then, BL-18). Null when the user has to pick a profile.
 */
export function automaticProfile(db: DB): number | null {
  const rows = db.prepare("SELECT id, password_hash FROM profiles WHERE kind = 'working' AND active = 1 LIMIT 2").all() as {
    id: number;
    password_hash: string | null;
  }[];
  return rows.length === 1 && rows[0].password_hash === null ? rows[0].id : null;
}

/**
 * The working profile for code that names none (tests, tools): the automatic one, or else the first active working
 * profile. Every database has one from the start (schema version 6).
 */
export function defaultProfile(db: DB): number {
  const id = automaticProfile(db) ?? firstWorkingProfile(db);
  if (id === null) throw new Error('No working profile');
  return id;
}

/** The first active working profile, or null when there is none (the admin deleted or deactivated them all). */
export function firstWorkingProfile(db: DB): number | null {
  const row = db.prepare("SELECT id FROM profiles WHERE kind = 'working' AND active = 1 ORDER BY id LIMIT 1").get() as
    | { id: number }
    | undefined;
  return row?.id ?? null;
}

/** Whether `path` is `root` or inside it. */
export function isInside(path: string, root: string): boolean {
  const key = root.endsWith(sep) ? root.slice(0, -1) : root;
  return path === root || path.startsWith(key + sep);
}

interface FolderRow {
  id: number;
  path: string;
  removed_at: string | null;
}

const allFolders = (db: DB) => db.prepare('SELECT id, path, removed_at FROM folders').all() as unknown as FolderRow[];

/** The paths of a profile's own library folders. */
export function profileFolderPaths(db: DB, profileId: number): string[] {
  return (
    db
      .prepare('SELECT f.path FROM profile_folders pf JOIN folders f ON f.id = pf.folder_id WHERE pf.profile_id = ? ORDER BY f.path')
      .all(profileId) as { path: string }[]
  ).map((r) => r.path);
}

/**
 * The library folders whose songs a profile sees: its own and every one inside them, also those being removed (their
 * songs are moving to the folder that contains them).
 */
export function visibleFolders(db: DB, profileId: number): FolderRow[] {
  const roots = profileFolderPaths(db, profileId);
  return allFolders(db).filter((f) => roots.some((r) => isInside(f.path, r)));
}

/** The library folders whose songs a profile doesn't see (other profiles' folders, removed ones). */
export function hiddenFolderIds(db: DB, profileId: number): number[] {
  const visible = new Set(visibleFolders(db, profileId).map((f) => f.id));
  return allFolders(db).filter((f) => !visible.has(f.id)).map((f) => f.id);
}

/** The library folders a scan for this profile goes through: the visible ones not being removed. */
export function foldersToScan(db: DB, profileId: number): { id: number; path: string }[] {
  return visibleFolders(db, profileId)
    .filter((f) => f.removed_at === null)
    .sort((a, b) => a.path.localeCompare(b.path))
    .map(({ id, path }) => ({ id, path }));
}

/** The library folders (of any profile, not being removed) strictly inside `path`: a scan of `path` leaves them out. */
export function libraryFoldersInside(db: DB, path: string): string[] {
  return allFolders(db).filter((f) => f.removed_at === null && f.path !== path && isInside(f.path, path)).map((f) => f.path);
}

/** The closest library folder (not being removed) that contains `path`, other than `path` itself. */
export function enclosingFolder(db: DB, path: string): { id: number; path: string } | null {
  let best: FolderRow | null = null;
  for (const f of allFolders(db)) {
    if (f.removed_at !== null || f.path === path || !isInside(path, f.path)) continue;
    if (!best || f.path.length > best.path.length) best = f;
  }
  return best ? { id: best.id, path: best.path } : null;
}

export function getProfileSetting<T>(db: DB, profileId: number, key: string, fallback: T): T {
  const row = db.prepare('SELECT value FROM profile_settings WHERE profile_id = ? AND key = ?').get(profileId, key) as
    | { value: string }
    | undefined;
  return row ? (JSON.parse(row.value) as T) : fallback;
}

export function setProfileSetting(db: DB, profileId: number, key: string, value: unknown): void {
  db.prepare(
    `INSERT INTO profile_settings(profile_id, key, value) VALUES (?, ?, ?)
     ON CONFLICT(profile_id, key) DO UPDATE SET value = excluded.value`,
  ).run(profileId, key, JSON.stringify(value));
}

/** A working profile's password hash, or null when it has none (or there is no such working profile). */
export function profilePasswordHash(db: DB, profileId: number): string | null {
  const row = db.prepare("SELECT password_hash FROM profiles WHERE id = ? AND kind = 'working'").get(profileId) as
    | { password_hash: string | null }
    | undefined;
  return row?.password_hash ?? null;
}

/** Sets or removes (null) a working profile's password hash. */
export function setProfilePasswordHash(db: DB, profileId: number, hash: string | null): void {
  db.prepare("UPDATE profiles SET password_hash = ? WHERE id = ? AND kind = 'working'").run(hash, profileId);
}

/** An active working profile, or null. */
export function activeWorkingProfile(db: DB, profileId: number): Profile | null {
  const profile = getProfile(db, profileId);
  return profile && profile.kind === 'working' && profile.active ? profile : null;
}

/** Avatars (BL-18): a built-in icon on a color, written "icon:color"; '' is the default (the name's initial). */
export const AVATAR_ICONS = [
  'note', 'headphones', 'vinyl', 'guitar', 'piano', 'microphone', 'drum', 'star', 'heart', 'moon', 'sun', 'leaf',
] as const;
export const AVATAR_COLORS = ['blue', 'green', 'purple', 'orange', 'pink', 'teal'] as const;
export const AVATAR_PATTERN = `^(|(${AVATAR_ICONS.join('|')}):(${AVATAR_COLORS.join('|')}))$`;

/** Changes a working profile's name, avatar or whether it is active. Returns false when there is no such profile. */
export function updateProfile(
  db: DB,
  profileId: number,
  changes: { name?: string; avatar?: string; active?: boolean },
): boolean {
  const sets: string[] = [];
  const params: (string | number)[] = [];
  if (changes.name !== undefined) {
    sets.push('name = ?');
    params.push(changes.name.trim());
  }
  if (changes.avatar !== undefined) {
    sets.push('avatar = ?');
    params.push(changes.avatar);
  }
  if (changes.active !== undefined) {
    sets.push('active = ?');
    params.push(changes.active ? 1 : 0);
  }
  if (!sets.length) return isWorkingProfile(db, profileId);
  return db.prepare(`UPDATE profiles SET ${sets.join(', ')} WHERE id = ? AND kind = 'working'`).run(...params, profileId).changes > 0;
}

const isWorkingProfile = (db: DB, profileId: number) =>
  !!db.prepare("SELECT 1 FROM profiles WHERE id = ? AND kind = 'working'").get(profileId);

/**
 * Deletes a working profile with its settings and playlists (FR-86). Its library folders that no other profile has are
 * marked as removed, so their songs leave the library in the background (FolderRemoval), as when a folder is removed
 * in Settings. Returns false when there is no such profile.
 */
export function deleteProfile(db: DB, profileId: number): boolean {
  return transaction(db, () => {
    if (!isWorkingProfile(db, profileId)) return false;
    db.prepare(
      `UPDATE folders SET removed_at = datetime('now')
       WHERE id IN (SELECT folder_id FROM profile_folders WHERE profile_id = ?)
         AND NOT EXISTS (SELECT 1 FROM profile_folders o WHERE o.folder_id = folders.id AND o.profile_id <> ?)`,
    ).run(profileId, profileId);
    db.prepare('DELETE FROM profiles WHERE id = ?').run(profileId); // folder links, settings and playlists cascade
    return true;
  });
}
