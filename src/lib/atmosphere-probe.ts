import { atPressure, compass, thetaW, type AirHour } from './atmosphere';
import { airProfile, pressureAtHeight } from './convection';
import { fogLayerText, lowFogLayers } from './atmosphere-contours';
/** Probe only within the real model column, never below terrain or above available levels. */
export function probeLevel(hour: AirHour | null | undefined, z: number) {
  if (!hour) return null;
  const profile = airProfile(hour), p = pressureAtHeight(profile, z);
  return p === null ? null : atPressure(profile, p);
}
export function probeText(hour: AirHour | null | undefined, z: number, mode: string) {
  const a = probeLevel(hour, z);
  if (!a) return 'Keine Modelldaten auf dieser Höhe';
  const n = (v: number | null, unit: string) => v === null ? '–' : `${v.toFixed(1)} ${unit}`;
  const theta = thetaW(a.t, a.rh, a.p);
  const value = mode === 'theta' ? `θw ${n(theta === null ? null : theta - 273.15, '°C')}` : mode === 'wind' || mode === 'flow' ? `${n(a.ws, 'km/h')} aus ${a.wd === null ? '–' : `${compass(a.wd)} (${Math.round(a.wd)}°)`}` : mode === 'moist' || mode === 'low' ? `${n(a.rh, '%')} · Wolken ${n(a.cc ?? null, '%')}` : `T ${n(a.t, '°C')}`;
  const fog = mode === 'low' && hour ? lowFogLayers(airProfile(hour))?.find(l => z >= l.base && z <= l.top) : null;
  return `≈ ${value}${fog ? ` · im ${fogLayerText(fog)} (Modell)` : ''} · ${Math.round(z)} m · ${Math.round(a.p)} hPa`;
}
export function nearestProbe(xs: number[], x: number) {
  return xs.reduce((best, v, i) => Math.abs(v - x) < Math.abs(xs[best]! - x) ? i : best, 0);
}
