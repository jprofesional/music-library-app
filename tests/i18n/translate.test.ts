// Checks real translations through i18next: plurals, number/date formatting, tag labels.
import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import i18n from 'i18next';
import { tagLabel } from '../../src/ui/i18n/tagLabel';

const load = (code: string) => JSON.parse(readFileSync(join(__dirname, '../../src/ui/public/locales', `${code}.json`), 'utf8'));
const t = (key: string, options?: Record<string, unknown>) => (i18n.t as unknown as (k: string, o?: object) => string)(key, options);

beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    fallbackLng: 'en',
    resources: { en: { translation: load('en') }, es: { translation: load('es') } },
    interpolation: { escapeValue: false },
  });
});

describe('plurals and number formatting', () => {
  it('English', async () => {
    await i18n.changeLanguage('en');
    expect(t('common.songCount', { count: 1 })).toBe('1 song');
    expect(t('common.songCount', { count: 1234 })).toBe('1,234 songs');
  });

  it('Spanish (including the "many" form and Spanish digit grouping)', async () => {
    await i18n.changeLanguage('es');
    expect(t('common.songCount', { count: 1 })).toBe('1 canción');
    expect(t('common.songCount', { count: 2 })).toBe('2 canciones');
    expect(t('common.songCount', { count: 12345 })).toBe('12.345 canciones');
    expect(t('common.songCount', { count: 1_000_000 })).toBe('1.000.000 canciones');
    expect(t('playlist.added', { count: 3, name: 'Viaje' })).toBe('Se añadieron 3 canciones a «Viaje»');
  });

  it('formats dates in the UI language', async () => {
    await i18n.changeLanguage('es');
    const text = t('settings.scanning.lastScan', {
      date: new Date(2026, 11, 10, 21, 5),
      added: 1, updated: 0, removed: 0, unchanged: 5,
      formatParams: { date: { dateStyle: 'medium', timeStyle: 'short' } },
    });
    expect(text).toMatch(/^Último análisis: 10 dic 2026/);
  });
});

describe('tag labels', () => {
  it('translates common tags and ID3 frames', async () => {
    await i18n.changeLanguage('es');
    expect(tagLabel('mood')).toBe('Estado de ánimo');
    expect(tagLabel('albumartist')).toBe('Artista del álbum');
    expect(tagLabel('TPUB')).toBe('Editorial (TPUB)');
    expect(tagLabel('TXXX:SOURCE')).toBe('SOURCE (personalizada)');
    expect(tagLabel('COMM:iTunNORM')).toBe('Comentario: iTunNORM (COMM)');
    await i18n.changeLanguage('en');
    expect(tagLabel('TXXX:SOURCE')).toBe('SOURCE (custom)');
  });

  it('falls back to the server label, then the raw key', async () => {
    await i18n.changeLanguage('en');
    expect(tagLabel('mbrecordingid', 'MusicBrainz Recording Id')).toBe('MusicBrainz Recording Id');
    expect(tagLabel('ZZZZ')).toBe('ZZZZ');
  });
});
