import { describe, expect, it } from 'vitest';
import { countedPath, isNewVisit, lastDays, sumDays, zurichDay } from './visit-stats';

describe('visit stats', () => {
  it('changes the day at Swiss midnight, not at UTC midnight', () => {
    expect(zurichDay(new Date('2026-12-01T22:59:00Z'))).toBe('2026-12-01');
    expect(zurichDay(new Date('2026-12-01T23:01:00Z'))).toBe('2026-12-02');
    expect(zurichDay(new Date('2026-07-01T21:59:00Z'))).toBe('2026-07-01');
    expect(zurichDay(new Date('2026-07-01T22:01:00Z'))).toBe('2026-07-02');
  });
  it('counts a device once per day as a visitor', () => {
    expect(isNewVisit(null, '2026-12-01')).toBe(true);
    expect(isNewVisit('2026-12-01', '2026-12-01')).toBe(false);
    expect(isNewVisit('2026-11-30', '2026-12-01')).toBe(true);
  });
  it('leaves the editorial area and embeds uncounted', () => {
    expect(countedPath('/')).toBe(true);
    expect(countedPath('/karten/radar')).toBe(true);
    expect(countedPath('/admin')).toBe(false);
    expect(countedPath('/admin-ticker')).toBe(false);
    expect(countedPath('/embed/region')).toBe(false);
    expect(countedPath('/vorschau/radar')).toBe(false);
    expect(countedPath('/embed-info')).toBe(false);
  });
  it('fills days without visits with zero and keeps them in order', () => {
    const days = lastDays([{ day: '2026-12-01', visits: 5, views: 9 }, { day: '2026-11-29', visits: 2, views: 3 }], '2026-12-01', 3);
    expect(days).toEqual([
      { day: '2026-11-29', visits: 2, views: 3 },
      { day: '2026-11-30', visits: 0, views: 0 },
      { day: '2026-12-01', visits: 5, views: 9 },
    ]);
    expect(sumDays(days)).toEqual({ visits: 7, views: 12 });
  });
});
