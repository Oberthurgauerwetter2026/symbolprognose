/** Auswahl der Monatschronik: nur abgeschlossene, auswertbare Monate öffnen eine Monatskarte. */
export interface ChronicleMonth {
  month: number;
  finished: boolean;
  region: { tempDev: number | null; rainRatio: number | null };
}

export function chronicleMonthSelectable(month: ChronicleMonth | undefined): boolean {
  return month?.finished === true && (month.region.tempDev !== null || month.region.rainRatio !== null);
}

/**
 * Im laufenden Jahr ist der neueste abgeschlossene Monat der Standard; in abgeschlossenen Jahren
 * die Jahresbilanz. Eine explizite Monatswahl gilt nur, wenn dieser Monat wirklich auswertbar ist.
 */
export function selectChronicleMonth(running: boolean, months: ChronicleMonth[], requested?: number | 'jahr'): number | null {
  if (requested === 'jahr') return null;
  if (requested !== undefined) {
    const picked = months.find(m => m.month === requested);
    return chronicleMonthSelectable(picked) ? requested : null;
  }
  if (!running) return null;
  return [...months].reverse().find(chronicleMonthSelectable)?.month ?? null;
}
