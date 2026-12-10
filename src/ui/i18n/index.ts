import i18n from 'i18next';
import resourcesToBackend from 'i18next-resources-to-backend';
import { initReactI18next } from 'react-i18next';
import { FALLBACK_LANGUAGE, LANGUAGE_CODES, resolveLanguage, type LanguagePreference } from './languages';

/** Each language is one JSON file in src/ui/public/locales, fetched on demand (only the active language is loaded). */
const loadLocale = (language: string) =>
  fetch(`./locales/${language}.json`).then((r) => {
    if (!r.ok) throw new Error(`Missing translations for ${language}`);
    return r.json();
  });

const systemLanguages = () => (navigator.languages?.length ? navigator.languages : [navigator.language]);

export async function initI18n(preference: LanguagePreference): Promise<void> {
  await i18n
    .use(resourcesToBackend((language: string) => loadLocale(language)))
    .use(initReactI18next)
    .init({
      lng: resolveLanguage(preference, systemLanguages()),
      fallbackLng: FALLBACK_LANGUAGE,
      supportedLngs: LANGUAGE_CODES,
      load: 'languageOnly',
      ns: ['translation'],
      defaultNS: 'translation',
      interpolation: { escapeValue: false }, // React already escapes output
      react: { useSuspense: false },
    });
  syncDocumentLanguage(i18n.language);
  i18n.on('languageChanged', syncDocumentLanguage);
}

/** Switches the UI language immediately (no restart). */
export async function applyLanguagePreference(preference: LanguagePreference): Promise<void> {
  await i18n.changeLanguage(resolveLanguage(preference, systemLanguages()));
}

export function systemLanguage() {
  return resolveLanguage('system', systemLanguages());
}

function syncDocumentLanguage(language: string) {
  document.documentElement.lang = language;
  document.title = i18n.t('app.name');
}

export default i18n;
