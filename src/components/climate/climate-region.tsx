import { LAKE_FULL, REGION_HOLES } from '@/components/maps/radar-base-geo';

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

/**
 * Region filled with the balance of the median station; every station sits on top with its own value.
 * Deliberately not an interpolated climate field. Markers are a pointer shortcut; the station table is the accessible path.
 */
export function ClimateRegion({ color, markers, selected, onPick }: { color: string; markers: RegionMarker[]; selected: string | undefined; onPick: (id: string) => void }) {
  return <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="klima-fade-x" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stopColor="#000" /><stop offset="0.08" stopColor="#fff" /><stop offset="0.86" stopColor="#fff" /><stop offset="1" stopColor="#000" /></linearGradient>
      <linearGradient id="klima-fade-y" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#000" /><stop offset="0.14" stopColor="#fff" /><stop offset="0.9" stopColor="#fff" /><stop offset="1" stopColor="#000" /></linearGradient>
      <mask id="klima-lake-x"><rect width={W} height={H} fill="url(#klima-fade-x)" /></mask><mask id="klima-lake-y"><rect width={W} height={H} fill="url(#klima-fade-y)" /></mask>
    </defs>
    {/* The lake fades out towards the frame, so the cropped shore never reads as a straight coastline. */}
    <g mask="url(#klima-lake-x)"><g mask="url(#klima-lake-y)"><path d={lake} fill="var(--map-lake-fill, #183f6b)" fillRule="evenodd" opacity="0.6" /></g></g>
    {paths.map((d, i) => <path key={i} d={d} fill={color} fillOpacity="0.82" stroke="rgba(255,255,255,0.6)" strokeWidth="0.8" strokeLinejoin="round" />)}
    {markers.map(m => {
      const x = px(m.lon), y = py(m.lat), w = m.text.length * 6.3 + 12, cx = Math.min(W - w / 2 - 1, Math.max(w / 2 + 1, x)), on = m.id === selected;
      return <g key={m.id} className="cursor-pointer" onClick={() => onPick(m.id)}>
        <title>{m.name}</title>
        <circle cx={x} cy={y} r="3.2" fill="#fff" stroke="#0b2038" strokeWidth="1.2" />
        <rect x={cx - w / 2} y={y - 23} width={w} height="17" rx="8.5" fill="#0b2038" fillOpacity="0.92" stroke={on ? '#fff' : 'rgba(255,255,255,0.25)'} strokeWidth={on ? 1.6 : 0.8} />
        <text x={cx} y={y - 10.6} textAnchor="middle" fontSize="11" fontWeight="700" fill={m.color} style={{ fontVariantNumeric: 'tabular-nums' }}>{m.text}</text>
      </g>;
    })}
  </svg>;
}
