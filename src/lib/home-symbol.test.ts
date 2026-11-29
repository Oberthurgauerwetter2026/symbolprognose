import { describe, expect, it } from 'vitest';
import { HOME_SYMBOL_KEY, readHomeSymbol, saveHomeSymbol, selectHomeSymbol, type HomeSymbol, type SavedHomeSymbol } from './home-symbol';

const location = { lat: 47.546, lon: 9.298 };
const now = 1_800_000_000_000;
const snow: SavedHomeSymbol = { ...location, savedAt: now - 1000, condition: { kind: 'snow', source: 'radar' }, code: 3, mchCode: null, isDay: false };
const model: HomeSymbol = { condition: { kind: 'model', source: 'model' }, code: 3, mchCode: 1, isDay: false };

describe('stable home symbol', () => {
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