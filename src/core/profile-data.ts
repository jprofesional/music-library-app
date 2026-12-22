// Profile data (BL-18, FR-87): what happens to it when the app is uninstalled, deleting it now, and the clean-up the
// Windows uninstaller runs. Music files are never touched: only the library database and the app's own files.
import { deleteRemovedFolderSongs, removedFolders } from './library.js';
import { transaction, getSetting, setSetting, type DB } from './db.js';
import { deleteProfile, getProfileSetting, listProfiles, setProfileSetting } from './profiles.js';

/** What happens to data when the app is uninstalled: asked at the time (the default), kept, or deleted. */
export type UninstallChoice = 'ask' | 'keep' | 'delete';
export const UNINSTALL_CHOICES: UninstallChoice[] = ['ask', 'keep', 'delete'];

const KEY = 'onUninstall';

/** A working profile's choice, or the admin's for the whole app (no profile). */
export function uninstallChoice(db: DB, profileId?: number): UninstallChoice {
  return profileId === undefined ? getSetting(db, KEY, 'ask') : getProfileSetting(db, profileId, KEY, 'ask');
}

export function setUninstallChoice(db: DB, choice: UninstallChoice, profileId?: number): void {
  if (profileId === undefined) setSetting(db, KEY, choice);
  else setProfileSetting(db, profileId, KEY, choice);
}

/**
 * Takes every song of removed library folders out of the library right away, instead of in the background
 * (FolderRemoval): for the uninstaller's clean-up, which has no background.
 */
export function finishFolderRemovals(db: DB): void {
  for (const folder of removedFolders(db)) {
    while (deleteRemovedFolderSongs(db, folder.id, 1000)) {
      // a chunk at a time, until the folder itself is gone
    }
  }
}

/**
 * Back to a fresh install (the admin's "Delete all data now"): every profile, playlist, setting and scanned song is
 * deleted, and the database starts over with the admin profile and one working profile without a name or password.
 * The admin password file is reset by the caller. The freed space is given back to the disk, so the old data doesn't
 * linger in the file.
 */
export function deleteAllData(db: DB): void {
  transaction(db, () => {
    db.exec(`
      DELETE FROM playlists; DELETE FROM profiles; DELETE FROM edit_items; DELETE FROM edit_batches;
      DELETE FROM track_fts; DELETE FROM tags; DELETE FROM tracks; DELETE FROM albums; DELETE FROM folders;
      DELETE FROM dirs; DELETE FROM tag_keys; DELETE FROM settings;
      INSERT INTO profiles(kind) VALUES ('admin');
      INSERT INTO profiles(kind) VALUES ('working');
    `);
  });
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  db.exec('VACUUM');
}

/** What the uninstaller's clean-up does with the data (FR-87), from the admin's and the profiles' choices. */
export interface UninstallPlan {
  /** Delete the whole data folder (the admin chose "delete", or every profile's data goes). */
  everything: boolean;
  /** Working profiles to ask about (their choice, and the admin's, is "ask"). */
  ask: { id: number; name: string | null }[];
  /** Working profiles whose data is deleted without asking. */
  remove: number[];
}

/**
 * The admin's choice comes first: "delete" deletes everything, "keep" keeps everything. With "ask" (the default),
 * each profile's own choice applies, and only the profiles set to "ask" are asked about.
 */
export function planUninstall(db: DB): UninstallPlan {
  const admin = uninstallChoice(db);
  if (admin === 'delete') return { everything: true, ask: [], remove: [] };
  if (admin === 'keep') return { everything: false, ask: [], remove: [] };
  const working = listProfiles(db).filter((p) => p.kind === 'working');
  const ask = working.filter((p) => uninstallChoice(db, p.id) === 'ask').map((p) => ({ id: p.id, name: p.name }));
  const remove = working.filter((p) => uninstallChoice(db, p.id) === 'delete').map((p) => p.id);
  return { everything: working.length > 0 && remove.length === working.length, ask, remove };
}

/**
 * Deletes the data of these working profiles (and the songs no other profile has) right away. Returns whether no
 * working profile is left, so the whole data folder can go.
 */
export function removeProfilesNow(db: DB, profileIds: number[]): boolean {
  for (const id of profileIds) deleteProfile(db, id);
  finishFolderRemovals(db);
  return !listProfiles(db).some((p) => p.kind === 'working');
}
