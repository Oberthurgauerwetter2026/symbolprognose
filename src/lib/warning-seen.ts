/**
 * Gesehene Warnungen dieses Geräts: ohne Konto, nur im Browser gemerkt.
 * Punkt am Reiter «Karten» und Zahl an der Warnkachel zählen nur ungesehene Warnungen
 * und verschwinden, sobald die Warnkarte geöffnet wurde. Logik rein und getestet.
 */
export const WARNING_SEEN_KEY = 'owt-warnings-seen';
const EVENT = 'owt-warnings-seen';
const NONE = '[]';

/** Gespeicherte Liste lesen; Unbrauchbares gilt als «nichts gesehen». */
export function parseSeen(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  } catch { return []; }
}

/** Aktive Warnungen, die auf diesem Gerät noch nicht angesehen wurden. */
export function unseenWarnings(active: readonly string[], seen: readonly string[]): string[] {
  return active.filter(id => !seen.includes(id));
}

/** Nach dem Öffnen der Warnkarte gelten genau die aktiven Warnungen als gesehen; abgelaufene fallen heraus. */
export function seenAfterVisit(active: readonly string[]): string[] {
  return [...new Set(active)].sort();
}

export function subscribeSeen(notify: () => void): () => void {
  window.addEventListener(EVENT, notify);
  window.addEventListener('storage', notify);
  return () => { window.removeEventListener(EVENT, notify); window.removeEventListener('storage', notify); };
}

/** Rohwert als stabile Zeichenkette (für useSyncExternalStore). */
export function readSeenRaw(): string {
  try { return window.localStorage.getItem(WARNING_SEEN_KEY) ?? NONE; } catch { return NONE; }
}

/** Auf dem Server ist nichts gesehen: die Markierung erscheint und verschwindet erst mit dem Wissen des Geräts. */
export const serverSeenRaw = () => NONE;

export function markWarningsSeen(active: readonly string[]): void {
  const next = JSON.stringify(seenAfterVisit(active));
  try {
    if (window.localStorage.getItem(WARNING_SEEN_KEY) === next) return;
    window.localStorage.setItem(WARNING_SEEN_KEY, next);
  } catch { return; }
  window.dispatchEvent(new Event(EVENT));
}
