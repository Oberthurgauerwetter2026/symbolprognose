/** Tägliche Besucherzählung der Redaktion. Rein und getestet. */

export const VISIT_DAY_STORAGE = 'owt-visit-day';

export interface VisitDay { day: string; visits: number; views: number }
export interface VisitStats { today: string; days: VisitDay[]; totalVisits: number; totalViews: number; since: string | null }

/** Kalendertag in Schweizer Zeit (YYYY-MM-DD); der Tageswechsel folgt Mitternacht hier, nicht UTC. */
export function zurichDay(at: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at);
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${pick('year')}-${pick('month')}-${pick('day')}`;
}

/** Redaktion, Einbettungen, interne Vorschauen und interne Adressen zählen nicht als Besuch. */
export function countedPath(pathname: string): boolean {
  return !/^\/(admin|embed|vorschau|api|intern|_)/.test(pathname);
}

/** Ein Gerät zählt pro Tag einmal als Besucher; jeder weitere Aufruf nur als Seitenaufruf. */
export function isNewVisit(lastCountedDay: string | null, today: string): boolean {
  return lastCountedDay !== today;
}

function shiftDay(day: string, by: number): string {
  const at = new Date(`${day}T12:00:00Z`);
  at.setUTCDate(at.getUTCDate() + by);
  return at.toISOString().slice(0, 10);
}

/** Die letzten `count` Tage bis heute, älteste zuerst; Tage ohne Zählung stehen mit 0 da. */
export function lastDays(rows: VisitDay[], today: string, count: number): VisitDay[] {
  const byDay = new Map(rows.map((row) => [row.day, row]));
  return Array.from({ length: count }, (_, index) => {
    const day = shiftDay(today, index - count + 1);
    return byDay.get(day) ?? { day, visits: 0, views: 0 };
  });
}

export function sumDays(days: VisitDay[]): { visits: number; views: number } {
  return days.reduce((sum, day) => ({ visits: sum.visits + day.visits, views: sum.views + day.views }), { visits: 0, views: 0 });
}
