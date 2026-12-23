import { createContext, useContext, type MouseEvent } from 'react';
import type { AirHour } from '@/lib/atmosphere';
import { nearestProbe, probeText } from '@/lib/atmosphere-probe';
export type AirProbePoint = { index: number; z: number };
export const AirProbe = createContext<{ enabled: boolean; point: AirProbePoint | null; set: (p: AirProbePoint | null) => void }>({ enabled: false, point: null, set: () => {} });
/** Coordinates use the SVG matrix, so reading remains correct after in-place zoom. */
export function ProbeLayer({ xs, hours, y, height, mode, fromY, onPick, right = 925 }: { xs: number[]; hours: (AirHour | null)[]; y: (z: number, i: number) => number | null; height: number; mode: string; fromY: (y: number, i: number) => number | null; onPick?: (i: number) => void; right?: number }) {
  const probe = useContext(AirProbe);
  if (!probe.enabled || !xs.length) return null;
  const pick = (e: MouseEvent<SVGRectElement>, select = false) => {
    const svg = e.currentTarget.ownerSVGElement, matrix = svg?.getScreenCTM();
    if (!svg || !matrix) return;
    const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    const local = pt.matrixTransform(matrix.inverse()), index = nearestProbe(xs, local.x), z = fromY(local.y, index);
    if (z !== null) { probe.set({ index, z }); if (select) onPick?.(index); }
  };
  const i = Math.min(probe.point?.index ?? 0, xs.length - 1), xx = xs[i]!, yy = probe.point ? y(probe.point.z, i) : null;
  const label = probe.point ? probeText(hours[i], probe.point.z, mode) : '';
  const inX = xx >= 65 && xx <= right;
  return <g data-testid={`air-probe-${mode}`}>
    {probe.point ? <g pointerEvents="none" data-testid="air-probe-mark" data-index={i} data-height={probe.point.z}>
      {inX ? <line x1={xx} x2={xx} y1={25} y2={height} stroke="#fbbf24" strokeWidth="2" strokeDasharray="5 4" /> : null}
      {yy !== null && yy >= 25 && yy <= height ? <><line x1={65} x2={right} y1={yy} y2={yy} stroke="#fbbf24" strokeWidth="2" strokeDasharray="5 4" />{inX ? <circle cx={xx} cy={yy} r="5" fill="#fbbf24" stroke="#0f172a" /> : null}</> : null}
      <rect x="68" y="27" width={right - 72} height="28" rx="4" fill="#0f172a" opacity="0.92" />
      <text data-testid="air-probe-value" x="78" y="47" fontSize="18" fill="#fff">{label}</text>
    </g> : null}
    <rect data-testid="air-probe-hit" x="65" y="25" width={right - 65} height={height - 25} fill="transparent" tabIndex={0} role="button" aria-label={`${({temp:'Temperatur',theta:'θw',wind:'Wind',flow:'Wind · Strömung',moist:'Feuchte',low:'Untere Schichten'} as Record<string, string>)[mode] ?? mode}: Ablesepunkt setzen; Umschalt und Pfeiltasten bewegen, Escape löscht`} style={{ cursor: 'crosshair' }} onClick={e => pick(e, true)} onMouseMove={e => { if (e.buttons === 0) pick(e); }} onKeyDown={e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); probe.set(null); return; }
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); const z = fromY((height + 25) / 2, i); if (z !== null) probe.set({ index: i, z }); return; }
      if (!e.shiftKey || !e.key.startsWith('Arrow')) return;
      e.preventDefault(); e.stopPropagation();
      const index = Math.max(0, Math.min(xs.length - 1, i + (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0)));
      const z = Math.max(0, (probe.point?.z ?? fromY((height + 25) / 2, i) ?? 1500) + (e.key === 'ArrowUp' ? 100 : e.key === 'ArrowDown' ? -100 : 0));
      probe.set({ index, z }); onPick?.(index);
    }} />
  </g>;
}
