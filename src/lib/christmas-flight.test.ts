import { describe, expect, it } from 'vitest';
import { christmasFlightLive, storedChristmasFlight } from './christmas-flight';
const settings = { active: true, year: 2026 };
const live = (iso: string) => christmasFlightLive(settings, Date.parse(iso));
describe('Weihnachtsgespann', () => {
  it('beginnt am 24. Dezember um Schweizer Mitternacht', () => {
    expect(live('2026-12-23T22:59:59Z')).toBe(false);
    expect(live('2026-12-23T23:00:00Z')).toBe(true);
  });
  it('bleibt bis Ende 26. Dezember und verschwindet am 27.', () => {
    expect(live('2026-12-26T22:59:59Z')).toBe(true);
    expect(live('2026-12-26T23:00:00Z')).toBe(false);
  });
  it('kann ausgeschaltet werden', () => expect(christmasFlightLive({ ...settings, active: false }, Date.parse('2026-12-25T12:00:00Z'))).toBe(false));
  it('kann nächstes Jahr wieder eingeschaltet werden, aber nicht ungefragt', () => {
    const now = Date.parse('2027-12-25T12:00:00Z');
    expect(christmasFlightLive(settings, now)).toBe(false);
    expect(christmasFlightLive({ active: true, year: 2027 }, now)).toBe(true);
  });
  it('zeigt ausserhalb Weihnachten nichts', () => expect(live('2026-11-25T12:00:00Z')).toBe(false));
  it('schaltet ungültige oder fehlende Einstellungen sicher aus', () => expect(storedChristmasFlight(null).active).toBe(false));
});
