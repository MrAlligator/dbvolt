import { describe, expect, it } from 'vitest';
import { getTranslations, TRANSLATIONS } from '../../src/renderer/src/i18n/translations';

describe('i18n translations (English default + Bahasa Indonesia)', () => {
  it('defaults to English and maintains 100% key parity between en and id dictionaries', () => {
    const enKeys = Object.keys(TRANSLATIONS.en).sort();
    const idKeys = Object.keys(TRANSLATIONS.id).sort();
    expect(enKeys.length).toBeGreaterThan(40);
    expect(idKeys).toEqual(enKeys);

    const tEn = getTranslations('en');
    const tId = getTranslations('id');
    expect(tEn.newConnection).toBe('New Connection');
    expect(tId.newConnection).toBe('Koneksi Baru');
    expect(tEn.newQuery).toBe('New Query');
    expect(tId.newQuery).toBe('Kueri Baru');
  });

  it('contains no empty strings or AI-slop em-dash characters in UI labels', () => {
    for (const lang of ['en', 'id'] as const) {
      for (const [key, val] of Object.entries(TRANSLATIONS[lang])) {
        expect(val.trim().length, `${lang}.${key} should not be empty`).toBeGreaterThan(0);
        expect(val.includes('\u2014'), `${lang}.${key} must not contain em-dash`).toBe(false);
      }
    }
  });
});
