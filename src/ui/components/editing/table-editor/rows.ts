// The table editor's rows (read from the files, not the library index) and its layout sizes.
import { api } from '../../../api';
import type { TableRow } from '../../../table-model';

export const ROW_H = 30;
export const HEAD_H = 34;
export const NUM_W = 52;
export const FILE_W = 240;
export const COL_W = 180;
/** Rows drawn above and below the visible ones. */
export const OVERSCAN = 10;
// Rows are read in small requests, three at a time, so the progress bar moves often and the core is never idle.
const CHUNK = 16;
const IN_FLIGHT = 3;

export interface Row extends TableRow {
  path: string;
  name: string;
  errorCode?: string;
  hasCover: boolean;
}

export type Cell = { r: number; c: number };

export async function readRows(ids: number[], onProgress?: (done: number) => void): Promise<Row[]> {
  const chunks: Row[][] = [];
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next * CHUNK < ids.length) {
      const n = next++;
      const { files } = await api.readForEdit(ids.slice(n * CHUNK, (n + 1) * CHUNK));
      chunks[n] = files.map((f) => ({
        trackId: f.trackId,
        fields: f.fields,
        error: f.error?.message,
        errorCode: f.error?.code,
        path: f.path,
        name: f.path.split(/[\\/]/).pop() ?? f.path,
        hasCover: !!f.cover,
      }));
      done += files.length;
      onProgress?.(done);
    }
  };
  await Promise.all(Array.from({ length: IN_FLIGHT }, worker));
  return chunks.flat();
}

// Columns added for lookup suggestions come in this order; other fields go after them.
const LOOKUP_FIELD_ORDER = [
  'TITLE', 'ARTIST', 'ALBUM', 'ALBUMARTIST', 'DATE', 'TRACKNUMBER', 'DISCNUMBER', 'GENRE', 'LABEL', 'MUSICBRAINZ_TRACKID',
  'MUSICBRAINZ_RELEASETRACKID', 'MUSICBRAINZ_ARTISTID', 'MUSICBRAINZ_ALBUMID', 'MUSICBRAINZ_ALBUMARTISTID', 'MUSICBRAINZ_RELEASEGROUPID',
];
export const fieldRank = (f: string) => {
  const i = LOOKUP_FIELD_ORDER.indexOf(f);
  return i < 0 ? LOOKUP_FIELD_ORDER.length : i;
};
