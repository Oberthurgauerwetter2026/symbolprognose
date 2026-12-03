/**
 * Offizielle MeteoSchweiz-Wettersymbole (Schlüssel 1–42, Nacht +100), Stand «Wettersymbole: Texte/Übersetzungen» 2022/2024.
 * Einzige Deutung der Nummern für Symbol, Beschriftung, Niederschlagsart und WMO-Code;
 * scripts/ingest_mch_local_forecast.py führt dieselbe WMO-Spalte.
 */
export type MchPrecip = 'rain' | 'sleet' | 'snow';
export interface MchMeaning {
  text: string;
  wmo: number;
  precip: MchPrecip | null;
  /** «schwacher» Niederschlag */
  light: boolean;
  /** Aufhellungen bzw. sonnige Abschnitte neben dem Niederschlag */
  sun: boolean;
  thunder: boolean;
}
export type MchIconKind =
  | 'clear' | 'mostly-clear' | 'partly-cloudy' | 'cloudy' | 'stratus' | 'fog'
  | 'drizzle' | 'rain' | 'sun-shower' | 'sleet' | 'snow'
  | 'thunder' | 'sun-thunder' | 'snow-thunder' | 'sun-snow-thunder';

const m = (text: string, wmo: number, precip: MchPrecip | null = null, flags = ''): MchMeaning =>
  ({ text, wmo, precip, light: flags.includes('l'), sun: flags.includes('s'), thunder: flags.includes('t') });

const TABLE: Readonly<Record<number, MchMeaning>> = {
  1: m('sonnig', 0),
  2: m('ziemlich sonnig', 1),
  3: m('teilweise sonnig', 2),
  4: m('wechselnd bewölkt', 3),
  5: m('bedeckt', 3),
  6: m('Aufhellungen, einzelne Regenschauer', 80, 'rain', 's'),
  7: m('Aufhellungen, einzelne Regen- oder Schneeschauer', 85, 'sleet', 's'),
  8: m('Aufhellungen, einzelne Schneeschauer', 85, 'snow', 's'),
  9: m('bewölkt, einige Regenschauer', 80, 'rain'),
  10: m('bewölkt, einige Regen- oder Schneeschauer', 85, 'sleet'),
  11: m('bewölkt, einige Schneeschauer', 85, 'snow'),
  12: m('Aufhellungen, leicht gewitterhaft', 95, 'rain', 'st'),
  13: m('Aufhellungen und gewitterhaft', 95, 'rain', 'st'),
  14: m('stark bewölkt, schwacher Regen', 61, 'rain', 'l'),
  15: m('stark bewölkt, schwacher Schnee oder Regen', 67, 'sleet', 'l'),
  16: m('stark bewölkt, schwacher Schnee', 71, 'snow', 'l'),
  17: m('stark bewölkt, zeitweise Regen', 63, 'rain'),
  18: m('stark bewölkt, zeitweise Schnee oder Regen', 67, 'sleet'),
  19: m('stark bewölkt, zeitweise Schnee', 73, 'snow'),
  20: m('stark bewölkt, anhaltender Regen', 65, 'rain'),
  21: m('stark bewölkt, anhaltender Regen oder Schnee', 67, 'sleet'),
  22: m('stark bewölkt, anhaltender Schnee', 75, 'snow'),
  23: m('stark bewölkt, leicht gewitterhaft', 95, 'rain', 't'),
  24: m('stark bewölkt, gewitterhaft', 95, 'rain', 't'),
  25: m('stark bewölkt, stark gewitterhaft', 95, 'rain', 't'),
  26: m('hohe Bewölkung', 1),
  27: m('Hochnebel', 2),
  28: m('Nebel', 3),
  29: m('leicht bewölkt, einzelne Regenschauer', 80, 'rain', 's'),
  30: m('leicht bewölkt, leichter Schneefall', 85, 'snow', 's'),
  31: m('teilweise sonnig, einige Schnee- oder Regenschauer', 85, 'sleet', 's'),
  32: m('teilweise sonnig, einige Regenschauer', 80, 'rain', 's'),
  33: m('bewölkt, häufige Regenschauer', 81, 'rain', 's'),
  34: m('bewölkt, häufige Schneeschauer', 86, 'snow', 's'),
  35: m('bedeckt und trocken', 3),
  36: m('teilweise sonnig, gewitterhaft', 95, 'rain', 'st'),
  37: m('teilweise sonnig, Gewitter und Schneeschauer', 95, 'snow', 'st'),
  38: m('bewölkt, Gewitter und häufige Regenschauer', 95, 'rain', 't'),
  39: m('bewölkt, Gewitter und häufige Schneeschauer', 95, 'snow', 't'),
  40: m('stark bewölkt, leicht gewitterhaft', 95, 'rain', 't'),
  41: m('bewölkt, leicht gewitterhaft', 95, 'rain', 't'),
  42: m('stark bewölkt, Gewitter und häufige Schneeschauer', 95, 'snow', 't'),
};

