// Builds new file names from tags with a pattern such as "{albumartist}/{album}/{track:2} - {title}" (FR-44).
// Pure functions: the edit service checks the file system and does the renaming.
import { extname, join, relative, sep } from 'node:path';

/** The values a pattern can use for one track. Keys are lowercase token names. */
export type TokenValues = Record<string, string | null | undefined>;

export interface ResolvedName {
  /** New path relative to the library folder, with "/" separators. Null when a token had no value. */
  relPath: string | null;
  /** Tokens that had no value. */
  missing: string[];
}

export type PatternProblem = 'EMPTY' | 'TOO_LONG' | 'NOT_RELATIVE' | 'NO_FIELDS' | 'UNMATCHED_BRACE' | 'DOT_FOLDER' | 'OUTSIDE';

export class PatternError extends Error {
  constructor(
    readonly reason: PatternProblem,
    message: string,
  ) {
    super(message);
  }
}

const TOKEN = /\{([a-z0-9_]+)(?::(\d))?\}/gi;
const MAX_SEGMENT = 150;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** Checks a pattern; throws PatternError with a reason the UI can show. */
export function validatePattern(pattern: string): void {
  const p = pattern.trim();
  if (!p) throw new PatternError('EMPTY', 'The pattern is empty');
  if (p.length > 300) throw new PatternError('TOO_LONG', 'The pattern is too long');
  if (/^[\\/]/.test(p) || /^[a-z]:/i.test(p)) throw new PatternError('NOT_RELATIVE', 'The pattern must be relative to the library folder');
  if (!TOKEN.test(p)) throw new PatternError('NO_FIELDS', 'The pattern has no {fields}');
  TOKEN.lastIndex = 0;
  const outside = p.replace(TOKEN, 'x');
  if (/[{}]/.test(outside)) throw new PatternError('UNMATCHED_BRACE', 'Unmatched { or } in the pattern');
  if (p.split(/[\\/]/).some((seg) => seg.trim() === '..' || seg.trim() === '.')) {
    throw new PatternError('DOT_FOLDER', 'The pattern cannot contain "." or ".." folders');
  }
}

/** Makes one folder or file name safe on Windows, macOS and Linux. */
export function sanitizeSegment(segment: string): string {
  let s = segment
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, ''); // Windows drops trailing dots and spaces
  if (s.length > MAX_SEGMENT) s = s.slice(0, MAX_SEGMENT).trim();
  if (WINDOWS_RESERVED.test(s)) s += '_';
  return s;
}

function formatValue(value: string, pad: string | undefined): string {
  if (!pad) return value;
  const n = /^\s*(\d+)/.exec(value); // "3/12" -> "3"
  return n ? n[1].padStart(Number(pad), '0') : value;
}

/** Resolves a pattern for one track. The original extension is kept. */
export function resolvePattern(pattern: string, values: TokenValues, originalPath: string): ResolvedName {
  const missing = new Set<string>();
  const segments = pattern
    .trim()
    .split(/[\\/]/)
    .map((seg) =>
      sanitizeSegment(
        seg.replace(TOKEN, (_m, name: string, pad: string | undefined) => {
          const value = values[name.toLowerCase()]?.toString().trim();
          if (!value) {
            missing.add(name.toLowerCase());
            return '';
          }
          // A "/" inside a value (e.g. "AC/DC") must not create a folder.
          return formatValue(value, pad).replace(/[\\/]/g, '_');
        }),
      ),
    );
  if (missing.size || segments.some((s) => !s)) {
    return { relPath: null, missing: [...missing] };
  }
  return { relPath: segments.join('/') + extname(originalPath), missing: [] };
}

/** Absolute path for a resolved relative path, guaranteed to stay inside the library folder. */
export function targetPath(root: string, relPath: string): string {
  const abs = join(root, ...relPath.split('/'));
  const rel = relative(root, abs);
  if (!rel || rel.startsWith('..') || rel.includes(`..${sep}`)) throw new PatternError('OUTSIDE', 'The new name leaves the library folder');
  return abs;
}
