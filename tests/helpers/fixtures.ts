// Generates small, valid, silent MP3 files with ID3v2 tags, for tests and demos.
import NodeID3 from 'node-id3';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** ~2.6 s of silence: MPEG-1 Layer III, 128 kbps, 44.1 kHz, mono. Each frame is 417 bytes. */
function u32be(n: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}

export function silentMp3(frames = 100): Buffer {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0xc4]);
  return Buffer.concat(Array.from({ length: frames }, () => frame));
}

export interface FixtureSong {
  file: string; // relative path inside the library folder
  tags?: NodeID3.Tags;
}

export const SAMPLE_SONGS: FixtureSong[] = [
  {
    file: 'Aurora Lane/Live at the Pier/03 Aurora Lane - Midnight Harbor (live).mp3',
    tags: {
      title: 'Midnight Harbor', artist: 'Aurora Lane', performerInfo: 'Aurora Lane', album: 'Live at the Pier',
      genre: 'Indie Folk', year: '2019', trackNumber: '3/12', bpm: '92', initialKey: 'Am', composer: 'J. Okafor',
      publisher: 'Harbor Records', comment: { language: 'eng', text: 'recorded in one take' },
      userDefinedText: [{ description: 'MOOD', value: 'melancholic' }],
    },
  },
  {
    file: 'Aurora Lane/Live at the Pier/04 Aurora Lane - Lantern Song.mp3',
    tags: {
      title: 'Lantern Song', artist: 'Aurora Lane', performerInfo: 'Aurora Lane', album: 'Live at the Pier',
      genre: 'Indie Folk', year: '2019', trackNumber: '4/12', bpm: '76', publisher: 'Harbor Records',
      userDefinedText: [{ description: 'MOOD', value: 'calm' }],
    },
  },
  {
    file: 'Compilations/Synthwave Nights Vol. 2/01_velvet_circuit.mp3',
    tags: {
      title: 'Velvet Circuit', artist: 'Neon Fields', performerInfo: 'Various Artists', album: 'Synthwave Nights Vol. 2',
      genre: 'Synthwave', year: '2021', trackNumber: '1', bpm: '118',
      comment: { language: 'eng', text: 'great for driving' },
      userDefinedText: [{ description: 'MOOD', value: 'energetic' }, { description: 'SOURCE', value: 'vinyl rip' }],
    },
  },
  {
    file: 'Compilations/Synthwave Nights Vol. 2/02_chrome_sunset.mp3',
    tags: {
      title: 'Chrome Sunset', artist: 'Pulse Driver', performerInfo: 'Various Artists', album: 'Synthwave Nights Vol. 2',
      genre: 'Synthwave', year: '2021', trackNumber: '2', bpm: '110',
      userDefinedText: [{ description: 'MOOD', value: 'energetic' }],
    },
  },
  {
    file: 'Marisol Vega/Raíces/07 Canción del Río.mp3',
    tags: {
      title: 'Canción del Río', artist: 'Marisol Vega', album: 'Raíces', genre: 'Flamenco', year: '1998',
      trackNumber: '7', composer: 'Marisol Vega',
      unsynchronisedLyrics: { language: 'spa', text: 'El río canta bajo la luna' },
      userDefinedText: [{ description: 'MOOD', value: 'nostalgic' }],
    },
  },
  { file: 'Unsorted/untagged_track_42.mp3' },
];

export function writeSong(root: string, song: FixtureSong): string {
  const path = join(root, song.file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, silentMp3());
  if (song.tags) {
    const res = NodeID3.write(song.tags, path);
    if (res !== true) throw res;
  }
  return path;
}

export function writeSampleLibrary(root: string, songs = SAMPLE_SONGS): string[] {
  return songs.map((s) => writeSong(root, s));
}

/** A minimal valid FLAC file: STREAMINFO (mono, 16-bit, 44.1 kHz, 0 samples) and no audio frames. */
export function emptyFlac(): Buffer {
  const info = Buffer.alloc(34);
  info.writeUInt16BE(4096, 0); // min block size
  info.writeUInt16BE(4096, 2); // max block size
  // bytes 4-9: min/max frame size (unknown = 0)
  // sample rate (20 bits) = 44100, channels-1 (3 bits) = 0, bits-1 (5 bits) = 15, total samples (36 bits) = 0
  const packed = (BigInt(44100) << 44n) | (0n << 41n) | (15n << 36n);
  info.writeBigUInt64BE(packed, 10);
  // bytes 18-33: MD5 of the audio (zeros)
  const header = Buffer.from([0x80, 0x00, 0x00, 34]); // last block, type 0 (STREAMINFO), length 34
  return Buffer.concat([Buffer.from('fLaC'), header, info]);
}

