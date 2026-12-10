// Creates ./sample-music with a few tagged, silent MP3s for manual testing.
// Usage: npm run fixtures [-- <target-folder>]
import { resolve } from 'node:path';
import { writeSampleLibrary } from '../tests/helpers/fixtures.js';

const target = resolve(process.argv[2] ?? 'sample-music');
const files = writeSampleLibrary(target);
console.log(`Wrote ${files.length} files to ${target}`);
