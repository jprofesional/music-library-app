// Tag suggestions from online databases (FR-49): prepared, not implemented.
//
// A source (e.g. MusicBrainz) implements TagSource and is added to TAG_SOURCES. The editor then shows a
// "Find tags online" action that lists suggestions; choosing one fills the editor's fields for the user to review
// and save as usual. Nothing is written automatically.
//
// Before adding a source: it is a network connection, so it must be optional (off until the user turns it on) and
// described in PRIVACY.md, including what is sent (the search terms below) and to whom.
import type { FieldMap } from './tag-editor.js';

/** What a source searches with, taken from the songs being edited. */
export interface LookupQuery {
  artist?: string;
  album?: string;
  title?: string;
  /** Number of songs being edited together (helps match an album's track count). */
  trackCount: number;
  /** Duration in seconds, when a single song is edited. */
  duration?: number;
}

export interface TagSuggestion {
  sourceId: string;
  /** Short text shown in the list, e.g. "Live at the Pier — Aurora Lane (2019, 12 tracks)". */
  label: string;
  /** Fields for all songs (album-level), with TagLib names as in the editor. */
  fields: FieldMap;
  /** Per-song fields in the order of the songs being edited (e.g. TITLE, TRACKNUMBER), when the source has them. */
  tracks?: FieldMap[];
  /** Cover image the user can choose to download and embed. */
  coverUrl?: string;
}

export interface TagSource {
  id: string;
  name: string;
  /** Web page about the source (shown next to its results, and in the privacy policy). */
  homepage: string;
  search(query: LookupQuery, signal?: AbortSignal): Promise<TagSuggestion[]>;
}

/** Registered sources. Empty: the app makes no network connections for editing yet. */
export const TAG_SOURCES: readonly TagSource[] = [];

export function listSources(): { id: string; name: string; homepage: string }[] {
  return TAG_SOURCES.map(({ id, name, homepage }) => ({ id, name, homepage }));
}
