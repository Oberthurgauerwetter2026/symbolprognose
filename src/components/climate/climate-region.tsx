import { useEffect, useState } from 'react';
import { LAKE_FULL, REGION_HOLES } from '@/components/maps/radar-base-geo';
import { fieldValue, smoothColor, type ClimateScale, type FieldPoint } from '@/lib/climate-field';

// Native Web-Mercator proportions, north up; the same dissolved boundary and whole-lake shape as the weather maps.
const W = 360, H = 286, PAD_X = 26, PAD_TOP = 24, PAD_BOTTOM = 10;
const mx = (lon: number) => lon * Math.PI / 180, my = (lat: number) => -Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
const rings = REGION_HOLES.map(r => r.flatMap(p => p[0] != null && p[1] != null ? [[mx(p[0]), my(p[1])] as const] : []));
const all = rings.flat();
const minX = Math.min(...all.map(p => p[0])), minY = Math.min(...all.map(p => p[1]));
const width = Math.max(...all.map(p => p[0])) - minX, height = Math.max(...all.map(p => p[1])) - minY;
const scale = Math.min((W - 2 * PAD_X) / width, (H - PAD_TOP - PAD_BOTTOM) / height);
const dx = (W - width * scale) / 2, dy = PAD_TOP + (H - PAD_TOP - PAD_BOTTOM - height * scale) / 2;
const px = (lon: number) => (mx(lon) - minX) * scale + dx, py = (lat: number) => (my(lat) - minY) * scale + dy;
const line = (r: readonly (readonly [number, number])[]) => r.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('') + 'Z';
const paths = rings.map(r => line(r.map(p => [(p[0] - minX) * scale + dx, (p[1] - minY) * scale + dy] as const)));
const lake = LAKE_FULL.features.flatMap(f => f.geometry.type === 'Polygon' ? f.geometry.coordinates : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates.flat() : [])
  .map(r => line(r.flatMap(p => p[0] != null && p[1] != null ? [[px(p[0]), py(p[1])] as const] : []))).join('');

export interface RegionMarker { id: string; name: string; lat: number; lon: number; text: string; color: string }
export interface RegionField { scale: ClimateScale; points: FieldPoint[] }

// Coarse grid, enlarged smoothly by the browser: the field is an estimate, finer cells would only pretend precision.
const CELL = 4, COLS = Math.ceil(W / CELL), ROWS = Math.ceil(H / CELL);
const lonAt = (x: number) => ((x - dx) / scale + minX) * 180 / Math.PI, latAt = (y: number) => (2 * Math.atan(Math.exp(-((y - dy) / scale + minY))) - Math.PI / 2) * 180 / Math.PI;
function fieldImage(field: RegionField): string | null {
  const canvas = document.createElement('canvas');
  canvas.width = COLS; canvas.height = ROWS;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const img = ctx.createImageData(COLS, ROWS);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const v = fieldValue(field.points, latAt((r + 0.5) * CELL), lonAt((c + 0.5) * CELL));
    if (v === null) return null;
    const [red, green, blue] = smoothColor(field.scale, v), i = (r * COLS + c) * 4;
    img.data[i] = red; img.data[i + 1] = green; img.data[i + 2] = blue; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

/**
 * Region tinted by the station values spread between the stations (estimate, clipped to the real boundary); every station
 * sits on top with its own value. Without a field (too few stations) the region stays in the neutral `color`.
 * Each station is a keyboard-reachable button, because the overview deliberately has no separate station table.
 */
export function ClimateRegion({ label, color, field, markers, selected, onPick }: { label: string; color: string; field: RegionField | null; markers: RegionMarker[]; selected: string | undefined; onPick: (id: string) => void }) {
  const [image, setImage] = useState<string | null>(null);
  useEffect(() => { setImage(field ? fieldImage(field) : null); }, [field]);
  return <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="group" aria-label={label}>
    <defs>
      <linearGradient id="klima-fade-x" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stopColor="#000" /><stop offset="0.08" stopColor="#fff" /><stop offset="0.86" stopColor="#fff" /><stop offset="1" stopColor="#000" /></linearGradient>
      <linearGradient id="klima-fade-y" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#000" /><stop offset="0.14" stopColor="#fff" /><stop offset="0.9" stopColor="#fff" /><stop offset="1" stopColor="#000" /></linearGradient>
      <mask id="klima-lake-x"><rect width={W} height={H} fill="url(#klima-fade-x)" /></mask><mask id="klima-lake-y"><rect width={W} height={H} fill="url(#klima-fade-y)" /></mask>
      <clipPath id="klima-region">{paths.map((d, i) => <path key={i} d={d} />)}</clipPath>
    </defs>
    {/* The lake fades out towards the frame, so the cropped shore never reads as a straight coastline. */}
    <g mask="url(#klima-lake-x)"><g mask="url(#klima-lake-y)"><path d={lake} fill="var(--map-lake-fill, #183f6b)" fillRule="evenodd" opacity="0.6" /></g></g>
    {image && <image href={image} x="0" y="0" width={COLS * CELL} height={ROWS * CELL} preserveAspectRatio="none" clipPath="url(#klima-region)" data-testid="climate-field" />}
    {paths.map((d, i) => <path key={i} d={d} fill={image ? 'none' : color} fillOpacity="0.82" stroke="rgba(11,32,56,0.55)" strokeWidth="0.8" strokeLinejoin="round" />)}
    {markers.map(m => {
      const x = px(m.lon), y = py(m.lat), w = m.text.length * 6 + 8, cx = Math.min(W - w / 2 - 1, Math.max(w / 2 + 1, x)), on = m.id === selected;
      return <g key={m.id} className="group cursor-pointer outline-hidden" role="button" tabIndex={0} aria-label={`${m.name}: Jahresbericht öffnen`} aria-current={on ? 'true' : undefined}
        onClick={() => onPick(m.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(m.id); } }}>
        <title>{m.name}</title>
        <circle cx={x} cy={y} r="2.7" fill={m.color} stroke="var(--card)" strokeWidth="1" />
        <rect x={cx - w / 2 - 3} y={y - 23} width={w + 6} height="18" rx="2" fill="transparent" stroke="var(--color-brand-gold)" strokeWidth="1.4" className="opacity-0 group-focus-visible:opacity-100" />
        <text x={cx} y={y - 11} textAnchor="middle" fontSize="10.5" fontWeight="650" fill="var(--card-foreground)" stroke="var(--card)" strokeWidth="2.6" paintOrder="stroke" strokeLinejoin="round" style={{ fontVariantNumeric: 'tabular-nums' }}>{m.text}</text>
      </g>;
    })}
  </svg>;
}
