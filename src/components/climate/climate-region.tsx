import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowRight, X } from 'lucide-react';
import { LAKE_FULL, REGION_HOLES, THURGAU } from '@/components/maps/radar-base-geo';
import { OBERTHURGAU_PLACES } from '@/data/oberthurgau-places';
import { fitLabels, stationLabelBoxes, type LabelBox } from '@/lib/climate-labels';
import { fieldValue, smoothColor, type ClimateScale, type FieldPoint } from '@/lib/climate-field';

// Native Web-Mercator proportions, north up; the same dissolved boundary and whole-lake shape as the weather maps.
const W = 360, H = 310, PAD_X = 16, PAD_TOP = 24, PAD_BOTTOM = 10;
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

export interface RegionMarker { id: string; name: string; lat: number; lon: number; text: string; color: string; /** Zeilen im Stationsfenster: Messwert und Einordnung. */ lines: string[]; /** Jahresbericht vorhanden. */ report: boolean; /** Ohne (bewertbaren) Wert: grau. */ muted: boolean }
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

// Canton boundary and a few place names for orientation; both stay quiet beneath the station values.
const canton = THURGAU.features.flatMap(f => f.geometry.type === 'Polygon' ? f.geometry.coordinates : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates.flat() : [])
  .map(r => line(r.flatMap(p => p[0] != null && p[1] != null ? [[px(p[0]), py(p[1])] as const] : []))).join('');
const TOWNS = ['Romanshorn', 'Arbon', 'Bischofszell', 'Amriswil', 'Altnau', 'Erlen', 'Münsterlingen'];
const NAME_SIZE = 9, NAME_CHAR = 5.2;
const short = (name: string) => name.split('-')[0] ?? name;
const nameX = (name: string, x: number) => { const half = name.length * NAME_CHAR / 2 + 2; return Math.min(W - half, Math.max(half, x)); };
const nameBox = (n: MapName): LabelBox => ({ x: n.tx - n.name.length * NAME_CHAR / 2 - 1, y: n.y + 3.5, w: n.name.length * NAME_CHAR + 2, h: NAME_SIZE + 2 });
interface MapName { key: string; name: string; x: number; y: number; tx: number; dot: boolean }
function mapNames(markers: RegionMarker[], labels: Map<string, LabelBox>): MapName[] {
  const towns: MapName[] = TOWNS.filter(t => !markers.some(s => short(s.name) === t)).flatMap(t => {
    const p = OBERTHURGAU_PLACES.find(o => o.name === t);
    return p ? [{ key: t, name: t, x: px(p.lon), y: py(p.lat), tx: nameX(t, px(p.lon)), dot: true }] : [];
  });
  const dots = markers.map(m => ({ x: px(m.lon) - 4, y: py(m.lat) - 4, w: 8, h: 8 }));
  return fitLabels(towns.map(n => ({ item: n, box: nameBox(n) })), [...labels.values(), ...dots], { x: 0, y: 0, w: W, h: H }, 3);
}

/**
 * Region tinted by the station values spread between the stations (estimate, clipped to the real boundary); every station
 * sits on top with its own value. Without a field (too few stations) the region stays in the neutral `color`.
 * Each station is a keyboard-reachable button that opens a small window with name and value; from there the report opens.
 */
