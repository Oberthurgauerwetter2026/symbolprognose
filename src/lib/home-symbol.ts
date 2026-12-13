import type { NowCondition } from './current-conditions';
import { forecastLocalNow } from './current-weather-slot';
import { isDayAtIso } from './weather';

export const HOME_SYMBOL_KEY = 'owt-home-symbol-v1';
const MAX_AGE = 10 * 60_000;
type Position = { lat: number; lon: number };

export interface HomeSymbol {
  condition: NowCondition;
  code: number | null;
  mchCode: number | null;
  isDay: boolean;
}
export interface SavedHomeSymbol extends HomeSymbol, Position { savedAt: number }

/** Current local minute, not the timestamp of the model's hourly slot. */
export function homeSymbolDaylight(now: number, timezone: string, daily: { time?: string[]; sunrise?: string[]; sunset?: string[] }): boolean {
  const iso = new Date(forecastLocalNow(timezone, new Date(now))).toISOString().slice(0, 16);
  return isDayAtIso(iso, daily);
}

/** Share of the night look on the phone home page, in whole percent: full below civil dusk (-6°), none once the sun stands 12° high, eased in between. */
export function homeNightShare(elevation: number): number {
  const t = Math.min(1, Math.max(0, (12 - elevation) / 18));
  return Math.round(t * t * (3 - 2 * t) * 100);
}

/** A short bridge for the same place only, never a substitute for completed measurements. */
export function selectHomeSymbol(current: HomeSymbol | null, saved: SavedHomeSymbol | null, location: Position | null, settling: boolean, now: number, daylight?: boolean): HomeSymbol | null {
  if (!location) return null;
  const selected = !settling ? current : saved && now >= saved.savedAt && now - saved.savedAt <= MAX_AGE &&
    Math.abs(saved.lat - location.lat) < 0.001 && Math.abs(saved.lon - location.lon) < 0.001 ? saved : null;
  return selected && daylight !== undefined ? { ...selected, isDay: daylight } : selected;
}

export function readHomeSymbol(storage: Pick<Storage, 'getItem'>): SavedHomeSymbol | null {
  try {
    const value = JSON.parse(storage.getItem(HOME_SYMBOL_KEY) ?? 'null');
    if (!value || !value.condition || !Number.isFinite(value.lat) || !Number.isFinite(value.lon) ||
      !Number.isFinite(value.savedAt) || typeof value.isDay !== 'boolean' ||
      !(value.code === null || Number.isFinite(value.code)) || !(value.mchCode === null || Number.isFinite(value.mchCode))) return null;
    const { kind, source } = value.condition;
    if (kind === 'model') {
      if (source !== 'model' || value.code === null) return null;
    } else if (!['clear', 'mostly-clear', 'partly-cloudy', 'cloudy', 'fog', 'freezing-fog', 'stratus', 'fog-sun', 'fog-patches', 'rain', 'sleet', 'snow', 'freezing-rain', 'thunder'].includes(kind) ||
      !['radar', 'station', 'webcam', 'derived', 'lightning'].includes(source)) return null;
    return value as SavedHomeSymbol;
  } catch { return null; }
}

export function saveHomeSymbol(storage: Pick<Storage, 'setItem'>, symbol: SavedHomeSymbol) {
  try { storage.setItem(HOME_SYMBOL_KEY, JSON.stringify(symbol)); }
  catch { /* Disabled storage must not prevent live weather. */ }
}