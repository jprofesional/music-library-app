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
