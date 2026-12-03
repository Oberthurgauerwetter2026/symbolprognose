import { currentWeatherSlot, upcomingWeatherSlots } from './current-weather-slot';
import { adjustHour, forecastPhase, projectedWarm, type HourColumn, type HourPhase, type TimedColumn } from './hourly-phase';
import type { HourlyData } from './weather';

type HourlyForecast = { timezone: string; hourly: Pick<HourlyData, 'time' | 'temperature_2m' | 'precipitation' | 'weathercode' | 'weathercode_mch'> };
export interface MeasuredHour { temp: number; phase: HourPhase | null; label: string | null; mchCode: number | undefined }
export type MeasuredHours = ReadonlyMap<number, MeasuredHour>;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const stamp = (time: string | undefined) => time ? Date.parse(`${time.replace(/Z$/, '')}Z`) : NaN;
const symbols: Record<HourPhase, { label: string; light: number; code: number }> = {
  rain: { label: 'Regen', light: 14, code: 17 },
  sleet: { label: 'Schneeregen', light: 15, code: 18 },
  snow: { label: 'Schnee', light: 16, code: 19 },
};

function forecastHours(data: HourlyForecast, now: Date) {
  const current = currentWeatherSlot(data.hourly.time, data.timezone, now);
  if (current === null) return null;
  const tempNow = data.hourly.temperature_2m[current];
  if (!finite(tempNow)) return null;
  const start = stamp(data.hourly.time[current]);
  const hours = [current, ...upcomingWeatherSlots(data.hourly.time, data.timezone, now)].flatMap(index => {
    const temp = data.hourly.temperature_2m[index];
    const lead = (stamp(data.hourly.time[index]) - start) / 3_600_000;
    const phase = forecastPhase(data.hourly.weathercode[index], data.hourly.weathercode_mch?.[index]);
    return finite(temp) && Number.isFinite(lead) && lead <= 8 ? [{ index, temp, lead, phase }] : [];
  });
  return { tempNow, hours };
}

/** Both app views use the same current hour, eight-hour window and winter trigger. */
export function needsMeasuredHours(data: HourlyForecast | undefined, now: Date): boolean {
  return Boolean(data && forecastHours(data, now)?.hours.some(hour => hour.phase !== null && (hour.phase !== 'rain' || hour.temp <= 6)));
}

/** Presentation-only adjustments; raw forecast amounts and later hours are never mutated. */
export function measuredHours(data: HourlyForecast | undefined, now: Date, column: HourColumn | null, timeline: TimedColumn[]): MeasuredHours {
  const result = new Map<number, MeasuredHour>();
  if (!data || !column) return result;
  const context = forecastHours(data, now);
  if (!context || Math.abs(column.ground - context.tempNow) > 5) return result;
  const start = Math.floor(now.getTime() / 3_600_000) * 3_600_000;
  const currentLayers = timeline.find(entry => entry.t === start)?.layers ?? null;
  for (const hour of context.hours) {
    const rain = data.hourly.precipitation[hour.index];
    const futureLayers = timeline.find(entry => entry.t === start + hour.lead * 3_600_000)?.layers ?? null;
    const fit = adjustHour({ phase: hour.phase, temp: hour.temp, tempNow: context.tempNow, precip: finite(rain) ? rain : null, lead: hour.lead, column, warm: projectedWarm(column, currentLayers, futureLayers) });
    const phase = fit.phase ?? hour.phase;
    const symbol = phase ? symbols[phase] : null;
    result.set(hour.index, { temp: fit.temp, phase, label: symbol?.label ?? null, mchCode: symbol ? (finite(rain) && rain < 0.5 ? symbol.light : symbol.code) : data.hourly.weathercode_mch?.[hour.index] });
  }
  return result;
}