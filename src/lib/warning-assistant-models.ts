import { z } from 'zod';
import { ASSIST_MODELS, type AssistModel, type AssistPlace } from './warning-assistant';
const values = z.array(z.number().nullable());
const responseSchema = z.object({ hourly: z.object({ time: z.array(z.number()), temperature_2m: values, rain: values, snowfall: values, wind_gusts_10m: values, weather_code: values }) });
/** Browser-only request: no shared worker IP, no hidden fallback or model mixing. */
export async function readAssistantModels(places: AssistPlace[], signal?: AbortSignal) {
  const models: AssistModel[] = [], errors: string[] = [], coverage: string[] = [];
  await Promise.all(ASSIST_MODELS.map(async model => {
    try {
      const url = new URL('https://api.open-meteo.com/v1/forecast');
      url.search = new URLSearchParams({ latitude: places.map(p => p.lat).join(','), longitude: places.map(p => p.lon).join(','), models: model.id,
        hourly: 'temperature_2m,rain,snowfall,wind_gusts_10m,weather_code', forecast_hours: '73', timeformat: 'unixtime', timezone: 'GMT', wind_speed_unit: 'kmh' }).toString();
      const response = await fetch(url, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error('unavailable');
      const json: unknown = await response.json();
      const rows = Array.isArray(json) ? json : [json];
      const now = Date.now(); let horizon = 72, usable = 0, incomplete = 0;
      places.forEach((place, i) => {
        const parsed = responseSchema.safeParse(rows[i]);
        if (!parsed.success) return;
        const h = parsed.data.hourly;
        const hours = h.time.map((time, j) => ({ time: time * 1000, temperature: h.temperature_2m[j] ?? null, rain: h.rain[j] ?? null, snow: h.snowfall[j] ?? null, gust: h.wind_gusts_10m[j] ?? null, code: h.weather_code[j] ?? null }));
        const future = hours.filter(h => h.time > now && h.time <= now + 72 * 3600_000);
        const complete = future.filter(h => h.temperature !== null && h.rain !== null && h.snow !== null && h.gust !== null && h.code !== null);
        if (!complete.length) return;
        usable++;
        horizon = Math.min(horizon, Math.floor(((complete.at(-1)?.time ?? now) - now) / 3600_000));
        const lastComplete = complete.at(-1)?.time ?? now;
        if (future.filter(h => h.time <= lastComplete).length !== complete.length) incomplete++;
        if (complete.some((h, j) => j > 0 && h.time - (complete[j-1]?.time ?? h.time) !== 3600_000)) incomplete++;
        models.push({ model: model.name, place, hours });
      });
      if (incomplete) errors.push(`${model.name}: Stundenlücken bei ${Math.min(incomplete, places.length)} Orten`);
      if (usable !== places.length) errors.push(`${model.name}: ${usable}/${places.length} Orte verfügbar`);
      if (usable) { coverage.push(`${model.name} bis +${horizon} h`); if (horizon < 71) errors.push(`${model.name}: verkürzte Reichweite (+${horizon} h)`); }
    } catch { errors.push(`${model.name} nicht verfügbar`); }
  }));
  return { models, errors, coverage };
}
