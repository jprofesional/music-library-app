import i18n from './index';

// Editor fields use TagLib names (TITLE, ALBUMARTIST, INITIALKEY, custom names). Most match a translated tag name
// once lower-cased; the rest are shown as they are.
const ALIASES: Record<string, string> = { DATE: 'year', INITIALKEY: 'key', REMIXER: 'remixer', DISCSUBTITLE: 'discsubtitle' };

const tr = (key: string) => (i18n.t as unknown as (k: string) => string)(key);

export function fieldLabel(field: string): string {
  const key = ALIASES[field] ?? field.toLowerCase();
  return /^[a-z0-9_]+$/.test(key) && i18n.exists(`tags.${key}`) ? tr(`tags.${key}`) : field;
}

/** Fields shown first in the editor, in this order. */
export const MAIN_FIELDS = [
  'TITLE', 'ARTIST', 'ALBUM', 'ALBUMARTIST', 'TRACKNUMBER', 'DISCNUMBER', 'DATE', 'GENRE', 'COMPOSER', 'COMMENT',
];

/** Suggestions for "Add field" (any other name can be typed). */
export const KNOWN_FIELDS = [
  ...MAIN_FIELDS, 'BPM', 'INITIALKEY', 'MOOD', 'LABEL', 'PUBLISHER', 'COPYRIGHT', 'LYRICS', 'LYRICIST', 'CONDUCTOR',
  'REMIXER', 'PRODUCER', 'GROUPING', 'WORK', 'SUBTITLE', 'LANGUAGE', 'MEDIA', 'ISRC', 'CATALOGNUMBER', 'BARCODE',
  'COMPILATION', 'TRACKTOTAL', 'DISCTOTAL', 'ORIGINALDATE', 'RELEASECOUNTRY', 'RELEASETYPE', 'ENCODEDBY',
  'TITLESORT', 'ARTISTSORT', 'ALBUMSORT', 'ALBUMARTISTSORT', 'COMPOSERSORT',
];

/** Fields edited in a multi-line box. */
export const LONG_FIELDS = new Set(['COMMENT', 'LYRICS']);

/** Several values are typed separated by ";" (e.g. "Artist A; Artist B"). */
export const VALUE_SEPARATOR = ';';

export function joinValues(values: string[]): string {
  return values.join(`${VALUE_SEPARATOR} `);
}

export function splitValues(text: string, field: string): string[] {
  // Long texts (comments, lyrics) may contain ";" themselves: they are always one value.
  if (LONG_FIELDS.has(field)) return text.trim() ? [text.trim()] : [];
  return text
    .split(VALUE_SEPARATOR)
    .map((v) => v.trim())
    .filter(Boolean);
}
