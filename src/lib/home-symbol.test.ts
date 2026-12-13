import { describe, expect, it } from 'vitest';
import { HOME_SYMBOL_KEY, homeNightShare, homeSymbolDaylight, readHomeSymbol, saveHomeSymbol, selectHomeSymbol, type HomeSymbol, type SavedHomeSymbol } from './home-symbol';

const location = { lat: 47.546, lon: 9.298 };
const now = 1_800_000_000_000;
const snow: SavedHomeSymbol = { ...location, savedAt: now - 1000, condition: { kind: 'snow', source: 'radar' }, code: 3, mchCode: null, isDay: false };
const model: HomeSymbol = { condition: { kind: 'model', source: 'model' }, code: 3, mchCode: 1, isDay: false };

describe('home page night share', () => {
  it('is fully dark at night and fully bright with a high sun', () => {
    expect(homeNightShare(-30)).toBe(100);
    expect(homeNightShare(-6)).toBe(100);
    expect(homeNightShare(12)).toBe(0);
    expect(homeNightShare(60)).toBe(0);
  });
  it('brightens step by step through dawn and darkens again towards dusk', () => {
    const shares = [-6, -3, 0, 3, 6, 9, 12].map(homeNightShare);
    for (let i = 1; i < shares.length; i++) expect(shares[i]!).toBeLessThan(shares[i - 1]!);
    expect(homeNightShare(3)).toBe(50);
  });
});

describe('stable home symbol', () => {
  const daily = { time: ['2026-12-12'], sunrise: ['2026-12-12T08:01'], sunset: ['2026-12-12T16:31'] };
  it('switches to day at sunrise, not at the next model hour', () => {
    const day = (iso: string) => homeSymbolDaylight(Date.parse(iso), 'Europe/Zurich', daily);
    expect(day('2026-12-12T07:00:59Z')).toBe(false);
    expect(day('2026-12-12T07:01:00Z')).toBe(true);
    expect(day('2026-12-12T07:42:00Z')).toBe(true);
  });
  it('switches to night at sunset, not at the next model hour', () => {
    expect(homeSymbolDaylight(Date.parse('2026-12-12T15:30:59Z'), 'Europe/Zurich', daily)).toBe(true);
    expect(homeSymbolDaylight(Date.parse('2026-12-12T15:31:00Z'), 'Europe/Zurich', daily)).toBe(false);
  });
  it('refreshes daylight even while preserving a measured symbol during checks', () => {
    expect(selectHomeSymbol(model, snow, location, true, now, true)).toEqual({ ...snow, isDay: true });
    expect(selectHomeSymbol({ ...model, isDay: true }, { ...snow, isDay: true }, location, true, now, false)?.isDay).toBe(false);
  });
  it('keeps the last measured snow instead of flashing the model while checks run', () => {
    expect(selectHomeSymbol(model, snow, location, true, now)?.condition).toEqual({ kind: 'snow', source: 'radar' });
  });
  it('switches to the fresh result immediately after all checks settle', () => {
    expect(selectHomeSymbol(model, snow, location, false, now)).toEqual(model);
    expect(selectHomeSymbol(null, snow, location, false, now)).toBeNull();
  });
  it('never uses another place or an expired symbol during loading', () => {
    expect(selectHomeSymbol(model, snow, { lat: 47.6, lon: 9.4 }, true, now)).toBeNull();
    expect(selectHomeSymbol(model, snow, location, true, now + 600_000)).toBeNull();
    expect(selectHomeSymbol(model, snow, location, true, now - 2000)).toBeNull();
    expect(selectHomeSymbol(model, snow, null, true, now)).toBeNull();
  });
  it('does not show an initial fallback before the first observation check finishes', () => {
    expect(selectHomeSymbol(model, null, location, true, now)).toBeNull();
  });
  it('restores the complete symbol including night and model codes after remount', () => {
    let raw: string | null = null;
    saveHomeSymbol({ setItem: (key, value) => { expect(key).toBe(HOME_SYMBOL_KEY); raw = value; } }, snow);
    expect(readHomeSymbol({ getItem: () => raw })).toEqual(snow);
    expect(readHomeSymbol({ getItem: () => '{' })).toBeNull();
    expect(readHomeSymbol({ getItem: () => JSON.stringify({ ...snow, condition: { kind: 'wrong', source: 'radar' } }) })).toBeNull();
    expect(readHomeSymbol({ getItem: () => { throw new Error('denied'); } })).toBeNull();
  });
});