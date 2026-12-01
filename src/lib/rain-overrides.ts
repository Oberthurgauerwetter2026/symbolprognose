/**
 * Manuelle Tagessummen (Weather Hub `rain_daily_overrides`) auf 10-Minuten-Werte anwenden.
 * Die Werte eines Tages (Zürcher Kalendertag) werden proportional skaliert, damit ihre
 * Summe der Korrektur entspricht; ohne gemessenen Regen wird die Summe gleichmässig verteilt.
 */
import type { Sample } from "./station-sums";

export type DailyOverride = { day: string; rain_sum: number };

const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich", year: "numeric", month: "2-digit", day: "2-digit" });
export const zurichDay = (t: number) => fmt.format(new Date(t));

export function applyDailyOverrides(samples: Sample[], overrides: DailyOverride[]): Sample[] {
  if (!overrides.length) return samples;
  const target = new Map(overrides.filter((o) => Number.isFinite(o.rain_sum) && o.rain_sum >= 0).map((o) => [o.day, o.rain_sum]));
  const byDay = new Map<string, number[]>();
  samples.forEach((s, i) => {
    const d = zurichDay(s.t);
    if (!target.has(d)) return;
    (byDay.get(d) ?? byDay.set(d, []).get(d)!).push(i);
  });
  const out = samples.map((s) => ({ ...s }));
  for (const [d, idx] of byDay) {
    const want = target.get(d)!;
    const raw = idx.reduce((a, i) => a + (out[i].precip ?? 0), 0);
    for (const i of idx) {
      out[i].precip = raw > 0 ? (out[i].precip ?? 0) * (want / raw) : want / idx.length;
    }
  }
  return out;
}

export interface OverrideRow { station_id: string; day: string; rain_sum: unknown }
const overrideKey = (row: OverrideRow) => `${row.station_id}|${String(row.day).slice(0, 10)}`;
/** Je Station und Tag gilt genau eine Korrektur; eine aus der Redaktion geht der aus dem Weather Hub vor. */
export function mergeOverrides<T extends OverrideRow>(hub: T[], editor: T[]): T[] {
  const merged = new Map<string, T>();
  for (const row of hub) merged.set(overrideKey(row), row);
  for (const row of editor) merged.set(overrideKey(row), row);
  return [...merged.values()];
}

export const FIRST_CORRECTION_DAY = "2013-01-01";
export const MAX_CORRECTION_MM = 500;
/** Prüft eine Korrektur aus der Redaktion: Kalendertag bis heute, Tagessumme 0–500 mm, auf Zehntel gerundet. */
export function checkCorrection(day: string, value: number, today: string): { ok: true; value: number } | { ok: false; error: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(`${day}T12:00:00Z`))) return { ok: false, error: "Bitte ein gültiges Datum wählen." };
  if (day > today) return { ok: false, error: "Der Tag liegt in der Zukunft." };
  if (day < FIRST_CORRECTION_DAY) return { ok: false, error: "Vor 2013 gibt es keine Messwerte." };
  if (!Number.isFinite(value) || value < 0 || value > MAX_CORRECTION_MM) return { ok: false, error: `Die Tagessumme muss zwischen 0 und ${MAX_CORRECTION_MM} mm liegen.` };
  return { ok: true, value: Math.round(value * 10) / 10 };
}
