// Registry of available UI languages. To add a language:
//   1. copy src/ui/public/locales/en.json to <code>.json and translate the values;
//   2. add an entry below. Tests check that every language here has a complete file.
export const LANGUAGES = [
  { code: 'en', nativeName: 'English' },
  { code: 'es', nativeName: 'Español' },
] as const;

export type LanguageCode = (typeof LANGUAGES)[number]['code'];
/** "system" follows the operating system / browser language. */
export type LanguagePreference = LanguageCode | 'system';

export const FALLBACK_LANGUAGE: LanguageCode = 'en';
export const LANGUAGE_CODES = LANGUAGES.map((l) => l.code) as LanguageCode[];

export function isLanguageCode(value: string): value is LanguageCode {
  return (LANGUAGE_CODES as string[]).includes(value);
}

/** Picks the best supported language for a preference, e.g. system "es-MX" -> "es". */
export function resolveLanguage(preference: string, systemLanguages: readonly string[]): LanguageCode {
  if (preference !== 'system' && isLanguageCode(preference)) return preference;
  for (const tag of systemLanguages) {
    const base = tag.toLowerCase().split('-')[0];
    if (isLanguageCode(base)) return base;
  }
  return FALLBACK_LANGUAGE;
}
