// How tag values are shown and typed in the editors (no i18n here, so it can be used anywhere).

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