/** A tiny PCM WAV file: 0.1 s of silence, mono, 16-bit, 8 kHz. */
export function silentWav(): Buffer {
  const data = Buffer.alloc(1600);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(8000, 24);
  h.writeUInt32LE(16000, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

/** A tiny AIFF file: 0.1 s of silence, mono, 16-bit, 8 kHz. */
export function silentAiff(): Buffer {
  const chunk = (id: string, data: Buffer) => Buffer.concat([Buffer.from(id), u32be(data.length), data]);
  const rate = Buffer.from('400bfa00000000000000', 'hex'); // 8000 as an 80-bit float
  const comm = Buffer.concat([Buffer.from([0, 1]), u32be(800), Buffer.from([0, 16]), rate]);
  const body = Buffer.concat([Buffer.from('AIFF'), chunk('COMM', comm), chunk('SSND', Buffer.alloc(8 + 1600))]);
  return chunk('FORM', body);
}

/** A minimal M4A file: a header without tracks, and no audio. */
export function emptyM4a(): Buffer {
  const atom = (id: string, ...data: Buffer[]) => {
    const body = Buffer.concat(data);
    return Buffer.concat([u32be(8 + body.length), Buffer.from(id), body]);
  };
  const mvhd = Buffer.alloc(100);
  mvhd.writeUInt32BE(1000, 12); // units per second
  return Buffer.concat([atom('ftyp', Buffer.from('M4A \0\0\0\0M4A mp42isom')), atom('moov', atom('mvhd', mvhd)), atom('mdat', Buffer.alloc(8))]);
}

/** One Ogg page holding whole packets shorter than 255 bytes. */
function oggPage(flags: number, sequence: number, packets: Buffer[]): Buffer {
  const head = Buffer.alloc(27);
  head.write('OggS', 0);
  head[5] = flags; // 2 = first page, 4 = last page
  head.writeUInt32LE(1, 14); // stream serial number
  head.writeUInt32LE(sequence, 18);
  head[26] = packets.length;
  const page = Buffer.concat([head, Buffer.from(packets.map((p) => p.length)), ...packets]);
  let crc = 0;
  for (const byte of page) {
    crc ^= byte << 24;
    for (let i = 0; i < 8; i++) crc = crc & 0x80000000 ? (crc << 1) ^ 0x04c11db7 : crc << 1;
  }
  page.writeUInt32LE(crc >>> 0, 22);
  return page;
}

const NO_COMMENTS = Buffer.from([4, 0, 0, 0, 0x74, 0x65, 0x73, 0x74, 0, 0, 0, 0]); // vendor "test", no comments

/** A minimal Ogg Opus file with one silent frame. */
export function silentOpus(): Buffer {
  const head = Buffer.from([...Buffer.from('OpusHead'), 1, 1, 0, 0, 0x80, 0xbb, 0, 0, 0, 0, 0]);
  return Buffer.concat([
    oggPage(2, 0, [head]),
    oggPage(0, 1, [Buffer.concat([Buffer.from('OpusTags'), NO_COMMENTS])]),
    oggPage(4, 2, [Buffer.from([0xf8, 0xff, 0xfe])]),
  ]);
}

/** An Ogg Vorbis file with the three header packets (the setup one is not real) and no sound. */
export function emptyVorbis(): Buffer {
  const packet = (type: number, data: Buffer) => Buffer.concat([Buffer.from([type]), Buffer.from('vorbis'), data]);
  const ident = Buffer.alloc(23);
  ident[4] = 1; // mono
  ident.writeUInt32LE(44100, 5);
  ident[21] = 0xb8;
  ident[22] = 1;
  return Buffer.concat([
    oggPage(2, 0, [packet(1, ident)]),
    oggPage(0, 1, [packet(3, Buffer.concat([NO_COMMENTS, Buffer.from([1])])), packet(5, Buffer.alloc(20))]),
    oggPage(4, 2, [Buffer.alloc(4)]),
  ]);
}

/** A minimal WMA (ASF) file: its header objects and an empty data object. */
export function emptyWma(): Buffer {
  const object = (guid: string, ...data: Buffer[]) => {
    const body = Buffer.concat(data);
    const size = Buffer.alloc(8);
    size.writeUInt32LE(24 + body.length, 0);
    return Buffer.concat([Buffer.from(guid, 'hex'), size, body]);
  };
  const format = Buffer.alloc(18);
  format.writeUInt16LE(0x161, 0); // Windows Media Audio
  format.writeUInt16LE(1, 2);
  format.writeUInt32LE(44100, 4);
  format.writeUInt32LE(8000, 8);
  format.writeUInt16LE(1, 12);
  format.writeUInt16LE(16, 14);
  const lengths = Buffer.alloc(22); // time offset, sizes of the two parts below, stream number, reserved
  lengths.writeUInt32LE(format.length, 8);
  lengths.writeUInt16LE(1, 16);
  const audio = Buffer.from('409e69f84d5bcf11a8fd00805f5c442b', 'hex');
  const noCorrection = Buffer.from('0057fb20555bcf11a8fd00805f5c442b', 'hex');
  const objects = [
    object('a1dcab8c47a9cf118ee400c00c205365', Buffer.alloc(80)), // file properties
    object('9107dcb7b7a9cf118ee600c00c205365', audio, noCorrection, lengths, format), // stream
    object('b503bf5f2ea9cf118ee300c00c205365', Buffer.from('11d2d3abbaa9cf118ee600c00c205365060000000000', 'hex')), // extension
  ];
  return Buffer.concat([
    object('3026b2758e66cf11a6d900aa0062ce6c', Buffer.from([objects.length, 0, 0, 0, 1, 2]), ...objects),
    object('3626b2758e66cf11a6d900aa0062ce6c', Buffer.alloc(26)),
  ]);
}

/** A 1×1 PNG, for cover art tests. */
export const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
