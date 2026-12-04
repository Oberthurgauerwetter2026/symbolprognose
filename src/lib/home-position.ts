import { distanceMeters } from './place-name';

/** Eine Messung des Geräts; `accuracy` ist der vom Gerät gemeldete Unsicherheitsradius in Metern. */
export interface PositionFix { lat: number; lon: number; accuracy: number; at: number }

/** Genaue Messung ohne alte Zwischenspeicher-Position des Geräts. */
export const HOME_POSITION_OPTIONS: PositionOptions = { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 };
/** Bis hierhin gilt eine Messung als ortsgenau. */
export const PRECISE_ACCURACY_M = 100;
/** Gröbere Messungen ersetzen eine bekannte Position nur, wenn das Gerät sicher woanders ist. */
export const USABLE_ACCURACY_M = 1500;
/** Kleinere Verschiebungen gelten als GPS-Schwankung und lassen Koordinaten und Wetterabfragen stehen. */
export const MIN_MOVE_M = 50;
/** Innerhalb dieser Strecke um die Stelle, an der der Ortsname bestimmt wurde, bleibt der Name stehen. */
export const NAME_HOLD_M = 150;
/** Danach sagt eine frühere Messung nichts mehr über den jetzigen Standort. */
export const FIX_FRESH_MS = 10 * 60_000;
export const MEASURE_WINDOW_MS = 12_000;
/** Ab dieser Genauigkeit endet die Messung vorzeitig. */
export const GOOD_ENOUGH_M = 50;
/** Unbekannte Genauigkeit früher gespeicherter Positionen. */
export const UNKNOWN_ACCURACY_M = 500;

export type FixVerdict = 'adopt' | 'refine' | 'ignore';

export function validFix(fix: PositionFix): boolean {
  return Number.isFinite(fix.lat) && Math.abs(fix.lat) <= 90 && Number.isFinite(fix.lon) && Math.abs(fix.lon) <= 180 &&
    Number.isFinite(fix.accuracy) && fix.accuracy >= 0;
}

/**
 * Entscheidet, ob eine neue Messung die geltende Position ersetzt (`adopt`), nur deren Genauigkeit bestätigt
 * (`refine`) oder verworfen wird (`ignore`). Eine ungenaue Messung verdrängt nie eine bessere, ausser das Gerät
 * liegt ausserhalb beider Unsicherheitskreise.
 */
export function judgeFix(current: PositionFix | null, next: PositionFix, now: number): FixVerdict {
  if (!validFix(next)) return 'ignore';
  if (!current) return 'adopt';
  const distance = distanceMeters(current.lat, current.lon, next.lat, next.lon);
  const stale = now - current.at > FIX_FRESH_MS;
  if (distance > next.accuracy + (stale ? 0 : current.accuracy)) return 'adopt';
  if (next.accuracy > USABLE_ACCURACY_M) return 'ignore';
  if (!stale && next.accuracy > current.accuracy * 0.8) return 'ignore';
  return distance < MIN_MOVE_M ? 'refine' : 'adopt';
}

/** Der Ortsname bleibt ohne neue Abfrage, solange das Gerät nahe der genau gemessenen Namensstelle bleibt. */
export function keepsPlaceName(anchor: PositionFix | null, next: PositionFix): boolean {
  return anchor !== null && anchor.accuracy <= PRECISE_ACCURACY_M &&
    distanceMeters(anchor.lat, anchor.lon, next.lat, next.lon) < NAME_HOLD_M;
}

export function formatAccuracy(accuracy: number): string {
  return accuracy >= 1000 ? `± ${(accuracy / 1000).toFixed(1).replace('.', ',')} km` : `± ${Math.max(1, Math.round(accuracy))} m`;
}

/** Hinweis für die Anzeige, wenn die beste Messung den Ort nicht sicher bestimmt; sonst leer. */
export function accuracyHint(accuracy: number | null): string {
  if (accuracy === null || accuracy <= PRECISE_ACCURACY_M) return '';
  return `Standort nur ungefähr bestimmt (${formatAccuracy(accuracy)}). «Genauer Standort» in den Geräteeinstellungen erlauben oder einen Ort suchen.`;
}

export interface MeasureHandlers {
  onFix: (fix: PositionFix) => void;
  /** `best` ist die genaueste Messung des Fensters; `denied` meldet eine fehlende Freigabe. */
  onEnd: (best: PositionFix | null, denied: boolean) => void;
}

/**
 * Misst kurz mit GPS und meldet jede Messung sofort, damit eine erste grobe Position angezeigt und laufend
 * verbessert werden kann. Liefert die Funktion zum Abbrechen (dann ohne `onEnd`).
 */
export function measurePosition(handlers: MeasureHandlers): () => void {
  let best: PositionFix | null = null;
  let done = false;
  let watchId: number | null = null;
  const stop = () => {
    done = true;
    window.clearTimeout(timer);
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  };
  const end = (denied: boolean) => { if (done) return; stop(); handlers.onEnd(best, denied); };
  const timer = window.setTimeout(() => end(false), MEASURE_WINDOW_MS);
  watchId = navigator.geolocation.watchPosition(position => {
    if (done) return;
    const fix = { lat: position.coords.latitude, lon: position.coords.longitude, accuracy: position.coords.accuracy, at: Date.now() };
    if (!validFix(fix)) return;
    if (!best || fix.accuracy < best.accuracy) best = fix;
    handlers.onFix(fix);
    if (fix.accuracy <= GOOD_ENOUGH_M) end(false);
  }, error => {
    // Zeitüberschreitung oder «nicht verfügbar» können vorübergehend sein: das Messfenster läuft weiter.
    if (error.code === error.PERMISSION_DENIED) end(true);
  }, HOME_POSITION_OPTIONS);
  if (done && watchId !== null) navigator.geolocation.clearWatch(watchId);
  return stop;
}
