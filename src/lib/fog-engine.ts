/**
 * Nebel und Hochnebel als eigener, abschaltbarer Zusatz zur Wetterlogik (rein, getestet).
 * Drei Herkünfte bleiben getrennt: offizieller MeteoSchweiz-Code (`mch`), aus Modellfeldern abgeleitet (`derived`)
 * und – für das Live-Symbol – aus Stationsmessungen abgeleitet. Ohne belastbaren Hinweis ändert das Modul nichts.
 */
import type { LayerStation } from './dry-layer';
import { mchMeaning } from './mch-codes';

/** Hauptschalter: `false` stellt die Logik ohne Nebelerkennung wieder her (Codes 45/48 bleiben «Nebel»). */
export const FOG_ENGINE_ENABLED = true;

export type FogKind = 'fog' | 'freezing-fog' | 'stratus' | 'fog-sun' | 'fog-patches';
export type FogOrigin = 'mch' | 'derived';

/** WMO-ww-Bereich 40–49 (Nebel); 40/41/42 tragen hier Hochnebel, Nebelfelder und Nebel mit Sonne. */
export const FOG_WMO: Record<FogKind, number> = { stratus: 40, 'fog-patches': 41, 'fog-sun': 42, fog: 45, 'freezing-fog': 48 };
export const FOG_LABELS: Record<FogKind, string> = {
  fog: 'Nebel', 'freezing-fog': 'Gefrierender Nebel', stratus: 'Hochnebel', 'fog-sun': 'Sonne und Nebel', 'fog-patches': 'Nebelfelder',
};

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function fogKindOfWmo(code: number | null | undefined): FogKind | null {
  if (!finite(code) || code < 40 || code > 49) return null;
  return code === 40 ? 'stratus' : code === 41 ? 'fog-patches' : code === 42 ? 'fog-sun' : code >= 48 ? 'freezing-fog' : 'fog';
}

/** Offizielle MeteoSchweiz-Piktogramme: 27/127 Hochnebel, 28/128 Nebel. Alle anderen Nummern sind kein Nebel. */
export function mchFogKind(mchCode: number | null | undefined): 'stratus' | 'fog' | null {
  if (!finite(mchCode) || mchCode < 1) return null;
  const base = mchCode >= 100 ? mchCode - 100 : mchCode;
  return base === 27 ? 'stratus' : base === 28 ? 'fog' : null;
}

/** Offizielle Bedeutung als WMO-Code für jede Niederschlags- und Gewitternummer sowie 35 «bedeckt und trocken» (lib/mch-codes.ts). */
const officialWmo = (code: number): number | undefined => {
  const meaning = mchMeaning(code);
  return meaning && (meaning.precip || meaning.thunder || meaning.text === 'bedeckt und trocken') ? meaning.wmo : undefined;
};

interface FogHours {
  weathercode: number[];
  weathercode_mch?: (number | null)[];
  temperature_2m?: number[];
  precipitation?: number[];
  windspeed_10m?: number[];
  sunshine_duration?: number[];
  cloud_cover_low?: number[];
  cloud_cover_mid?: number[];
  cloud_cover_high?: number[];
}

/** Läuft vor den Niederschlags-Gates, damit auch die berichtigten Schauercodes ein Niederschlagssignal brauchen. */
export function correctOfficialMchCodes(h: FogHours): void {
  const mch = h.weathercode_mch;
  if (!mch) return;
  for (let i = 0; i < h.weathercode.length; i++) {
    const code = mch[i];
    if (!finite(code) || code < 1) continue;
    const official = officialWmo(code);
    if (official !== undefined) h.weathercode[i] = official;
  }
}

