import { recordVisit } from '@/lib/visit-stats.functions';
import { countedPath, isNewVisit, VISIT_DAY_STORAGE, zurichDay } from '@/lib/visit-stats';

/** Ersatz, wenn der Browser nichts speichern darf: zählt dann pro geöffnetem Fenster einmal. */
let memoryDay: string | null = null;
let lastPath: string | null = null;

/** Meldet einen Seitenaufruf (best effort, wirft nie). Nur aus `useEffect` aufrufen. */
export function countPageView(pathname: string): void {
  if (typeof window === 'undefined' || !countedPath(pathname) || pathname === lastPath) return;
  lastPath = pathname;
  const today = zurichDay(new Date());
  let stored = memoryDay;
  try { stored = window.localStorage.getItem(VISIT_DAY_STORAGE) ?? memoryDay; } catch { /* Speicher gesperrt */ }
  const visit = isNewVisit(stored, today);
  if (visit) {
    memoryDay = today;
    try { window.localStorage.setItem(VISIT_DAY_STORAGE, today); } catch { /* Speicher gesperrt */ }
  }
  void recordVisit({ data: { visit } }).catch(() => {});
}
