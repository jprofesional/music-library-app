// The database reads that can run in a worker thread (see read-pool.ts): the slow ones, which would otherwise hold up
// every other request while they run (node:sqlite is synchronous). Each takes the database first, then plain
// arguments that can be sent to a worker, and returns plain data.
import type { DB } from './db.js';
import { findFolders, listFolderChildren } from './folders.js';
import { tagKeyTotals } from './library.js';
import { blankCount, numericRange, search, searchCounts, searchTrackIds, tagValues, trackTagValues } from './search.js';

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