const isWet = (code: number) => (code >= 51 && code <= 67) || (code >= 71 && code <= 86) || code >= 95;
/** Geschlossene tiefe Decke ohne Wolken darüber, schwacher Wind, kühle Grundschicht, keine Sonne; nur wo das Modell selbst «bedeckt» zeigt. */
export const STRATUS = { low: 90, mid: 30, high: 50, wind: 15, temp: 12, sun: 300, hours: 3 } as const;
/** Sonnenschein pro Stunde (s), ab dem eine Nebelstunde als Auflösung gilt, und bis zu dem sie es bleibt. */
const SUN_BREAK = { min: 600, max: 2700 } as const;

/**
 * Stundenprognose: übernimmt die offiziellen Codes 27/28, erkennt Hochnebel aus den Wolkenstockwerken des Modells
 * (mindestens drei zusammenhängende Stunden) und markiert die Auflösung. Stunden mit Niederschlag oder
 * Niederschlags-/Gewittercode bleiben unberührt. Gibt je Stunde die Herkunft zurück.
 */
export function applyFogForecast(h: FogHours, enabled: boolean = FOG_ENGINE_ENABLED): (FogOrigin | null)[] {
  const n = h.weathercode.length;
  const origin: (FogOrigin | null)[] = new Array<FogOrigin | null>(n).fill(null);
  if (!enabled) return origin;
  const kinds: (FogKind | null)[] = new Array<FogKind | null>(n).fill(null);
  const dry = (i: number) => {
    const code = h.weathercode[i];
    return finite(code) && !isWet(code) && !((h.precipitation?.[i] ?? 0) >= 0.1);
  };
  const sun = (i: number) => { const s = h.sunshine_duration?.[i]; return finite(s) ? s : null; };
  const deck = (i: number) => {
    const low = h.cloud_cover_low?.[i], temp = h.temperature_2m?.[i], wind = h.windspeed_10m?.[i], code = h.weathercode[i];
    return dry(i) && code === 3 && finite(low) && low >= STRATUS.low && finite(temp) && temp <= STRATUS.temp
      && !((h.cloud_cover_mid?.[i] ?? 0) > STRATUS.mid) && !((h.cloud_cover_high?.[i] ?? 0) > STRATUS.high)
      && !(finite(wind) && wind > STRATUS.wind) && !((sun(i) ?? 0) > STRATUS.sun);
  };
  for (let i = 0; i < n; i++) {
    if (!dry(i)) continue;
    const official = mchFogKind(h.weathercode_mch?.[i]) ?? (fogKindOfWmo(h.weathercode[i]) ? 'fog' : null);
    if (!official) continue;
    const temp = h.temperature_2m?.[i];
    kinds[i] = official === 'fog' && finite(temp) && temp <= 0 ? 'freezing-fog' : official;
    origin[i] = 'mch';
  }
  for (let i = 0; i < n;) {
    if (!deck(i)) { i++; continue; }
    let end = i;
    while (end + 1 < n && deck(end + 1)) end++;
    if (end - i + 1 >= STRATUS.hours) for (let k = i; k <= end; k++) if (!kinds[k]) { kinds[k] = 'stratus'; origin[k] = 'derived'; }
    i = end + 1;
  }
  const layer = kinds.map(kind => kind !== null);
  for (let i = 0; i < n; i++) {
    const s = sun(i);
    if (s === null || s < SUN_BREAK.min || !dry(i)) continue;
    if (layer[i]) kinds[i] = 'fog-sun';
    else if (i > 0 && layer[i - 1] && s <= SUN_BREAK.max && (h.cloud_cover_low?.[i] ?? 0) >= 40) { kinds[i] = 'fog-sun'; origin[i] = 'derived'; }
  }
  for (let i = 0; i < n; i++) {
    const kind = kinds[i];
    if (!kind) continue;
    h.weathercode[i] = FOG_WMO[kind];
    const mch = h.weathercode_mch, prev = mch?.[i];
    // Das Piktogramm hat im Frontend Vorrang: nur Hochnebel und Nebel haben eine offizielle Nummer.
    if (mch && finite(prev)) mch[i] = kind === 'stratus' || kind === 'fog' ? (kind === 'stratus' ? 27 : 28) + (prev >= 100 ? 100 : 0) : NaN;
  }
  return origin;
}

