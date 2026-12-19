import { describe, expect, it } from 'vitest';
import { editorialAppBadgeValue, editorialBadgeCount, editorialNoticeCount, warningReviewCount } from './editorial-notice';

describe('Private Warnprüfung: Mitteilungszahl', () => {
  it('löscht beim Öffnen auch bestätigte oder noch nicht geladene Redaktionsmitteilungen', () => {
    expect(editorialAppBadgeValue(1, true)).toBe(0);
    expect(editorialAppBadgeValue(4, true)).toBe(0);
    expect(editorialAppBadgeValue(null, true)).toBe(0);
  });
  it('behält bestätigte Hintergrundmeldungen und wartet bei unbekannter Prüfung', () => {
    expect(editorialAppBadgeValue(1, false)).toBe(1);
    expect(editorialAppBadgeValue(0, false)).toBe(0);
    expect(editorialAppBadgeValue(null, false)).toBeNull();
  });
  it('zeigt eine Eins, sobald Warnhinweise zu prüfen sind', () => {
    expect(warningReviewCount([{ model: 'ICON-D2' }])).toBe(1);
    expect(warningReviewCount([{ model: 'ICON-D2' }, { model: 'ICON-CH1' }])).toBe(1);
  });
  it('zeigt ohne Befunde keine Prüfzahl', () => {
    expect(warningReviewCount([])).toBe(0);
    expect(warningReviewCount(undefined)).toBe(0);
  });
  it('behält andere offene Mitteilungen bei', () => {
    expect(editorialNoticeCount(3, [{}])).toBe(4);
    expect(editorialNoticeCount(3, [])).toBe(3);
    expect(editorialNoticeCount(0, [{}])).toBe(1);
  });
  it('löscht die Zahl nicht während einer laufenden oder eingeschränkten Prüfung', () => {
    expect(editorialBadgeCount(0, undefined)).toBeNull();
    expect(editorialBadgeCount(undefined, { signals: [{}], errors: [] })).toBeNull();
    expect(editorialBadgeCount(0, { signals: [], errors: ['Modell nicht verfügbar'] })).toBeNull();
  });
  it('zeigt bestätigte Hinweise trotz einzelner Ausfälle und löscht nur bei vollständiger leerer Prüfung', () => {
    expect(editorialBadgeCount(0, { signals: [{}], errors: ['Modell nicht verfügbar'] })).toBe(1);
    expect(editorialBadgeCount(2, { signals: [{}], errors: [] })).toBe(3);
    expect(editorialBadgeCount(0, { signals: [], errors: [] })).toBe(0);
  });
});