import type { WindFrame } from './wind.functions';

const HOUR_MS = 3_600_000;

export const WIND_MAX_HOURS = [12, 24, 48, 72] as const;
export type WindMaxHours = (typeof WIND_MAX_HOURS)[number];

/** Akzeptiert die Ticker-Zeiträume und den früheren URL-Wert max=1 für 24 h. */
export function parseWindMaxHours(value: string | number | null | undefined): WindMaxHours | null {
  if (value === "1" || value === 1) return 24;
  const hours = typeof value === "number" ? value : Number(value);
  return WIND_MAX_HOURS.includes(hours as WindMaxHours) ? hours as WindMaxHours : null;
}

/** Current model hour plus the following hours up to the selected horizon; never use later data as fallback. */
export function maximumWindFrame(frames: readonly WindFrame[], now: number, hours: WindMaxHours = 24): WindFrame | null {
  const start = Math.floor(now / HOUR_MS) * HOUR_MS;
  const end = now + hours * HOUR_MS;
  const window = frames.filter((frame) => {
    const time = Date.parse(frame.t);
    return time >= start && time <= end;
  });
  if (!window.length) return null;
  const n = window[0].gust.length;
  const gust = new Array<number>(n).fill(0);
  const speed = new Array<number>(n).fill(0);
  const dir = new Array<number>(n).fill(0);
  const seen = new Array<boolean>(n).fill(false);
  for (const frame of window) {
    for (let i = 0; i < n; i++) {
      const value = frame.gust[i];
      if (!Number.isFinite(value) || value < 0) continue;
      if (!seen[i] || value > gust[i]) {
        gust[i] = value;
        speed[i] = frame.speed[i] ?? 0;
        dir[i] = frame.dir[i] ?? 0;
        seen[i] = true;
      }
    }
  }
  return { t: `max${hours}:${start}:${end}`, gust, speed, dir };
}
