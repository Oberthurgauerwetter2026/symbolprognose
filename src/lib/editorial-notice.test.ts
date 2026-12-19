import { describe, expect, it } from 'vitest';
import { editorialNoticeCount, warningReviewCount } from './editorial-notice';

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
});