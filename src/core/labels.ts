// Human-readable labels for tag keys.
// Common keys are music-metadata's cross-format names; native keys are raw frame IDs (e.g. ID3v2).

const COMMON: Record<string, string> = {
  title: 'Title',
  artist: 'Artist',
  artists: 'Artists (individual)',
  albumartist: 'Album Artist',
  album: 'Album',
  year: 'Year',
  date: 'Date',
  originaldate: 'Original Date',
  originalyear: 'Original Year',
  genre: 'Genre',
  composer: 'Composer',
  comment: 'Comment',
  lyrics: 'Lyrics',
  label: 'Label',
  bpm: 'BPM',
  key: 'Musical Key',
  mood: 'Mood',
  grouping: 'Grouping',
  tracknumber: 'Track #',
  tracktotal: 'Total Tracks',
  discnumber: 'Disc #',
  disctotal: 'Total Discs',
  isrc: 'ISRC',
  copyright: 'Copyright',
  encodedby: 'Encoded By',
  encodersettings: 'Encoder Settings',
  compilation: 'Compilation',
  conductor: 'Conductor',
  lyricist: 'Lyricist',
  remixer: 'Remixer',
  arranger: 'Arranger',
  producer: 'Producer',
  engineer: 'Engineer',
  writer: 'Writer',
  mixer: 'Mixer',
  djmixer: 'DJ Mixer',
  subtitle: 'Subtitle',
  description: 'Description',
  language: 'Language',
  media: 'Media',
  catalognumber: 'Catalog #',
  barcode: 'Barcode',
  website: 'Website',
  rating: 'Rating',
  releasecountry: 'Release Country',
  releasestatus: 'Release Status',
  releasetype: 'Release Type',
  work: 'Work',
  movement: 'Movement',
  albumsort: 'Album (sort)',
  artistsort: 'Artist (sort)',
  albumartistsort: 'Album Artist (sort)',
  titlesort: 'Title (sort)',
  composersort: 'Composer (sort)',
  gapless: 'Gapless',
  podcast: 'Podcast',
  replaygain_track_gain: 'ReplayGain Track Gain',
  replaygain_album_gain: 'ReplayGain Album Gain',
};

const ID3_FRAMES: Record<string, string> = {
  AENC: 'Audio encryption', COMM: 'Comment', COMR: 'Commercial', ENCR: 'Encryption method',
  EQU2: 'Equalisation', ETCO: 'Event timing codes', GEOB: 'Encapsulated object', GRID: 'Group ID',
  LINK: 'Linked info', MCDI: 'Music CD ID', MLLT: 'MPEG lookup table', OWNE: 'Ownership', PCNT: 'Play counter',
  POPM: 'Popularimeter', POSS: 'Position sync', PRIV: 'Private', RBUF: 'Buffer size', RVA2: 'Relative volume',
  RVRB: 'Reverb', SEEK: 'Seek', SIGN: 'Signature', SYLT: 'Synced lyrics', SYTC: 'Synced tempo',
  TALB: 'Album', TBPM: 'BPM', TCOM: 'Composer', TCON: 'Genre', TCOP: 'Copyright', TDEN: 'Encoding time',
  TDLY: 'Playlist delay', TDOR: 'Original release time', TDRC: 'Recording time', TDRL: 'Release time',
  TDTG: 'Tagging time', TENC: 'Encoded by', TEXT: 'Lyricist', TFLT: 'File type', TIPL: 'Involved people',
  TIT1: 'Content group', TIT2: 'Title', TIT3: 'Subtitle', TKEY: 'Initial key', TLAN: 'Language', TLEN: 'Length',
  TMCL: 'Musician credits', TMED: 'Media type', TMOO: 'Mood', TOAL: 'Original album', TOFN: 'Original filename',
  TOLY: 'Original lyricist', TOPE: 'Original artist', TOWN: 'File owner', TPE1: 'Artist', TPE2: 'Album artist',
  TPE3: 'Conductor', TPE4: 'Remixed by', TPOS: 'Part of set', TPRO: 'Produced notice', TPUB: 'Publisher',
  TRCK: 'Track number', TRSN: 'Radio station', TRSO: 'Radio station owner', TSOA: 'Album sort order',
  TSOP: 'Performer sort order', TSOT: 'Title sort order', TSO2: 'Album artist sort order',
  TSOC: 'Composer sort order', TSRC: 'ISRC', TSSE: 'Encoder settings', TSST: 'Set subtitle', TCMP: 'Compilation',
  TXXX: 'User text', UFID: 'Unique file ID', USER: 'Terms of use', USLT: 'Lyrics', WCOM: 'Commercial URL',
  WCOP: 'Copyright URL', WOAF: 'Audio file URL', WOAR: 'Artist URL', WOAS: 'Source URL', WORS: 'Radio URL',
  WPAY: 'Payment URL', WPUB: 'Publisher URL', WXXX: 'User URL',
  // ID3v2.2 three-letter IDs that commonly survive in old files
  TT2: 'Title', TP1: 'Artist', TP2: 'Album artist', TAL: 'Album', TYE: 'Year', TCO: 'Genre', TRK: 'Track number',
  COM: 'Comment', TCM: 'Composer', TPB: 'Publisher', TBP: 'BPM',
};

export function tagLabel(key: string): string {
  if (key === '@folder') return 'Folder';
  if (key === '@inalbum') return 'In an album';
  if (COMMON[key]) return COMMON[key];
  const [frame, desc] = splitNative(key);
  if (frame === 'TXXX' && desc) return `${desc} (custom)`;
  if (frame === 'WXXX' && desc) return `${desc} (custom URL)`;
  const base = ID3_FRAMES[frame];
  if (base) return desc ? `${base}: ${desc} (${frame})` : `${base} (${frame})`;
  return key;
}

function splitNative(key: string): [string, string | undefined] {
  const i = key.indexOf(':');
  return i === -1 ? [key, undefined] : [key.slice(0, i), key.slice(i + 1)];
}

/** Tags shown as filters until the user picks their own. */
export const DEFAULT_FILTER_KEYS = ['@folder', '@inalbum', 'artist', 'albumartist', 'album', 'genre', 'year', 'composer', 'label', 'mood', 'bpm', 'key'];
