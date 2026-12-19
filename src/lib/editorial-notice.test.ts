import { describe, expect, it } from 'vitest';
import { editorialBadgeCount, editorialNoticeCount, warningReviewCount } from './editorial-notice';

describe('Private Warnprüfung: Mitteilungszahl', () => {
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