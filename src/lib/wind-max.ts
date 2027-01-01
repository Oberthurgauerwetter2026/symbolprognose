import type { WindFrame } from './wind.functions';

const HOUR_MS = 3_600_000;

/** Current model hour plus the following hours up to now +24 h; never use later data as fallback. */
export function maximumWindFrame(frames: readonly WindFrame[], now: number): WindFrame | null {
  const start = Math.floor(now / HOUR_MS) * HOUR_MS;
  const end = now + 24 * HOUR_MS;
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
  return { t: `max24:${start}:${end}`, gust, speed, dir };
}