export function ClimateRegion({ label, color, field, markers, selected, onPick, expanded = false }: { label: string; color: string; field: RegionField | null; markers: RegionMarker[]; selected: string | undefined; onPick: (id: string) => void; expanded?: boolean }) {
  const [image, setImage] = useState<string | null>(null);
  useEffect(() => { setImage(field ? fieldImage(field) : null); }, [field]);
  const uid = useId();
  const [openId, setOpenId] = useState<string | null>(null);
  const open = markers.find(m => m.id === openId) ?? null;
  const box = useRef<HTMLDivElement>(null), card = useRef<HTMLDivElement>(null);
  const labels = useMemo(() => stationLabelBoxes(markers.map(m => ({ id: m.id, x: px(m.lon), y: py(m.lat), width: Math.max(short(m.name).length * 5.2, m.text.length * 7) + 12 })), { x: 2, y: 2, w: W - 4, h: H - 4 }), [markers]);
  const names = useMemo(() => mapNames(markers, labels), [markers, labels]);
  const close = (refocus: boolean) => { if (refocus && openId) box.current?.querySelector<SVGGElement>(`[data-station="${openId}"]`)?.focus(); setOpenId(null); };
  useEffect(() => {
    if (!openId) return;
    card.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
    const away = (e: PointerEvent) => { if (!(e.target instanceof Element) || (!card.current?.contains(e.target) && !e.target.closest('[data-station]'))) setOpenId(null); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [openId]);
  const ox = open ? px(open.lon) : 0, oy = open ? py(open.lat) : 0, above = oy > H * 0.5;
  return <div ref={box} className={expanded ? 'relative h-full min-h-0' : 'relative'} onKeyDown={e => { if (e.key === 'Escape' && openId) { e.stopPropagation(); close(true); } }}>
  <svg viewBox={`0 0 ${W} ${H}`} className={expanded ? 'block h-full w-full' : 'block w-full'} role="group" aria-label={label}>
    <defs>
      <linearGradient id="klima-fade-x" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stopColor="#000" /><stop offset="0.08" stopColor="#fff" /><stop offset="0.86" stopColor="#fff" /><stop offset="1" stopColor="#000" /></linearGradient>
      <linearGradient id="klima-fade-y" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#000" /><stop offset="0.14" stopColor="#fff" /><stop offset="0.9" stopColor="#fff" /><stop offset="1" stopColor="#000" /></linearGradient>
      <mask id="klima-lake-x"><rect width={W} height={H} fill="url(#klima-fade-x)" /></mask><mask id="klima-lake-y"><rect width={W} height={H} fill="url(#klima-fade-y)" /></mask>
      <mask id="klima-land"><rect width={W} height={H} fill="#fff" /><path d={lake} fill="#000" fillRule="evenodd" /></mask>
      <clipPath id="klima-region">{paths.map((d, i) => <path key={i} d={d} />)}</clipPath>
    </defs>
    {/* The lake fades out towards the frame, so the cropped shore never reads as a straight coastline. */}
    <g mask="url(#klima-lake-x)"><g mask="url(#klima-lake-y)"><path d={lake} fill="var(--map-lake-fill, #183f6b)" fillRule="evenodd" opacity="0.6" /></g></g>
    {/* Canton area and (above the region outline) its boundary, on land only: across the water it would read as a line through the lake. */}
    <g mask="url(#klima-land)"><g mask="url(#klima-lake-x)"><path d={canton} fill="rgba(255,255,255,0.05)" fillRule="evenodd" /></g></g>
    {image && <image href={image} x="0" y="0" width={COLS * CELL} height={ROWS * CELL} preserveAspectRatio="none" clipPath="url(#klima-region)" data-testid="climate-field" />}
    {paths.map((d, i) => <path key={i} d={d} fill={image ? 'none' : color} fillOpacity="0.82" stroke="rgba(11,32,56,0.55)" strokeWidth="0.8" strokeLinejoin="round" />)}
    <g mask="url(#klima-land)" pointerEvents="none"><g mask="url(#klima-lake-x)"><path d={canton} fill="none" stroke="rgba(255,255,255,0.8)" strokeWidth="0.9" strokeDasharray="4 2.5" strokeLinejoin="round" data-testid="climate-canton" /></g></g>
    <g aria-hidden="true" pointerEvents="none">{names.map(n => <g key={n.key} data-testid="climate-place">
      {n.dot && <circle cx={n.x} cy={n.y} r="1.1" fill="rgba(11,32,56,0.7)" />}
      <text x={n.tx} y={n.y + 3.5 + NAME_SIZE} textAnchor="middle" fontSize={NAME_SIZE} fontWeight="500" letterSpacing="0.2" fill="#0b2038" stroke="rgba(255,255,255,0.72)" strokeWidth="1.8" paintOrder="stroke" strokeLinejoin="round">{n.name}</text>
    </g>)}</g>
    {markers.map(m => {
      const x = px(m.lon), y = py(m.lat), b = labels.get(m.id), on = m.id === selected, active = m.id === openId;
      if (!b) return null;
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      return <g key={m.id} data-station={m.id} className="climate-station group cursor-pointer outline-hidden" role="button" tabIndex={0} aria-label={`${m.name}: ${m.muted ? 'kein Wert' : m.text}. Details anzeigen`} aria-expanded={active} aria-controls={active ? `${uid}-card` : undefined} aria-current={on ? 'true' : undefined}
        onClick={() => setOpenId(active ? null : m.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpenId(active ? null : m.id); } }}>
        <line x1={x} y1={y} x2={cx} y2={cy} stroke="var(--card-foreground)" strokeOpacity="0.5" strokeWidth="0.8" />
        <rect x={b.x} y={b.y} width={b.w} height={b.h} rx="3" fill="var(--card)" fillOpacity="0.94" stroke="var(--card-foreground)" strokeOpacity={active ? '0.8' : '0.2'} strokeWidth="0.7" data-testid="climate-station-label" />
        <rect x={b.x - 2} y={b.y - 2} width={b.w + 4} height={b.h + 4} rx="4" fill="none" stroke="var(--color-brand-gold)" strokeWidth="1.5" className="opacity-0 group-focus-visible:opacity-100" />
        <text x={cx} y={b.y + 11} textAnchor="middle" fontSize="9" fontWeight="500" fill="var(--card-foreground)">{short(m.name)}</text>
        <text x={cx} y={b.y + 25} textAnchor="middle" fontSize="12" fontWeight="650" fill={m.muted ? '#c3cbd4' : 'var(--card-foreground)'} style={{ fontVariantNumeric: 'tabular-nums' }}>{m.text}</text>
        {active && <circle cx={x} cy={y} r="6" fill="none" stroke="var(--card-foreground)" strokeWidth="1.4" />}
        <circle cx={x} cy={y} r="3" fill={m.color} stroke="var(--card)" strokeWidth="1.2" />
      </g>;
    })}
  </svg>
  {open && <div ref={card} id={`${uid}-card`} role="dialog" aria-label={open.name} data-testid="climate-callout"
    className="climate-callout absolute z-10 w-48 -translate-x-1/2 rounded-md border border-white/25 bg-card p-3 text-card-foreground shadow-xl"
    style={{ left: `${Math.min(74, Math.max(26, ox / W * 100))}%`, ...(above ? { bottom: `${(1 - (oy - 24) / H) * 100}%` } : { top: `${(oy + 9) / H * 100}%` }) }}>
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
      <p className="min-w-0 text-sm font-semibold leading-tight">{open.name}</p>
      <button type="button" aria-label="Schliessen" onClick={() => close(true)} className="-m-1 rounded-sm p-1 text-muted-foreground outline-hidden hover:text-card-foreground focus-visible:ring-2 focus-visible:ring-white/70"><X className="size-4" aria-hidden /></button>
    </div>
    {open.lines.map((l, i) => <p key={l} className={i === 0 ? 'mt-1.5 text-base font-semibold tabular-nums' : 'mt-0.5 text-xs tabular-nums text-muted-foreground'}>{l}</p>)}
    {open.report && <button type="button" onClick={() => onPick(open.id)} className="mt-2.5 flex w-full items-center justify-between gap-2 rounded-sm bg-white/10 px-2.5 py-2 text-left text-xs font-medium outline-hidden hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-white/70">Jahresbericht öffnen<ArrowRight className="size-3.5 shrink-0" aria-hidden /></button>}
  </div>}
  </div>;
}