/** Tagessymbol trockener Tage: Nebeltag mit viel Sonne oder sonniger Tag mit Nebelstunden wird «Sonne und Nebel». */
export function dailyFogCode(code: number | null, fogHours: number, sunshineRatio: number, enabled: boolean = FOG_ENGINE_ENABLED): number | null {
  if (!enabled || code === null) return code;
  if (fogKindOfWmo(code)) return sunshineRatio >= 0.25 ? FOG_WMO['fog-sun'] : code;
  return code <= 2 && fogHours >= 3 ? FOG_WMO['fog-sun'] : code;
}

/** Taupunkt (°C) nach Magnus. */
export function dewPoint(temperature: number, humidity: number): number {
  const g = Math.log(Math.max(humidity, 1) / 100) + (17.62 * temperature) / (243.12 + temperature);
  return (243.12 * g) / (17.62 - g);
}

function km(aLat: number, aLon: number, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180, dLat = (b.lat - aLat) * rad, dLon = (b.lon - aLon) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(s));
}

export interface FogModelHint { low: number | null; mid: number | null; wind: number | null; code: number | null; mchCode: number | null }

/**
 * Live-Zustand aus Stationsmessungen, auch nachts: Bodennebel braucht Sättigung an der nächsten Tieflandstation
 * (Taupunktdifferenz ≤ 0.5 K), schwachen Wind und eine zweite Stütze (weitere gesättigte Station, gemessene Inversion
 * oder tiefe Modellbewölkung); Hochnebel braucht eine gemessene Inversion über feuchter, nicht gesättigter Grundschicht
 * und eine tiefe Modelldecke. Regen an der Station, Sonnenschein oder fehlende Messungen ergeben keine Aussage.
 */
export function diagnoseFog(input: { lat: number; lon: number; now: number; stations: LayerStation[]; daylight: boolean; sunMinutes: number | null; model: FogModelHint | null }, enabled: boolean = FOG_ENGINE_ENABLED): FogKind | null {
  if (!enabled) return null;
  const { model, sunMinutes } = input;
  if (input.daylight && (sunMinutes === null || sunMinutes >= 8)) return null;
  const fresh = input.stations
    .filter(s => input.now - s.t >= 0 && input.now - s.t <= 30 * 60_000 && finite(s.humidity) && finite(s.temperature))
    .map(s => ({ ...s, temperature: s.temperature as number, distance: km(input.lat, input.lon, s) }));
  const lowland = fresh.filter(s => s.altitude < 650 && s.distance <= 12).sort((a, b) => a.distance - b.distance);
  const base = lowland[0];
  if (!base || (base.rain ?? 0) > 0) return null;
  const inversion = fresh.some(s => s.altitude >= base.altitude + 250 && s.altitude <= 1800 && s.distance <= 45 && s.temperature >= base.temperature - 0.5);
  const hint = model ? mchFogKind(model.mchCode) ?? fogKindOfWmo(model.code) : null;
  const lowCloud = model?.low ?? null;
  const others = lowland.slice(1);
  const breaking = input.daylight && sunMinutes !== null && sunMinutes >= 1;
  if (base.temperature - dewPoint(base.temperature, base.humidity) <= 0.5 && !(model && finite(model.wind) && model.wind > 12)) {
    if (!(others.some(s => s.humidity >= 95) || inversion || hint !== null || (lowCloud ?? 0) >= 70)) return null;
    if (breaking) return 'fog-sun';
    if (hint === null && others.some(s => s.distance <= 8 && s.humidity < 90)) return 'fog-patches';
    return base.temperature <= 0 ? 'freezing-fog' : 'fog';
  }
  if (base.humidity >= 75 && inversion && (hint !== null || (lowCloud ?? 0) >= 80) && (model?.mid ?? 0) <= 40) return breaking ? 'fog-sun' : 'stratus';
  return null;
}
