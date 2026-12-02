import { z } from 'zod';
import { OBERTHURGAU_PLACES } from '@/data/oberthurgau-places';
import { distanceKm } from './weather-overview';
import type { Webcam } from './site-content';

export const FOG_MAX_AGE = 20 * 60_000;
export const FOG_RADIUS_KM = 2;
export const fogResultSchema = z.object({
  key: z.string().max(64), status: z.enum(['sunny', 'clear', 'fog', 'cloudy', 'unknown']),
  confidence: z.number().min(0).max(1), reason: z.string().max(240),
  image_time: z.string().nullable(),
});
export type FogObservation = z.infer<typeof fogResultSchema> & { name: string; lat: number; lon: number; checked_at: string };
const normalize = (s: string) => s.toLocaleLowerCase('de-CH').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Whole place names only: never silently assign a camera to a substring or ambiguous location. */
export function webcamPosition(cam: Webcam): { lat: number; lon: number } | null {
  if (typeof cam.lat === 'number' && typeof cam.lon === 'number') return { lat: cam.lat, lon: cam.lon };
  const name = ` ${normalize(cam.name)} `;
  const matches = OBERTHURGAU_PLACES.filter(p => (p.minZoom ?? 99) <= 12 && name.includes(` ${normalize(p.name)} `));
  return matches.length === 1 && matches[0] ? { lat: matches[0].lat, lon: matches[0].lon } : null;
}

export function nearestFogObservation(rows: FogObservation[], lat: number, lon: number, now: number, station: { lat: number; lon: number } | null): FogObservation | null {
  const nearest = rows.map(row => ({ row, distance: distanceKm(lat, lon, row) })).sort((a, b) => a.distance - b.distance)[0];
  if (!nearest || nearest.distance > FOG_RADIUS_KM || (station && nearest.distance >= distanceKm(lat, lon, station))) return null;
  const row = nearest.row, imageTime = Date.parse(row.image_time ?? ''), checked = Date.parse(row.checked_at);
  // The closest camera's uncertainty must not allow a more distant camera to overrule local fog.
  if (row.status === 'unknown' || row.status === 'cloudy' || row.confidence < 0.9 || !Number.isFinite(imageTime) || !Number.isFinite(checked)
    || now < imageTime || now - imageTime > FOG_MAX_AGE || now < checked || now - checked > FOG_MAX_AGE) return null;
  return row;
}

/** Do not fetch private networks, credentials, non-HTTPS or literal IP addresses, including redirects. */
export function safeWebcamUrl(value: string): boolean {
  try {
    const u = new URL(value), host = u.hostname.toLowerCase();
    return u.protocol === 'https:' && !u.username && !u.password && (!u.port || u.port === '443')
      && /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(host) && !/^\d+(?:\.\d+)+$/.test(host)
      && !/(?:^|\.)(localhost|local|internal|test|invalid)$/.test(host)
      && !host.endsWith('.nip.io') && !host.endsWith('.sslip.io');
  } catch { return false; }
}

/** Roundshot filenames carry the actual capture time in Europe/Zurich, not the download time. */
export function roundshotImageTime(url: string): string | null {
  const m = url.match(/\/(\d{4})-(\d{2})-(\d{2})-(\d{2})-(\d{2})-(\d{2})_quarter\./);
  if (!m) return null;
  const utc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
  const parts = new Intl.DateTimeFormat('en', { timeZone: 'Europe/Zurich', timeZoneName: 'longOffset' }).formatToParts(utc);
  const offset = parts.find(p => p.type === 'timeZoneName')?.value.includes('+02') ? 2 : 1;
  return new Date(utc - offset * 3600_000).toISOString();
}