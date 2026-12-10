// Guards translation quality: every language must be complete and consistent with English.
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { LANGUAGES, resolveLanguage } from '../../src/ui/i18n/languages';

const LOCALES_DIR = join(__dirname, '../../src/ui/public/locales');
type Tree = { [key: string]: string | Tree };

const load = (code: string): Tree => JSON.parse(readFileSync(join(LOCALES_DIR, `${code}.json`), 'utf8'));

function flatten(tree: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(tree)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') out.set(key, v);
    else for (const [k2, v2] of flatten(v, key)) out.set(k2, v2);
  }
  return out;
}

const PLURAL_SUFFIX = /_(zero|one|two|few|many|other)$/;
const placeholders = (text: string) => [...text.matchAll(/\{\{\s*(\w+)/g)].map((m) => m[1]).sort();

/** Keys with plural suffixes removed, mapped to the placeholders they use. */
function baseKeys(flat: Map<string, string>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [key, text] of flat) out.set(key.replace(PLURAL_SUFFIX, ''), placeholders(text));
  return out;
}

const english = flatten(load('en'));
const englishBase = baseKeys(english);
const files = readdirSync(LOCALES_DIR).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));

describe('language registry', () => {
  it('has exactly one locale file per registered language', () => {
    expect(files.sort()).toEqual(LANGUAGES.map((l) => l.code).sort());
  });

  it('uses each language’s own name', () => {
    for (const { code, nativeName } of LANGUAGES) expect(load(code).language).toEqual({ nativeName });
  });
});

describe.each(LANGUAGES.map((l) => l.code))('locale "%s"', (code) => {
  const flat = flatten(load(code));
  const base = baseKeys(flat);

  it('has the same keys as English (no missing or extra keys)', () => {
    expect([...base.keys()].sort()).toEqual([...englishBase.keys()].sort());
  });

  it('uses the same {{placeholders}} as English', () => {
    for (const [key, vars] of englishBase) expect(base.get(key), key).toEqual(vars);
  });

  it('has every plural form the language needs', () => {
    const categories = new Intl.PluralRules(code).resolvedOptions().pluralCategories;
    const pluralBases = new Set([...english.keys()].filter((k) => PLURAL_SUFFIX.test(k)).map((k) => k.replace(PLURAL_SUFFIX, '')));
    for (const key of pluralBases) {
      for (const cat of categories) expect(flat.has(`${key}_${cat}`), `${key}_${cat}`).toBe(true);
    }
  });

  it('has no empty translations', () => {
    for (const [key, text] of flat) expect(text.trim(), key).not.toBe('');
  });
});

describe('resolveLanguage', () => {
  it('uses an explicit choice', () => {
    expect(resolveLanguage('es', ['en-US'])).toBe('es');
  });
  it('follows the system language, ignoring the region', () => {
    expect(resolveLanguage('system', ['es-MX', 'en'])).toBe('es');
    expect(resolveLanguage('system', ['fr-FR', 'es-ES'])).toBe('es');
  });
  it('falls back to English for unsupported languages', () => {
    expect(resolveLanguage('system', ['ja-JP'])).toBe('en');
    expect(resolveLanguage('xx', [])).toBe('en');
  });
});
