import { parseFile, type IAudioMetadata } from 'music-metadata';
import { basename, extname } from 'node:path';
import { isLockField } from './lock.js';

export interface TagValue {
  key: string;
  value: string;
  num: number | null;
}

export interface ExtractedMetadata {
  format: string | null;
  duration: number | null;
  bitrate: number | null;
  title: string | null;
  artist: string | null;
  album: string | null;
  albumArtist: string | null;
  trackNo: number | null;
  discNo: number | null;
  year: number | null;
  genre: string | null;
  /** Locked with the app's own tag (BL-10), which is not among the tags. */
  locked: boolean;
  tags: TagValue[];
}

export const AUDIO_EXTENSIONS = new Set(['.mp3', '.flac', '.m4a', '.mp4', '.aac', '.ogg', '.oga', '.opus', '.wav', '.aiff', '.aif', '.wma']);

export function isAudioFile(path: string): boolean {
  return AUDIO_EXTENSIONS.has(extname(path).toLowerCase());
}

// music-metadata "common" field names -> our tag keys (singular, lowercase).
const COMMON_KEY_ALIASES: Record<string, string> = {
  genres: 'genre', composers: 'composer', comments: 'comment', labels: 'label', lyricists: 'lyricist',
  writers: 'writer', conductors: 'conductor', remixers: 'remixer', arrangers: 'arranger', engineers: 'engineer',
  publishers: 'publisher', producers: 'producer', djmixers: 'djmixer', mixers: 'mixer', technicians: 'technician',
  subtitles: 'subtitle', isrcs: 'isrc', directors: 'director', notes: 'note', keywords: 'keyword',
  categories: 'category', releasetype: 'releasetype',
};

// Fields that are not tag values (or are handled through native frames instead).
const SKIP_COMMON = new Set(['chapters', 'picture', 'customTags', 'urls']);

// Names of standard tags in the formats where any name can be used (lower case, letters and digits only): music-metadata
// already gives these as common fields. tests/core/metadata.test.ts checks the list against the library.
const STANDARD_NAMES = new Set(
  `album albumartist albumartists albumartistsort albumsort arranger artist artists artistsort asin author averagelevel
  band barcode bpm catalogid catalognumber category comment compilation composer composersort conductor copyright
  coverartback coverartfront date description director disc discnumber discsubtitle disctotal djmixer encodedby
  encodersettings engineer fingerprint gapless genre grouping hdvideo initialkey isrc itunescddb1 key keywords label
  language license longdescription lyricist lyrics media metadatablockpicture mixartist mixer mood movement movementname
  movementnumber movementtotal notes organization originalalbum originalartist originaldate originalfilename
  originalyear peaklevel performer performerinstrument playcounter podcast podcastid podcasturl popularimeter producer
  publisher recordingdate releasecountry releasedate releasestatus releasetype remixer script showmovement stik style
  subtitle technician title titlesort totaldiscs totaltracks track tracknumber tracktotal tvepisode tvepisodeid
  tvnetwork tvseason tvshow tvshowsort unsyncedlyrics weblink website work writer year`.split(/\s+/),
);
const STANDARD_PREFIX = /^(acoustid|discogs|mp3gain|musicbrainz|musicip|musicmagic|replaygain)/;

/** The name of a native tag in the formats where any name can be used, without what the format puts before it. */
function freeName(format: string, id: string): string | null {
  if (format.startsWith('ID3v2') || format === 'AIFF') return /^TXXX?:(.+)$/s.exec(id)?.[1] ?? null;
  if (format === 'iTunes') return id.startsWith('----:') ? id.split(':').slice(2).join(':') : null; // ----:com.apple.iTunes:NAME
  if (format === 'vorbis' || format === 'APEv2' || format === 'asf') return id.startsWith('WM/') ? null : id;
  return null; // formats with a fixed set of names
}

/**
 * Whether a native tag was named by the user or another program (MYRATING, TXXX:SOURCE...), so it means something of
 * its own even when its value happens to equal a common field's. RATING counts too: its common field holds another
 * number (a fraction).
 */
export function isCustomTag(format: string, id: string): boolean {
  const name = freeName(format, id);
  if (name === null) return false;
  const plain = name.toLowerCase().replace(/[\s_./:()-]/g, '');
  return !STANDARD_NAMES.has(plain) && !STANDARD_PREFIX.test(plain);
}

