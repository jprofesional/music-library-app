# Translating Music Library

The app uses [i18next](https://www.i18next.com/) with [react-i18next](https://react.i18next.com/).
Each language is **one JSON file**: `src/ui/public/locales/<code>.json`, where `<code>` is a lowercase
[ISO 639-1](https://en.wikipedia.org/wiki/List_of_ISO_639-1_codes) language code (`en`, `es`, `fr`, `pt`, …).
The same file serves the interface and the desktop app's native dialogs (its `desktop` section).

Only the active language is downloaded, and switching language in **Settings → Language** applies immediately.

## Adding a language

1. Copy `src/ui/public/locales/en.json` to `src/ui/public/locales/<code>.json`.
2. Translate every **value** (never the keys). Set `language.nativeName` to the language's own name
   (e.g. `"Français"`).
3. Add the language to `LANGUAGES` in [src/ui/i18n/languages.ts](../src/ui/i18n/languages.ts).
4. Run `npm test`. The translation tests fail if a key is missing or extra, if a `{{placeholder}}` differs from
   English, if a plural form the language needs is missing, or if a translation is empty.

## Rules

- **Placeholders** such as `{{name}}` or `{{count, number}}` must be kept exactly. You may move them within the
  sentence. `, number` and `, datetime` format numbers and dates for the language
  (`1,234` in English, `1.234` in Spanish), so don't format them by hand.
- **Plurals** use suffixes from the [CLDR plural rules](https://www.unicode.org/cldr/charts/latest/supplemental/language_plural_rules.html):
  `_zero`, `_one`, `_two`, `_few`, `_many`, `_other`. Provide every form your language uses
  (English: `one`, `other`; Spanish: `one`, `many`, `other`; Polish: `one`, `few`, `many`, `other`). The tests tell
  you which ones are missing.
- **Quotes and punctuation** follow the language's conventions (Spanish uses «…»).
- **Tag names** (`tags`, `id3`) are the metadata field names shown in filters and song details. Custom tag names
  that come from the music files themselves (e.g. `TXXX:SOURCE`) are not translated; only the "(custom)" suffix is.
- Keep **terminology consistent**: in Spanish "Analizar biblioteca" (scan), "lista" (playlist), "cola" (queue),
  "etiqueta" (tag).
- Don't put text in code. Every user-visible string in the UI goes through `t('section.key')`; keys are
  type-checked against `en.json`.

## For developers

- Add new strings to `en.json` first (keys are typed from it), then to every other locale (tests enforce it).
- Group keys by screen or feature (`search.*`, `settings.folders.*`), not by wording, so a word can be translated
  differently in different places.
- Never build sentences by concatenating translated pieces; use one key with placeholders.
- The server returns **codes**, not text, for anything the user sees (API errors: `code`; scan phases and
  problems: `phase`, `errors[].code`); the UI translates them (`errors.*`, `scan.phase.*`, `scan.errors.*`).
- Numbers and dates are formatted with the UI language (`useNumberFormat()`, `{{x, number}}`, `{{d, datetime}}`), not
  the operating system's locale.