export const MCH_CODE_COUNT = 42;

const base = (code: number | null | undefined): number | null =>
  typeof code === 'number' && Number.isFinite(code) && code >= 1 ? (code >= 100 ? code - 100 : code) : null;

export function mchMeaning(code: number | null | undefined): MchMeaning | null {
  const b = base(code);
  return b === null ? null : TABLE[b] ?? null;
}

export const mchIsWet = (code: number | null | undefined): boolean => {
  const meaning = mchMeaning(code);
  return Boolean(meaning && (meaning.precip || meaning.thunder));
};

/** Offizieller Text; Nacht-Symbole ohne Niederschlag tragen bei MeteoSchweiz eigene Worte. */
export function mchText(code: number): string {
  const meaning = mchMeaning(code);
  if (!meaning) return 'Wetter';
  if (code >= 100) {
    const b = code - 100;
    if (b === 1) return 'klar';
    if (b === 2) return 'leicht bewölkt';
    if (b === 3) return 'zum Teil bewölkt';
  }
  return meaning.text;
}

const WARMTH: Record<MchPrecip, number> = { snow: 0, sleet: 1, rain: 2 };
/**
 * Schneefallgrenze unter der Nullgradgrenze: rund 300 m, bei kräftigem Niederschlag (Schmelz- und Verdunstungskälte)
 * rund 500 m; darunter folgt ein 200 m dickes Schneeregenband. Über `maxTemp` passen Profil und Bodenwert nicht zusammen.
 */
export const SNOW_LINE = { below: 300, heavyBelow: 500, sleetBand: 200, heavyMm: 1, maxTemp: 4.5 } as const;
export interface PhaseHint {
  /** Stundenniederschlag in mm. */
  precip?: number | null | undefined;
  /** Nullgradgrenze minus Ortshöhe in m; fehlt sie, gilt nur die Temperaturschwelle. */
  freezingMargin?: number | null | undefined;
}

/**
 * Niederschlagsart am Boden. Bis `limit` °C bleibt die Art des Modells. Darüber entscheidet nicht die Lufttemperatur
 * allein: liegt die Nullgradgrenze knapp über dem Ort, reichen Schnee oder Schneeregen auch bei Plusgraden bis zum Boden.
 * Ohne Höhenangabe wird wie bisher Regen daraus. Nie kälter als das Modellsymbol.
 */
export function surfacePrecip(model: MchPrecip, limit: number, temp: number | null | undefined, hint?: PhaseHint): MchPrecip {
  if (model === 'rain' || typeof temp !== 'number' || !Number.isFinite(temp) || temp <= limit) return model;
  const margin = hint?.freezingMargin;
  if (typeof margin !== 'number' || !Number.isFinite(margin) || temp > SNOW_LINE.maxTemp) return 'rain';
  const depth = (hint?.precip ?? 0) >= SNOW_LINE.heavyMm ? SNOW_LINE.heavyBelow : SNOW_LINE.below;
  const profile: MchPrecip = margin <= depth ? 'snow' : margin <= depth + SNOW_LINE.sleetBand ? 'sleet' : 'rain';
  return WARMTH[profile] < WARMTH[model] ? model : profile;
}

/**
 * Symbol zur Nummer. Schnee und Schneeregen bleiben bis 2 °C (Schauer, Schneeregen) bzw. 3 °C (anhaltender Schnee);
 * darüber entscheidet `surfacePrecip` mit der Nullgradgrenze, weil das Punktmodell die Art in der Höhe meldet.
 */
export function mchIconKind(code: number, isDay: boolean, temp?: number | null, hint?: PhaseHint): MchIconKind {
  const b = base(code), meaning = b === null ? null : TABLE[b];
  if (b === null || !meaning) return 'cloudy';
  if (b === 27) return 'stratus';
  if (b === 28) return 'fog';
  const t = typeof temp === 'number' && Number.isFinite(temp) ? temp : null;
  const sun = meaning.sun && isDay;
  const precip = meaning.precip && surfacePrecip(meaning.precip, meaning.precip === 'sleet' || meaning.sun ? 2 : 3, t, hint);
  if (meaning.thunder) {
    if (precip === 'snow') return sun ? 'sun-snow-thunder' : 'snow-thunder';
    return sun ? 'sun-thunder' : 'thunder';
  }
  if (precip === 'rain') return sun ? 'sun-shower' : meaning.light ? 'drizzle' : 'rain';
  if (precip) return precip;
  return b === 1 ? 'clear' : b === 2 || b === 26 ? 'mostly-clear' : b === 3 || b === 4 ? 'partly-cloudy' : 'cloudy';
}
