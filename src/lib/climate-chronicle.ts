/** Ältere Einzelstationsreihen gehören nur ins Vergleichsdiagramm, nicht in Regionskarten. */
export const FIRST_REGIONAL_CLIMATE_YEAR = 2013;
export function regionalClimateYears(years: number[]): number[] {
  return years.filter(year => year >= FIRST_REGIONAL_CLIMATE_YEAR);
}
export function regionalClimateYear(year: number): number {
  return Math.max(FIRST_REGIONAL_CLIMATE_YEAR, year);
}

/** Auswahl der Monatschronik: nur abgeschlossene, auswertbare Monate öffnen eine Monatskarte. */
export interface ChronicleMonth {
  month: number;
  finished: boolean;
  region: { tempDev: number | null; rainRatio: number | null };
}

export function chronicleMonthSelectable(month: ChronicleMonth | undefined): boolean {
  return month?.finished === true && (month.region.tempDev !== null || month.region.rainRatio !== null);
}

/** Zurück vom Jahr: letzter gewählter Monat, sonst neuester auswertbarer Monat. */
export function returnChronicleMonth(months: ChronicleMonth[], remembered: number | null): number | null {
  if (remembered !== null && chronicleMonthSelectable(months.find(m => m.month === remembered))) return remembered;
  return adjacentChronicleMonth(months, null, -1);
}

/** Monatswechsler überspringt laufende/leere Monate und bleibt an den Jahresgrenzen stehen. */
export function adjacentChronicleMonth(months: ChronicleMonth[], selected: number | null, direction: -1 | 1): number | null {
  const available = months.filter(chronicleMonthSelectable).map(m => m.month).sort((a, b) => a - b);
  if (selected === null) return (direction === -1 ? available.at(-1) : available[0]) ?? null;
  return (direction === -1 ? available.filter(m => m < selected).at(-1) : available.find(m => m > selected)) ?? null;
}

/**
 * Im laufenden Jahr ist der neueste abgeschlossene, auswertbare Monat der Standard,
 * in abgeschlossenen Jahren die Jahreskarte.
 * Die ausdrückliche Jahreswahl öffnet die Jahreskarten; der feste Jahresverlauf bleibt bestehen.
 */
export function selectChronicleMonth(running: boolean, months: ChronicleMonth[], requested?: number | 'jahr'): number | null {
  if (requested === 'jahr') return null;
  if (requested !== undefined) {
    const picked = months.find(m => m.month === requested);
    if (chronicleMonthSelectable(picked)) return requested;
  }
  return running ? [...months].reverse().find(chronicleMonthSelectable)?.month ?? null : null;
}

/**
 * Jahreskarte anzeigen bei ausdrücklicher Jahreswahl, in abgeschlossenen Jahren ohne Monatswahl
 * sowie im laufenden Jahr solange noch kein Monat abgeschlossen und auswertbar ist (z. B. im Januar).
 */
export function chronicleAnnualView(running: boolean, months: ChronicleMonth[], requested?: number | 'jahr'): boolean {
  if (requested === 'jahr') return true;
  const month = selectChronicleMonth(running, months, requested);
  if (month !== null) return false;
  return !running || !months.some(chronicleMonthSelectable);
}

/**
 * Ein neues Jahr gehört erst dann in die Jahreswahl, wenn sein erster Monat abgeschlossen ist:
 * ein einzelner Januartag sagt noch nichts über das Wetterjahr aus.
 */
export function climateYearsAvailable(years: number[], lastDay: string): number[] {
  return years.filter(year => lastDay >= `${year}-01-31`);
}
