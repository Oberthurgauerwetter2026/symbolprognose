import { getMoonIllumination } from 'suncalc';

export type MoonLight = { fraction: number; waxing: boolean };

/** Geocentric illumination: the phase is shared by every selected place, not a weather forecast. */
export function currentMoonLight(t: number): MoonLight {
  const { fraction, waxing } = getMoonIllumination(new Date(t));
  return { fraction, waxing };
}

/** The illuminated boundary is an ellipse on the circular disc; never invent a minimum crescent. */
export function moonBoundary({ fraction, waxing }: MoonLight): [number, number][] {
  const f = Math.max(0, Math.min(1, fraction));
  const sign = waxing ? 1 : -1;
  const steps = 128;
  const points: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const a = Math.PI * i / steps;
    points.push([sign * Math.sin(a), -Math.cos(a)]);
  }
  for (let i = steps; i >= 0; i--) {
    const a = Math.PI * i / steps;
    points.push([sign * (1 - 2 * f) * Math.sin(a), -Math.cos(a)]);
  }
  return points;
}

export function moonPhasePath(light: MoonLight, cx: number, cy: number, r: number) {
  return moonBoundary(light).map(([x, y], i) => `${i ? 'L' : 'M'} ${(cx + x * r).toFixed(3)} ${(cy + y * r).toFixed(3)}`).join(' ') + ' Z';
}

/** Fixed artwork A: outer circle minus an offset circle with pointed horns. */
export function crescentPath(cx: number, cy: number, r: number) {
  const ox = r * 0.4, oy = -r * 0.26, r2 = r * 0.9;
  const d = Math.hypot(ox, oy), ux = ox / d, uy = oy / d;
  const a = (r * r - r2 * r2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, r * r - a * a));
  const px = cx + a * ux, py = cy + a * uy;
  const p1x = px - h * uy, p1y = py + h * ux;
  const p2x = px + h * uy, p2y = py - h * ux;
  const f = (n: number) => n.toFixed(3);
  return `M ${f(p1x)} ${f(p1y)} A ${f(r)} ${f(r)} 0 1 1 ${f(p2x)} ${f(p2y)} A ${f(r2)} ${f(r2)} 0 0 0 ${f(p1x)} ${f(p1y)} Z`;
}
