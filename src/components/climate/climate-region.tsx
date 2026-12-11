import { REGION_HOLES } from '@/components/maps/radar-base-geo';

// Native Web-Mercator proportions, north up; the same dissolved boundary as the weather maps.
const rings = REGION_HOLES.map(r => r.flatMap(p => p[0] != null && p[1] != null ? [[p[0] * Math.PI / 180, -Math.log(Math.tan(Math.PI / 4 + p[1] * Math.PI / 360))]] : []));
const points = rings.flat();
const minX = Math.min(...points.map(p => p[0]!)), minY = Math.min(...points.map(p => p[1]!));
const width = Math.max(...points.map(p => p[0]!)) - minX, height = Math.max(...points.map(p => p[1]!)) - minY;
const scale = Math.min(224 / width, 128 / height);
const dx = (240 - width * scale) / 2, dy = (144 - height * scale) / 2;
const paths = rings.map(r => r.map((p, i) => `${i ? 'L' : 'M'}${((p[0]! - minX) * scale + dx).toFixed(2)},${((p[1]! - minY) * scale + dy).toFixed(2)}`).join('') + 'Z');

/** An annual station-value seal, deliberately not a spatially interpolated climate map. */
export function ClimateRegion({ color }: { color: string }) {
  return <svg viewBox="0 0 240 144" className="h-28 w-full sm:h-36" aria-hidden="true" focusable="false">
    {paths.map((d, i) => <path key={i} d={d} fill={color} stroke="rgba(255,255,255,0.45)" strokeWidth="0.7" strokeLinejoin="round" />)}
  </svg>;
}