/**
 * Stimmt die laufende und die nächsten Stunden der Lokalprognose mit dem ab, was jetzt gemessen wird (rein, getestet):
 * beobachteter Nebel trägt nur so weit, wie die Prognose ihn stützt (fog-engine `bridgeLiveFog`), und geortete Blitze heben
 * einen zum Schauer zurückgestuften Gewittercode wieder an (`liftObservedThunder`). Radar-Nowcast und gemessene Bewölkung des gewählten Orts
 * berichtigen die laufende und die nächste Stunde (radar-hours.ts). Nur Darstellung; die Prognosedaten bleiben unberührt.
 */
import { currentWeatherSlot, forecastLocalNow, upcomingWeatherSlots } from './current-weather-slot';
import { FOG_LABELS, FOG_WMO, bridgeLiveFog, type FogBridgeHour, type FogKind } from './fog-engine';
import { liftObservedThunder } from './lightning-observed';
import type { PointSample } from './point-nowcast';
import { hourRadar, reconcileHour, type HourRadar, type Sky, type WetPhase } from './radar-hours';
import { isDayAtIso, type DailyData, type HourlyData } from './weather';
import { distanceKm } from './weather-overview';

export interface LiveNow { lat: number; lon: number; t: number; fog: FogKind | null }
/** `plain`: Symbol nur aus dem Code zeichnen; Modellhinweise (Menge, Wolkenschichten, Sonnenschein) würden die Messung wieder überstimmen. */
export interface LiveHour { code: number; label: string; source: 'live' | 'lightning' | 'radar' | 'sky'; plain?: true }
/** Messlage am gewählten Ort: Nowcast-Reihe des Radars (null = keine Aussage), Bodenphase des jetzt fallenden Niederschlags, gemessene Bewölkung. */
export interface LiveObservation { samples: PointSample[] | null; sourceT: number | null; groundPhase?: WetPhase | null; sky: Sky | null }
export type LiveHours = ReadonlyMap<number, LiveHour>;
/** Eine Beobachtung gilt nur kurz und nur für denselben Ort. */
export const LIVE_NOW = { minutes: 20, km: 3 } as const;

type Forecast = {
  timezone: string;
  daily: Pick<DailyData, 'time' | 'sunrise' | 'sunset'>;
  hourly: Pick<HourlyData, 'time' | 'weathercode' | 'temperature_2m' | 'precipitation' | 'windspeed_10m' | 'sunshine_duration' | 'cloud_cover_low'>;
};
const fin = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) ? v : null;
const stamp = (time: string | undefined) => time ? Date.parse(`${time.replace(/Z$/, '')}Z`) : NaN;
const wet = (code: number | null) => code !== null && ((code >= 51 && code <= 67) || (code >= 71 && code <= 86));

export function liveFogFor(live: LiveNow | null | undefined, location: { lat: number; lon: number } | null, now: number): FogKind | null {
  if (!live || !location || !live.fog) return null;
  // Die Ansicht zählt ihre Zeit minutenweise: eine eben eingetroffene Beobachtung liegt für sie kurz «in der Zukunft».
  const age = Math.abs(now - live.t);
  return age <= LIVE_NOW.minutes * 60_000 && distanceKm(location.lat, location.lon, live) <= LIVE_NOW.km ? live.fog : null;
}

function slots(data: Forecast, now: Date): { index: number; lead: number }[] {
  const current = currentWeatherSlot(data.hourly.time, data.timezone, now);
  if (current === null) return [];
  const start = stamp(data.hourly.time[current]);
  return [current, ...upcomingWeatherSlots(data.hourly.time, data.timezone, now)]
    .map(index => ({ index, lead: Math.round((stamp(data.hourly.time[index]) - start) / 3_600_000) }))
    .filter(slot => Number.isFinite(slot.lead));
}

/** Blitzdaten braucht es nur, wenn die laufende oder nächste Stunde Niederschlag ohne Gewittersymbol zeigt. */
export function needsLightning(data: Forecast | undefined, now: Date): boolean {
  return Boolean(data && slots(data, now).some(slot => slot.lead <= 1 && wet(fin(data.hourly.weathercode[slot.index]))));
}

export function liveHours(data: Forecast | undefined, now: Date, fog: FogKind | null, lightning: boolean, observed: LiveObservation | null = null): LiveHours {
  const result = new Map<number, LiveHour>();
  if (!data || (!fog && !lightning && !observed)) return result;
  const list = slots(data, now), h = data.hourly;
  const hours: FogBridgeHour[] = list.map(({ index, lead }) => ({
    lead, code: fin(h.weathercode[index]), precip: fin(h.precipitation[index]), low: fin(h.cloud_cover_low?.[index]),
    wind: fin(h.windspeed_10m[index]), sun: fin(h.sunshine_duration[index]), temp: fin(h.temperature_2m[index]), isDay: isDayAtIso(h.time[index], data.daily),
  }));
  const bridged = bridgeLiveFog(fog, hours);
  // Modellzeiten sind Ortszeit ohne Zone: echte Zeit = jetzt + Abstand zur Ortszeit von jetzt.
  const localNow = forecastLocalNow(data.timezone, now);
  const radarAt = (index: number, lead: number): HourRadar | null => {
    const start = now.getTime() + stamp(h.time[index]) - localNow;
    if (!observed?.samples || observed.sourceT === null || !Number.isFinite(start)) return null;
    const radar = hourRadar(observed.samples, observed.sourceT, now.getTime(), start, start + 3_600_000);
    return radar?.state === 'wet' && lead === 0 && observed.groundPhase ? { ...radar, phase: observed.groundPhase } : radar;
  };
  list.forEach(({ index }, k) => {
    const hour = hours[k], kind = bridged[k];
    if (!hour) return;
    if (hour.code !== null && liftObservedThunder(hour.code, hour.lead, lightning) !== hour.code) { result.set(index, { code: 95, label: 'Gewitter', source: 'lightning' }); return; }
    const fix = observed ? reconcileHour({ code: hour.code, lead: hour.lead, radar: radarAt(index, hour.lead), sky: observed.sky }) : null;
    const radarWet = fix !== null && fix.source === 'radar' && fix.code > 3;
    // Geortete Blitze heben auch den vom Radar gemeldeten Niederschlag an; Nebel weicht nur gemessenem Niederschlag.
    if (radarWet && liftObservedThunder(fix.code, hour.lead, lightning) !== fix.code) result.set(index, { code: 95, label: 'Gewitter', source: 'lightning' });
    else if (radarWet) result.set(index, { ...fix, plain: true });
    else if (kind) result.set(index, { code: FOG_WMO[kind], label: FOG_LABELS[kind], source: 'live' });
    else if (fix) result.set(index, { ...fix, plain: true });
  });
  return result;
}

/** Nullgradgrenze minus Höhe des Prognosepunkts (m) für eine Stunde; fehlt eines von beiden, gibt es keine Angabe. */
export function freezingMarginAt(data: { elevation?: number; hourly: Pick<HourlyData, 'freezing_level_height'> }, index: number): number | undefined {
  const level = fin(data.hourly.freezing_level_height?.[index]), ground = fin(data.elevation);
  return level === null || ground === null ? undefined : level - ground;
}
