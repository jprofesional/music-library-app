// Generates small, valid, silent MP3 files with ID3v2 tags, for tests and demos.
import NodeID3 from 'node-id3';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** ~2.6 s of silence: MPEG-1 Layer III, 128 kbps, 44.1 kHz, mono. Each frame is 417 bytes. */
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

/** A 1×1 PNG, for cover art tests. */
export const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
