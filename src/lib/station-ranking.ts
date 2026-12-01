/** Ranglisten der Stationen für einen Zeitraum (rein, getestet): wärmste, kälteste, stärkste Böe, meister Niederschlag. */
import type { StationSum } from "./station-series";

export type RankMetric = "tempMax" | "tempMin" | "gust" | "rain";
export const RANK_METRICS: readonly RankMetric[] = ["tempMax", "tempMin", "gust", "rain"];
export type RankPeriod = "today" | "yesterday" | "month";
export const RANK_PERIODS: readonly RankPeriod[] = ["today", "yesterday", "month"];
export interface RankRow { id: string; name: string; source: "own" | "meteoswiss"; value: number; /** Balkenlänge in Prozent. */ share: number }

/** Stationen ohne Messwert fehlen; bei den Tiefstwerten steht die kälteste zuerst, sonst der grösste Wert. */
export function rankStations(stations: StationSum[], metric: RankMetric): RankRow[] {
  const rows = stations.flatMap((s) => { const value = s[metric]; return typeof value === "number" && Number.isFinite(value) ? [{ id: s.id, name: s.name, source: s.source, value }] : []; });
  const cold = metric === "tempMin";
  rows.sort((a, b) => (cold ? a.value - b.value : b.value - a.value) || a.name.localeCompare(b.name, "de"));
  const values = rows.map((r) => r.value), max = Math.max(0, ...values), min = Math.min(...values), span = Math.max(...values) - min;
  return rows.map((row) => {
    const temp = metric === "tempMax" || cold;
    const share = temp ? (span > 0 ? 15 + ((cold ? Math.max(...values) - row.value : row.value - min) / span) * 85 : 100) : max > 0 ? Math.max(4, (row.value / max) * 100) : 0;
    return { ...row, share: Math.round(share) };
  });
}
