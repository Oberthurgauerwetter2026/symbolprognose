import { describe, expect, it } from 'vitest';
import { atmosphereDays } from './atmosphere-days';

const hour = (iso: string) => ({ time: Date.parse(iso) });
describe('ICON-EU day shortcuts', () => {
  it('jumps to the first available hour of each Swiss day, including year changes', () => {
    const hours = [hour('2026-12-30T21:00Z'), hour('2026-12-30T22:00Z'), hour('2026-12-30T23:00Z'), hour('2026-12-31T23:00Z')];
    const days = atmosphereDays(hours, hours[0]!.time);
    expect(days.map(d => [d.key, d.start, d.end])).toEqual([
      ['2026-12-30', 0, 1], ['2026-12-31', 2, 2], ['2027-01-01', 3, 3],
    ]);
    expect(days[0]!.label).toBe('Heute');
  });
  it('keeps both repeated hours on the same day at the autumn clock change', () => {
    const hours = [hour('2026-10-24T22:00Z'), hour('2026-10-25T00:00Z'), hour('2026-10-25T01:00Z'), hour('2026-10-25T23:00Z')];
    expect(atmosphereDays(hours, hours[0]!.time).map(d => [d.start, d.end])).toEqual([[0, 2], [3, 3]]);
  });
  it('does not offer missing days or hours beyond the model horizon', () => {
    expect(atmosphereDays([], Date.now())).toEqual([]);
    const hours = [hour('2026-12-30T21:00Z'), hour('2027-01-01T08:00Z')];
    expect(atmosphereDays(hours, hours[0]!.time).map(d => d.start)).toEqual([0, 1]);
  });
});