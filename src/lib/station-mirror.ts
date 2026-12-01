/** Übernahme der Stationswerte aus dem Weather Hub (rein, getestet): Startpunkt und Fortschritt je Tabelle. */

export const MIRROR_PAGE = 1000;
/** Vor diesem Tag gibt es im Weather Hub keine Messwerte (älteste Reihe: Mai 2013). */
export const MIRROR_FLOOR = "2010-01-01T00:00:00.000Z";

/** So weit wird jede Runde zurückgegriffen, weil die Quelle jüngere Zeilen noch nachbessert. */
export const OVERLAP_MS = { readings: 3 * 3600_000, hourly: 48 * 3600_000, daily: 8 * 86400_000 } as const;

/** Ab wann gelesen wird: jüngste vorhandene Zeile minus Rückgriff; ohne Bestand ganz von vorn. */
export function mirrorStart(cursor: string | null, overlapMs: number): string {
  if (!cursor) return MIRROR_FLOOR;
  const at = new Date(cursor).getTime();
  return Number.isFinite(at) ? new Date(at - overlapMs).toISOString() : MIRROR_FLOOR;
}

/** Zeitfenster je Abruf: die Quelle beantwortet nur begrenzte Zeiträume je Station schnell, offene Bereiche überlasten sie. */
export const WINDOW_MS = { readings: 2 * 86400_000, hourly: 20 * 86400_000, daily: 200 * 86400_000 } as const;

/**
 * Nächster Startpunkt nach einer Seite aus dem Fenster [from, end), sortiert nach Zeit:
 * volle Seite = im Fenster bei der letzten Zeit weiterlesen (Doppel sind harmlos), sonst ab dem Fensterende.
 */
export function nextStart(from: string, end: string, pageTimes: string[], pageSize = MIRROR_PAGE): string {
  const last = pageTimes[pageTimes.length - 1];
  if (pageTimes.length < pageSize || last === undefined) return end;
  return new Date(last).getTime() > new Date(from).getTime() ? new Date(last).toISOString() : end;
}

export function windowEnd(from: string, windowMs: number): string {
  return new Date(new Date(from).getTime() + windowMs).toISOString();
}

/** Manuelle Regensummen, die es in der Quelle nicht mehr gibt, verschwinden auch hier. */
export function staleKeys(local: { station_id: string; day: string }[], source: { station_id: string; day: string }[]): { station_id: string; day: string }[] {
  const keep = new Set(source.map((row) => `${row.station_id}|${String(row.day).slice(0, 10)}`));
  return local.filter((row) => !keep.has(`${row.station_id}|${String(row.day).slice(0, 10)}`));
}

export interface LocalOverrideKey { station_id: string; day: string; origin?: string | null }
/**
 * Abgleich der manuellen Regensummen: Korrekturen aus der Redaktion bleiben unangetastet (weder überschrieben
 * noch gelöscht); aus der Quelle Verschwundenes wird nur entfernt, wenn die Quelle vollständig gelesen wurde.
 */
export function overridePlan<T extends { station_id: string; day: string }>(local: LocalOverrideKey[], source: T[], complete: boolean): { write: T[]; remove: { station_id: string; day: string }[] } {
  const key = (row: { station_id: string; day: string }) => `${row.station_id}|${String(row.day).slice(0, 10)}`;
  const locked = new Set(local.filter((row) => row.origin === "editor").map(key));
  return {
    write: source.filter((row) => !locked.has(key(row))),
    remove: complete ? staleKeys(local.filter((row) => row.origin !== "editor"), source) : [],
  };
}
