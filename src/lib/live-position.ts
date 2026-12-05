import { useEffect, useSyncExternalStore } from 'react';
import { HOME_LOCATION_KEY } from './home-location';
import { FIX_FRESH_MS, MIN_MOVE_M, judgeFix, validFix, type PositionFix } from './home-position';
import { distanceMeters } from './place-name';

/**
 * Gemessene Geräteposition für die Standortmarkierung auf Karten: immer die GPS-Koordinaten selbst,
 * nie ein gesuchter Ort, eine Station oder die Stelle eines Ortsnamens.
 */
export interface LiveState {
  fix: PositionFix | null;
  /** Zählt spürbare Ortswechsel; die Markierung pulsiert dann erneut. */
  moves: number;
  /** Das Gerät hat die Standortfreigabe verweigert: es wird nichts angezeigt. */
  denied: boolean;
}

export const EMPTY_LIVE: LiveState = { fix: null, moves: 0, denied: false };

/** Übernimmt eine Messung nach denselben Regeln wie die Startseite, damit der Punkt nicht mit dem GPS-Rauschen zittert. */
export function reduceLiveFix(state: LiveState, next: PositionFix, now: number): LiveState {
  const verdict = judgeFix(state.fix, next, now);
  if (verdict === 'ignore') return state;
  if (verdict === 'refine' && state.fix) {
    return { ...state, denied: false, fix: { ...state.fix, accuracy: Math.min(state.fix.accuracy, next.accuracy), at: next.at } };
  }
  const moved = !state.fix || distanceMeters(state.fix.lat, state.fix.lon, next.lat, next.lon) >= MIN_MOVE_M;
  return { fix: next, moves: state.moves + (moved ? 1 : 0), denied: false };
}

/** Eine gespeicherte Geräteposition gilt nur als Startwert, wenn sie eben erst gemessen wurde. */
export function storedLiveFix(raw: string | null, now: number): PositionFix | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    const fix = { lat: Number(value['lat']), lon: Number(value['lon']), accuracy: Number(value['accuracy']), at: Number(value['fixedAt']) };
    if (!validFix(fix) || !Number.isFinite(fix.at) || fix.at > now || now - fix.at > FIX_FRESH_MS) return null;
    return fix;
  } catch { return null; }
}

/** Anteil der Kartenbreite (Web-Mercator, 0..1 = Erdumfang), den ein Radius in Metern auf dieser Breite einnimmt. */
export function mercatorRadius(metres: number, lat: number): number {
  return metres / (40_075_016.686 * Math.cos((lat * Math.PI) / 180));
}

const WATCH_OPTIONS: PositionOptions = { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 };

let state: LiveState = EMPTY_LIVE;
const listeners = new Set<() => void>();
let users = 0;
let watchId: number | null = null;
/** Die Freigabe wurde in dieser Sitzung schon genutzt oder ausdrücklich angefordert. */
let wanted = false;

function set(next: LiveState) {
  if (next === state) return;
  state = next;
  listeners.forEach(listener => listener());
}

function stopWatch() {
  if (watchId === null) return;
  navigator.geolocation.clearWatch(watchId);
  watchId = null;
}

function startWatch() {
  if (watchId !== null || users === 0 || document.visibilityState !== 'visible' || !navigator.geolocation) return;
  watchId = navigator.geolocation.watchPosition(position => {
    const fix = { lat: position.coords.latitude, lon: position.coords.longitude, accuracy: position.coords.accuracy, at: Date.now() };
    set(reduceLiveFix(state, fix, fix.at));
  }, error => {
    // Zeitüberschreitungen sind vorübergehend; nur die verweigerte Freigabe entfernt den Punkt.
    if (error.code !== error.PERMISSION_DENIED) return;
    stopWatch();
    wanted = false;
    set({ fix: null, moves: state.moves, denied: true });
  }, WATCH_OPTIONS);
}

/** Startet die Beobachtung ohne Rückfrage: nur wenn das Gerät die Freigabe bereits erteilt hat. */
async function startIfAllowed() {
  if (wanted) { startWatch(); return; }
  try {
    const status = await navigator.permissions.query({ name: 'geolocation' });
    if (status.state === 'granted') { wanted = true; startWatch(); }
  } catch { /* Ohne Auskunft des Geräts wird nicht ungefragt gemessen. */ }
}

function onVisibility() {
  if (document.visibilityState === 'visible') void startIfAllowed();
  else stopWatch();
}

function retain(): () => void {
  if (users++ === 0) {
    if (!state.fix) {
      try {
        const stored = storedLiveFix(window.localStorage.getItem(HOME_LOCATION_KEY), Date.now());
        if (stored) set({ ...state, fix: stored });
      } catch { /* Ohne Speicher beginnt die Markierung mit der ersten Messung. */ }
    }
    document.addEventListener('visibilitychange', onVisibility);
    void startIfAllowed();
  }
  return () => {
    if (--users > 0) return;
    document.removeEventListener('visibilitychange', onVisibility);
    stopWatch();
  };
}

/** Messung der Startseite: dieselbe Position speist die Karten. */
export function publishLiveFix(fix: PositionFix) {
  wanted = true;
  set(reduceLiveFix(state, fix, Date.now()));
}

/** Die Startseite hat erfahren, dass die Freigabe fehlt. */
export function markLiveDenied() {
  wanted = false;
  stopWatch();
  set({ fix: null, moves: state.moves, denied: true });
}

/** Standortknopf: fragt die Freigabe bei Bedarf an. Liefert false, wenn das Gerät keinen Standort kennt. */
export function requestLivePosition(): boolean {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return false;
  wanted = true;
  if (state.denied) set({ ...state, denied: false });
  stopWatch();
  startWatch();
  return true;
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const snapshot = () => state;
const serverSnapshot = () => EMPTY_LIVE;
const noSubscribe = () => () => {};
const emptySnapshot = () => EMPTY_LIVE;

/** Aktuelle Geräteposition; beobachtet sie, solange eine Ansicht sie zeigt. `enabled: false` lässt alles unberührt. */
export function useLivePosition(enabled = true): LiveState {
  const value = useSyncExternalStore(enabled ? subscribe : noSubscribe, enabled ? snapshot : emptySnapshot, serverSnapshot);
  useEffect(() => (enabled ? retain() : undefined), [enabled]);
  return value;
}
