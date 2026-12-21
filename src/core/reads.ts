// The database reads that can run in a worker thread (see read-pool.ts): the slow ones, which would otherwise hold up
// every other request while they run (node:sqlite is synchronous). Each takes the database first, then plain
// arguments that can be sent to a worker, and returns plain data.
import { findFolders, listFolderChildren } from './folders.js';
import { tagKeyTotals } from './library.js';
import { FOLDER_FILTER_KEY, type DB } from './db.js';
import {
  blankCount, numericRange, search, searchCounts, searchTrackIds, songsInScope, tagValues, trackTagValues, type SearchScope,
} from './search.js';

/**
 * The songs the Folder filter counts within a search (FR-19): its own selection is left out, like the other filters'.
 * Null without search text or other filters: the folder tree already leaves out library folders being removed, so the
 * counts of the whole library (the fast path) are right.
 */
function folderScope(db: DB, scope: SearchScope) {
  const others = (scope.filters ?? []).filter((f) => f.key !== FOLDER_FILTER_KEY);
  return scope.q?.trim() || others.length ? songsInScope(db, scope, FOLDER_FILTER_KEY) : null;
}
const folderChildrenIn = (db: DB, parent: string | undefined, scope: SearchScope) =>
  listFolderChildren(db, parent, folderScope(db, scope), scope.profile);
const findFoldersIn = (db: DB, text: string, scope: SearchScope) => findFolders(db, text, 100, folderScope(db, scope), scope.profile);

export const READS = {
  search,
  searchCounts,
  searchTrackIds,
  tagValues,
  blankCount,
  numericRange,
  trackTagValues,
  listFolderChildren,
  findFolders,
  folderChildrenIn,
  findFoldersIn,
  tagKeyTotals,
};

export type ReadName = keyof typeof READS;
type Rest<F> = F extends (db: DB, ...args: infer A) => unknown ? A : never;
export type ReadArgs<N extends ReadName> = Rest<(typeof READS)[N]>;
export type ReadResult<N extends ReadName> = ReturnType<(typeof READS)[N]>;

export interface ReadRequest {
  id: number;
  name: ReadName;
  args: unknown[];
}

export type ReadReply = { id: number; result: unknown } | { id: number; error: string };
