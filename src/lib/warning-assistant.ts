import { THRESHOLDS, getHazard, type HazardId, type WarnLevel } from './warnings-config';
import { FOG_MAX_AGE, type FogObservation } from './webcam-fog';
import { distanceKm } from './weather-overview';
import type { SoilReading } from './ground-phase';

export type AssistHour = { time: number; temperature: number | null; rain: number | null; snow: number | null; gust: number | null; code: number | null };
export type AssistPlace = { id: string; name: string; lat: number; lon: number };
export type AssistModel = { model: string; place: AssistPlace; hours: AssistHour[] };
export type AssistReading = { stationId: string; time: number; temperature: number | null; humidity: number | null; rain: number | null; gust: number | null };
export type AssistSignal = { hazard: HazardId; model: string; place: string; level: WarnLevel | null; value: string; from: number; to: number; evidence: string };
export const ASSIST_MODELS = [
  { id: 'icon_d2', name: 'ICON-D2' },
  { id: 'meteoswiss_icon_ch1', name: 'ICON-CH1' },
  { id: 'meteofrance_arome_france', name: 'AROME' },
  { id: 'icon_eu', name: 'ICON-EU' },
] as const;
const HOUR = 3600_000;
const valid = (x: number | null | undefined): x is number => typeof x === 'number' && Number.isFinite(x);
export function assistantLevel(hazard: HazardId, value: number, hours: number | null): WarnLevel | null {
  const row = THRESHOLDS[hazard].rows.find(r => r.hours === hours);
  if (!row || !Number.isFinite(value)) return null;
  return value >= row.limits[2] ? 3 : value >= row.limits[1] ? 2 : value >= row.limits[0] ? 1 : null;
}
/** Windows require every hourly amount and exact spacing; missing amounts never count as zero. */
export function completeAmount(hours: AssistHour[], end: number, count: number, field: 'rain' | 'snow'): number | null {
  if (end + 1 < count) return null;
  let sum = 0;
  for (let i = end - count + 1; i <= end; i++) {
    const h = hours[i], prev = hours[i - 1];
    if (!h || !valid(h[field]) || h[field] < 0 || (i > end - count + 1 && (!prev || h.time - prev.time !== HOUR))) return null;
    sum += h[field];
  }
  return sum;
}
function strongest(signals: AssistSignal[]): AssistSignal[] {
  const result = new Map<string, AssistSignal>();
  for (const s of signals) {
    const key = `${s.model}:${s.hazard}`;
    const prev = result.get(key);
    if (!prev || (s.level ?? 0) > (prev.level ?? 0) || ((s.level ?? 0) === (prev.level ?? 0) && parseFloat(s.value) > parseFloat(prev.value))) result.set(key, s);
  }
  return [...result.values()].sort((a,b) => (b.level ?? 0) - (a.level ?? 0) || a.from - b.from);
}
/** Evidence, not a road-surface measurement. Fog never proves road wetness or ice. */
export function coldContext(readings: AssistReading[], place: AssistPlace, fog: FogObservation[], now: number, soil: SoilReading | null = null) {
  const past = readings.filter(r => r.stationId === place.id && r.time <= now && r.time >= now - 24 * HOUR).sort((a,b) => a.time - b.time);
  const latest = past.at(-1);
  if (!latest || now - latest.time > 45 * 60_000 || !valid(latest.temperature)) return null;
  const frost = past.filter(r => valid(r.temperature) && r.temperature < 0);
  const coldHours = new Set(frost.map(r => Math.floor(r.time / HOUR))).size;
  const camera = fog.find(f => f.status === 'fog' && f.confidence >= .9 && distanceKm(place.lat, place.lon, f) <= 2
    && now >= Date.parse(f.image_time ?? '') && now - Date.parse(f.image_time ?? '') <= FOG_MAX_AGE
    && now >= Date.parse(f.checked_at) && now - Date.parse(f.checked_at) <= FOG_MAX_AGE);
  const ground = soil && now >= soil.t && now - soil.t <= 90 * 60_000 && distanceKm(place.lat, place.lon, soil) <= 20 ? soil.value : null;
  return { soil: ground, temperature: latest.temperature, coldHours, wet: valid(latest.rain) && latest.rain > 0, fog: !!camera, time: latest.time };
}
export function assessWarnings(models: AssistModel[], readings: AssistReading[], fog: FogObservation[], now: number, soil: SoilReading | null = null): AssistSignal[] {
  const signals: AssistSignal[] = [];
  for (const m of models) {
    const hours = m.hours.filter(h => h.time > now && h.time <= now + 72 * HOUR).sort((a,b) => a.time - b.time);
    const context = coldContext(readings, m.place, fog, now, soil);
    const push = (hazard: HazardId, level: WarnLevel | null, value: string, from: number, to: number, evidence = '') => signals.push({ hazard, level, value, from, to, evidence, model: m.model, place: m.place.name });
    hours.forEach((h, i) => {
      if (valid(h.gust)) {
        const level = assistantLevel('wind', h.gust, null);
        if (level) push('wind', level, `${Math.round(h.gust)} km/h Maximalböen`, h.time - HOUR, h.time);
      }
      for (const hazard of ['regen', 'schnee'] as const) for (const row of THRESHOLDS[hazard].rows) {
        if (!row.hours) continue;
        const sum = completeAmount(hours, i, row.hours, hazard === 'regen' ? 'rain' : 'snow');
        const level = sum === null ? null : assistantLevel(hazard, sum, row.hours);
        if (level && sum !== null) push(hazard, level, `${sum.toFixed(1)} ${THRESHOLDS[hazard].unit} / ${row.hours} h`, h.time - row.hours * HOUR, h.time);
      }
      // Qualitative criteria cannot determine spatial ice coverage or severity from one model point.
      const modelIce = h.code === 66 || h.code === 67;
      const coldRain = valid(h.rain) && h.rain > 0 && ((valid(h.temperature) && h.temperature < 0)
        || (context && h.time - now <= 6 * HOUR && (context.temperature < 0 || context.coldHours > 0 || (context.soil !== null && context.soil <= 0))));
      if (modelIce || coldRain) push('glaette', null, 'Glätte prüfen', h.time - HOUR, h.time,
        [modelIce ? 'gefrierender Regen im Modell' : 'Regen trifft auf mögliche Frostlage', context ? `Messung ${context.temperature.toFixed(1)} °C · ${context.coldHours} Stunden mit Frostwerten` : 'Messabgleich fehlt', context?.fog ? 'Nebel durch Webcam bestätigt (keine Nässebestätigung)' : '', context?.soil != null ? `Boden 5 cm ${context.soil.toFixed(1)} °C (keine Strassenmessung)` : 'Bodentemperatur unbekannt'].filter(Boolean).join(' · '));
      if (h.code === 95 || h.code === 96 || h.code === 99) {
        const gustLevel = valid(h.gust) ? assistantLevel('gewitter', h.gust, null) : null;
        const rainLevel = valid(h.rain) ? assistantLevel('gewitter', h.rain, 1) : null;
        const level = Math.max(gustLevel ?? 0, rainLevel ?? 0) as 0 | WarnLevel;
        push('gewitter', level || null, 'Gewitterpotenzial prüfen', h.time - HOUR, h.time,
          `Modellsignal${valid(h.gust) ? ` · ${Math.round(h.gust)} km/h` : ''}${valid(h.rain) ? ` · ${h.rain.toFixed(1)} mm/h` : ''} · keine bestätigte Gewitterstärke`);
      }
    });
  }
  // Live measurements also raise a signal, even if every model request fails.
  for (const id of new Set(readings.map(r => r.stationId))) {
    const latest = readings.filter(r => r.stationId === id && r.time <= now).sort((a,b) => a.time - b.time).at(-1);
    if (!latest || now - latest.time > 45 * 60_000) continue;
    const place = models.find(m => m.place.id === id)?.place;
    if (!place) continue;
    const level = valid(latest.gust) ? assistantLevel('wind', latest.gust, null) : null;
    if (level && latest.gust !== null) signals.push({ hazard: 'wind', model: 'Live-Messung', place: place.name, level, value: `${Math.round(latest.gust)} km/h Böe`, from: latest.time, to: latest.time, evidence: '' });
    const ctx = coldContext(readings, place, fog, now, soil);
    if (ctx && ctx.temperature < 0 && (ctx.wet || ctx.fog)) signals.push({ hazard: 'glaette', model: 'Messung / Webcam', place: place.name, level: null, value: 'Glätte prüfen', from: ctx.time, to: ctx.time, evidence: `${ctx.temperature.toFixed(1)} °C · ${ctx.wet ? 'Niederschlag gemessen' : 'Nebel bestätigt; Nässe unbestätigt'} · Bodentemperatur unbekannt` });
  }
  return strongest(signals);
}
export const assistHazardLabel = (id: HazardId) => getHazard(id).label;