/** Whether a native tag is the app's lock. */
const isLockTag = (format: string, id: string) => isLockField(freeName(format, id) ?? '');

/** Flattens a tag value of any shape into strings. Binary data is ignored. */
export function toStrings(v: unknown): string[] {
  if (v == null) return [];
  if (typeof v === 'string') return v.trim() ? [v.trim()] : [];
  if (typeof v === 'number') return Number.isFinite(v) ? [String(v)] : [];
  if (typeof v === 'boolean') return [v ? 'true' : 'false'];
  if (v instanceof Uint8Array || ArrayBuffer.isView(v)) return [];
  if (Array.isArray(v)) return v.flatMap(toStrings);
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if ('text' in o) return toStrings(o.text);
    if ('syncText' in o && Array.isArray(o.syncText)) return toStrings(o.syncText.map((s: { text?: string }) => s.text).join('\n'));
    if ('rating' in o) return toStrings(o.rating);
    if ('url' in o) return toStrings(o.url);
    if ('value' in o) return toStrings(o.value);
  }
  return [];
}

function toNum(value: string): number | null {
  if (!/^-?\d+(\.\d+)?$/.test(value)) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function commonKey(field: string): string {
  const lower = field.toLowerCase();
  return COMMON_KEY_ALIASES[lower] ?? lower;
}

/** Converts parsed metadata into a flat list of tags (common fields + native frames not already covered). */
export function flattenTags(meta: IAudioMetadata): TagValue[] {
  const tags: TagValue[] = [];
  const seen = new Set<string>();
  const add = (key: string, value: string) => {
    const id = `${key}\u0000${value}`;
    if (seen.has(id)) return;
    seen.add(id);
    tags.push({ key, value, num: toNum(value) });
  };

  for (const [field, raw] of Object.entries(meta.common)) {
    if (SKIP_COMMON.has(field)) continue;
    for (const value of toStrings(raw)) add(commonKey(field), value);
  }

  const commonValues = new Set(tags.map((t) => t.value.toLowerCase()));
  for (const [format, frames] of Object.entries(meta.native)) {
    if (format === 'ID3v1') continue; // fully covered by common fields
    for (const frame of frames) {
      if (frame.id === 'APIC' || frame.id === 'PIC' || frame.id.startsWith('APIC')) continue;
      if (isLockTag(format, frame.id)) continue;
      const custom = isCustomTag(format, frame.id);
      for (const value of toStrings(frame.value)) {
        // Other names of a common field are left out: they repeat its value. Custom tags are always kept.
        if (!custom && commonValues.has(value.toLowerCase())) continue;
        add(frame.id, value);
      }
    }
  }
  return tags;
}

export async function readMetadata(path: string): Promise<ExtractedMetadata> {
  const meta = await parseFile(path, { skipCovers: true, duration: false });
  const c = meta.common;
  return {
    format: meta.format.container ?? extname(path).slice(1).toLowerCase(),
    duration: meta.format.duration ?? null,
    bitrate: meta.format.bitrate ? Math.round(meta.format.bitrate) : null,
    title: c.title ?? null,
    artist: c.artist ?? null,
    album: c.album ?? null,
    albumArtist: c.albumArtist ?? null,
    trackNo: c.trackNumber ?? null,
    discNo: c.discNumber ?? null,
    year: c.year ?? null,
    genre: c.genres?.[0] ?? null,
    locked: Object.entries(meta.native).some(([format, frames]) =>
      frames.some((f) => isLockTag(format, f.id) && toStrings(f.value).length > 0)),
    tags: flattenTags(meta),
  };
}

export async function readCover(path: string): Promise<{ data: Uint8Array; format: string } | null> {
  const meta = await parseFile(path, { skipCovers: false, duration: false });
  const pic = meta.common.picture?.[0];
  return pic ? { data: pic.data, format: pic.format } : null;
}

/** Text indexed for free-text search: file name, relative path and every tag value. */
export function searchText(relPath: string, tags: TagValue[]): string {
  return [basename(relPath, extname(relPath)), relPath, ...tags.map((t) => t.value)].join('\n');
}
