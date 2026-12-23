import i18n from './index';

// Tag keys are data (they come from the files), so they are looked up dynamically.
const tr = (key: string, options?: Record<string, unknown>) => (i18n.t as unknown as (k: string, o?: Record<string, unknown>) => string)(key, options);

/**
 * Human-readable, translated name of a tag key.
 *  - common keys ("genre", "mood") -> tags.<key>
 *  - custom ID3 frames ("TXXX:SOURCE") -> "SOURCE (custom)"
 *  - other ID3 frames ("TPUB", "COMM:desc") -> "Publisher (TPUB)"
 * Falls back to the server-provided label, then to the raw key.
 */
export function tagLabel(key: string, fallback?: string): string {
  if (key === '@folder') return tr('filters.folder.title');
  if (key === '@inalbum') return tr('filters.inAlbum.in');
  if (/^[a-z0-9_]+$/.test(key) && i18n.exists(`tags.${key}`)) return tr(`tags.${key}`);
  const i = key.indexOf(':');
  const frame = i === -1 ? key : key.slice(0, i);
  const desc = i === -1 ? undefined : key.slice(i + 1);
  if (frame === 'TXXX' && desc) return tr('tagLabels.custom', { name: desc });
  if (frame === 'WXXX' && desc) return tr('tagLabels.customUrl', { name: desc });
  if (/^[A-Z0-9]{3,4}$/.test(frame) && i18n.exists(`id3.${frame}`)) {
    const name = tr(`id3.${frame}`);
    return desc ? tr('tagLabels.frameWithDesc', { name, desc, id: frame }) : tr('tagLabels.frame', { name, id: frame });
  }
  return fallback ?? key;
}
