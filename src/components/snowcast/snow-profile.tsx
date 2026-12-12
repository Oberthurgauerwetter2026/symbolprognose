import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { useAnalyses } from "@/components/snowcast/section-chart";
import { interpAt, type Level } from "@/lib/snowcast";
import type { Column, SectionHour } from "@/lib/snowcast-data";
import { SC, WET_MM, dirName, fmtM, groundPhase, hash01, probeAt, smoothPath, tempRgb } from "@/lib/snowcast-view";

export type ProfileLayers = { temp: boolean; iso: boolean; wind: boolean; precip: boolean; freezing: boolean; band: boolean };
export type Cursor = { km: number; z: number | null };
type Mark = { km: number; name: string };
type Pt = [number, number];

const TOP = 4000;
const lerp = (a: number, b: number, f: number) => a + (b - a) * f;

function tAt(c: Column, z: number): number | null {
  const first = c.levels[0], last = c.levels[c.levels.length - 1];
  if (!first || !last) return null;
  return interpAt(c.levels, z, "t") ?? (z < first.z ? first.t : last.t);
}
/** Tiefste Höhe, auf der die Temperatur den Wert t0 kreuzt (für Isothermen). */
function isoHeight(levels: Level[], t0: number, ground: number): number | null {
  for (let i = 1; i < levels.length; i++) {
    const a = levels[i - 1]!, b = levels[i]!;
    if (b.z < ground) continue;
    if ((a.t - t0) * (b.t - t0) <= 0 && a.t !== b.t) return Math.max(ground, a.z + ((t0 - a.t) / (b.t - a.t)) * (b.z - a.z));
  }
  return null;
}
function windAt(levels: Level[], z: number) {
  let best: Level | null = null;
  for (const l of levels) if (!best || Math.abs(l.z - z) < Math.abs(best.z - z)) best = l;
  return best && Math.abs(best.z - z) < 400 ? best : null;
}
/** Zusammenhängende Abschnitte ohne Lücken. */
function runs<T>(vals: (T | null)[]): { i: number; v: T }[][] {
  const out: { i: number; v: T }[][] = [[]];
  vals.forEach((v, i) => { if (v == null) { if (out.at(-1)!.length) out.push([]); } else out.at(-1)!.push({ i, v }); });
  return out.filter((r) => r.length > 0);
}

export function SnowProfile({ hour, marks, terrain, layers, cursor, onCursor, fill = false }: {
  hour: SectionHour; marks: Mark[]; terrain: { km: number; z: number }[] | null; layers: ProfileLayers;
  cursor: Cursor | null; onCursor: (c: Cursor | null) => void; fill?: boolean;
}) {
  const wrap = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), field = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ w: 900, h: 468 });
  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const measure = () => { const w = Math.max(280, el.clientWidth); setSize({ w, h: fill ? Math.max(260, el.clientHeight) : Math.round(Math.max(300, Math.min(560, w * 0.52))) }); };
    const ro = new ResizeObserver(measure); ro.observe(el); measure();
    return () => ro.disconnect();
  }, [fill]);
  const an = useAnalyses(hour);
  const cols = hour.columns, last = cols.length - 1, kmMax = cols.at(-1)?.sample.km || 1;
  const W = size.w, H = size.h, small = W < 560;
  const l = small ? 38 : 52, r = 12, t = 12, b = 44;
  const pw = W - l - r, ph = H - t - b;
  const x = (km: number) => l + (km / kmMax) * pw, y = (z: number) => t + ph * (1 - Math.max(0, Math.min(z, TOP)) / TOP);
  const cx = (i: number) => x(cols[i]!.sample.km);
  const cell0 = (i: number) => (i ? (cx(i - 1) + cx(i)) / 2 : l), cell1 = (i: number) => (i < last ? (cx(i + 1) + cx(i)) / 2 : W - r);

  // Temperaturfeld: kleines Raster, weich hochskaliert (keine Blöcke)
  useEffect(() => {
    const cv = canvas.current; if (!cv || pw <= 0 || ph <= 0) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), cw = Math.round(pw * dpr), ch = Math.round(ph * dpr);
    if (cv.width !== cw) cv.width = cw;
    if (cv.height !== ch) cv.height = ch;
    const ctx = cv.getContext("2d"); if (!ctx) return;
    ctx.clearRect(0, 0, cw, ch);
    if (!layers.temp || cols.length < 2) return;
    const NX = 120, NY = 64, img = new ImageData(NX, NY);
    for (let ix = 0; ix < NX; ix++) {
      const km = (kmMax * ix) / (NX - 1);
      let i = 0; while (i < cols.length - 2 && cols[i + 1]!.sample.km < km) i++;
      const a = cols[i]!, bb = cols[i + 1]!;
      const f = bb.sample.km > a.sample.km ? Math.max(0, Math.min(1, (km - a.sample.km) / (bb.sample.km - a.sample.km))) : 0;
      for (let iy = 0; iy < NY; iy++) {
        const z = TOP * (1 - (iy + 0.5) / NY), ta = tAt(a, z), tb = tAt(bb, z);
        const tv = ta != null && tb != null ? lerp(ta, tb, f) : ta ?? tb;
        if (tv == null) continue;
        const [cr, cg, cb] = tempRgb(tv), k = (iy * NX + ix) * 4;
        img.data[k] = cr; img.data[k + 1] = cg; img.data[k + 2] = cb; img.data[k + 3] = 235;
      }
    }
    const off = field.current ?? (field.current = document.createElement("canvas"));
    off.width = NX; off.height = NY;
    off.getContext("2d")?.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    ctx.drawImage(off, 0, 0, cw, ch);
  }, [hour, cols, kmMax, pw, ph, layers.temp]);

  const line = (vals: (number | null)[]) => runs(vals).filter((s) => s.length > 1).map((s) => smoothPath(s.map(({ i, v }): Pt => [cx(i), y(v)])));
  const isos = layers.iso ? [-20, -15, -10, -5, 5, 10, 15].map((v) => {
    const segs = runs(cols.map((c) => isoHeight(c.levels, v, c.ground))).filter((s) => s.length > 1);
    const first = segs[0]?.[Math.min(1, (segs[0]?.length ?? 1) - 1)];
    return { v, paths: segs.map((s) => smoothPath(s.map(({ i, v: z }): Pt => [cx(i), y(z)]))), label: first ? { x: cx(first.i), y: y(first.v) } : null };
  }) : [];
  const freezing = line(an.map((a) => a.freezing));
  const snow = line(an.map((a) => a.snowLine));
  const hi = an.map((a, i) => a.snowHigh ?? a.snowLine ?? cols[i]!.ground), lo = an.map((a, i) => a.snowLow ?? a.snowLine ?? cols[i]!.ground);
  const band = cols.length > 1 ? `${smoothPath(cols.map((_, i): Pt => [cx(i), y(hi[i]!)]))} ${smoothPath(cols.map((_, i): Pt => [cx(i), y(lo[i]!)]).reverse(), "L")}Z` : "";

  // Gelände: feines Profil, sonst die Modellsäulen
  const profile = useMemo(() => (terrain && terrain.length > 2 ? terrain : cols.map((c) => ({ km: c.sample.km, z: c.ground }))), [terrain, cols]);
  const pScale = (profile.at(-1)?.km || kmMax) / kmMax;
  const tp = profile.map((p): Pt => [x(p.km / pScale), y(p.z)]);
  const surface = smoothPath(tp);
  const ground = `${surface} L${(W - r).toFixed(1)},${(H - b).toFixed(1)} L${l},${(H - b).toFixed(1)}Z`;
  const near = (km: number) => cols.reduce((best, c, i) => (Math.abs(c.sample.km - km) < Math.abs(cols[best]!.sample.km - km) ? i : best), 0);
  const snowCap = layers.precip ? runs(profile.map((p, k) => { const j = near(p.km / pScale), a = an[j]; return a && (cols[j]!.precip ?? 0) >= WET_MM && groundPhase(a, cols[j]!.ground) === "snow" ? tp[k]! : null; })).filter((s) => s.length > 1).map((s) => smoothPath(s.map(({ v }) => v))) : [];

  // Niederschlag: weicher Schleier und fallende Teilchen in der passenden Art
  const wet = cols.map((c) => (c.precip ?? 0) >= WET_MM);
  const cloudTop = (i: number) => Math.min(TOP - 150, Math.max(hi[i]! + 1400, cols[i]!.ground + 1800));
  const veils = layers.precip ? runs(wet.map((w, i) => (w ? i : null))).map((s) => {
    const a = s[0]!.i, z = s.at(-1)!.i;
    const topPts: Pt[] = [[cell0(a), y(cloudTop(a))], ...s.map(({ i }): Pt => [cx(i), y(cloudTop(i))]), [cell1(z), y(cloudTop(z))]];
    return `${smoothPath(topPts)} L${cell1(z).toFixed(1)},${(H - b).toFixed(1)} L${cell0(a).toFixed(1)},${(H - b).toFixed(1)}Z`;
  }) : [];
  const wetCount = wet.filter(Boolean).length;
  const perCol = wetCount ? Math.max(3, Math.min(12, Math.floor((small ? 110 : 220) / wetCount))) : 0;
  const particles: { k: string; px: number; py: number; flake: boolean; delay: number; s: number }[] = [];
  if (layers.precip) cols.forEach((c, i) => {
    if (!wet[i]) return;
    const n = Math.max(2, Math.min(perCol, Math.round(2 + (c.precip ?? 0) * 5)));
    for (let k = 0; k < n; k++) {
      const z = c.ground + 40 + hash01(i * 17 + k * 13 + 5) * (cloudTop(i) - c.ground - 40);
      const flake = z > hi[i]! ? true : z >= lo[i]! ? k % 2 === 0 : false;
      particles.push({ k: `${i}-${k}`, px: lerp(cell0(i), cell1(i), hash01(i * 31 + k * 7)), py: y(z), flake, delay: -hash01(i * 3 + k * 29) * 3.4, s: 0.8 + hash01(i * 11 + k) * 0.7 });
    }
  });

  const windStep = Math.max(1, Math.round(cols.length / (small ? 4 : 7)));
  const windCols = layers.wind ? cols.filter((_, i) => i % windStep === Math.floor(windStep / 2)) : [];
  const ticks = [1000, 2000, 3000, 4000];
  const anchor = (km: number) => (km < kmMax * 0.08 ? "start" : km > kmMax * 0.92 ? "end" : "middle");
  const lowest = an.reduce<{ i: number; z: number } | null>((m, a, i) => (a.snowLine != null && (!m || a.snowLine < m.z) ? { i, z: a.snowLine } : m), null);
  const probe = cursor ? probeAt(hour, an, Math.max(0, Math.min(kmMax, cursor.km)), cursor.z) : null;

  const move = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect(), px = e.clientX - box.left, py = e.clientY - box.top;
    if (px < l - 8 || px > W - r + 8) { onCursor(null); return; }
    onCursor({ km: Math.max(0, Math.min(1, (px - l) / pw)) * kmMax, z: Math.max(0, Math.min(1, 1 - (py - t) / ph)) * TOP });
  };
  const halo = { paintOrder: "stroke" as const, stroke: SC.ink, strokeOpacity: 0.55, strokeWidth: 3 };
  const tipLeft = probe ? x(probe.km) : 0, tipRight = tipLeft > W * 0.58;

  return (
    <div ref={wrap} className={`relative w-full select-none ${fill ? "h-full" : ""}`} style={fill ? undefined : { height: H }}>
      <canvas ref={canvas} data-x={l} data-y={t} data-w={pw} data-h={ph} className="pointer-events-none absolute" style={{ left: l, top: t, width: pw, height: ph }} aria-hidden />
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 touch-pan-y" role="img" aria-label="Vertikalschnitt mit Temperatur, Wind, Nullgradgrenze und Schneefallgrenze" fontFamily="SF Pro Text, -apple-system, system-ui, sans-serif" onPointerMove={move} onPointerDown={move} onPointerLeave={() => onCursor(null)}>
        <defs>
          <linearGradient id="sc-terrain" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={SC.terrainTop} /><stop offset="1" stopColor={SC.terrainBottom} /></linearGradient>
          <linearGradient id="sc-veil" gradientUnits="userSpaceOnUse" x1="0" y1={t} x2="0" y2={H - b}><stop offset="0" stopColor={SC.ice} stopOpacity="0" /><stop offset="0.45" stopColor={SC.ice} stopOpacity="0.2" /><stop offset="1" stopColor={SC.ice} stopOpacity="0.1" /></linearGradient>
          <linearGradient id="sc-band" gradientUnits="userSpaceOnUse" x1="0" y1={t} x2="0" y2={H - b}><stop offset="0" stopColor={SC.white} stopOpacity="0.16" /><stop offset="1" stopColor={SC.ice} stopOpacity="0.1" /></linearGradient>
          <filter id="sc-soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="7" /></filter>
          <filter id="sc-glow" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="4" /></filter>
          <clipPath id="sc-ground"><path d={ground} /></clipPath>
          <clipPath id="sc-plot"><rect x={l} y={t} width={pw} height={ph} /></clipPath>
        </defs>
        {ticks.map((z) => <g key={z}>
          <line x1={l} x2={W - r} y1={y(z)} y2={y(z)} stroke={SC.white} strokeOpacity={0.07} />
          <text x={l - 7} y={y(z) + 3.5} textAnchor="end" fontSize={10.5} fill={SC.muted}>{fmtM(z)}</text>
        </g>)}
        <text x={l - 7} y={H - b + 3.5} textAnchor="end" fontSize={9.5} fill={SC.muted} fillOpacity={0.75}>{small ? "m" : "m ü. M."}</text>
        <g clipPath="url(#sc-plot)">
          {isos.map(({ v, paths, label }) => <g key={v}>
            {paths.map((d, j) => <path key={j} d={d} fill="none" stroke={SC.white} strokeOpacity={0.2} strokeWidth={0.8} />)}
            {label && <text x={label.x} y={label.y - 4} fontSize={9.5} fill={SC.white} fillOpacity={0.62} textAnchor="middle">{v > 0 ? "+" : ""}{v}°</text>}
          </g>)}
          {veils.map((d, j) => <path key={j} d={d} fill="url(#sc-veil)" filter="url(#sc-soft)" />)}
          {layers.band && band && <path d={band} fill="url(#sc-band)" />}
          {layers.freezing && freezing.map((d, j) => <path key={j} d={d} fill="none" stroke={SC.teal} strokeWidth={1.4} strokeDasharray="6 5" strokeLinecap="round" />)}
          {snow.map((d, j) => <g key={j}>
            <path d={d} fill="none" stroke={SC.ice} strokeOpacity={0.55} strokeWidth={8} filter="url(#sc-glow)" />
            <path d={d} fill="none" stroke={SC.white} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
          </g>)}
          {particles.map((p) => <g key={p.k} transform={`translate(${p.px.toFixed(1)},${p.py.toFixed(1)})`}>
            {p.flake
              ? <circle r={1.1 * p.s + 0.4} fill={SC.white} className="sc-flake" style={{ animationDelay: `${p.delay}s` }} />
              : <line y1={-3.2 * p.s} y2={3.2 * p.s} stroke={SC.drop} strokeWidth={1.1} strokeLinecap="round" className="sc-drop" style={{ animationDelay: `${p.delay / 2}s` }} />}
          </g>)}
          {windCols.map((c) => [1000, 2000, 3000].map((z) => {
            const w = windAt(c.levels, z); if (!w || z < c.ground + 180) return null;
            const len = 9 + (Math.min(w.ws, 100) / 100) * 15;
            return <g key={`${c.sample.km}-${z}`} transform={`translate(${x(c.sample.km).toFixed(1)},${y(z).toFixed(1)})`}>
              <g transform={`rotate(${(w.wd + 180).toFixed(0)})`}><g className="sc-wind">
                <path d={`M0,${len / 2} L0,${-len / 2} M-3,${-len / 2 + 4} L0,${-len / 2} L3,${-len / 2 + 4}`} fill="none" stroke={SC.white} strokeOpacity={0.9} strokeWidth={1.1} strokeLinecap="round" strokeLinejoin="round" />
              </g></g>
              <text y={len / 2 + 12} fontSize={9.5} textAnchor="middle" fill={SC.white} fillOpacity={0.78} {...halo}>{Math.round(w.ws)}</text>
            </g>;
          }))}
        </g>
        <path d={ground} fill="url(#sc-terrain)" />
        <g clipPath="url(#sc-ground)" fill="none" stroke={SC.white}>
          {[9, 21, 36].map((dy, k) => <path key={dy} d={surface} transform={`translate(0,${dy})`} strokeOpacity={0.07 - k * 0.018} strokeWidth={1} />)}
        </g>
        <path d={surface} fill="none" stroke={SC.terrainEdge} strokeOpacity={0.75} strokeWidth={1.1} strokeLinejoin="round" />
        {snowCap.map((d, j) => <path key={j} d={d} fill="none" stroke={SC.white} strokeOpacity={0.92} strokeWidth={2.4} strokeLinecap="round" />)}
        {layers.freezing && an[last]?.freezing != null && <text x={W - r - 6} y={y(an[last]!.freezing!) - 6} textAnchor="end" fontSize={10.5} fontWeight={600} fill={SC.teal} {...halo}>0 °C</text>}
        {lowest && (() => { const label = `${fmtM(lowest.z)} m`, wd = label.length * 6.6 + 18, px = Math.min(Math.max(cx(lowest.i), l + wd / 2 + 2), W - r - wd / 2 - 2), py = Math.max(t + 24, y(lowest.z));
          return <g><rect x={px - wd / 2} y={py - 26} width={wd} height={18} rx={9} fill={SC.white} /><text x={px} y={py - 13.2} textAnchor="middle" fontSize={11} fontWeight={700} fill={SC.ink}>{label}</text></g>; })()}
        {marks.map((m) => { const c = cols[near(m.km)]!; return <g key={m.name + m.km}>
          <circle cx={x(c.sample.km)} cy={y(c.ground)} r={2.6} fill={SC.white} />
          <text x={x(m.km)} y={H - b + 17} textAnchor={anchor(m.km)} fontSize={small ? 10.5 : 11.5} fontWeight={600} fill={SC.white}>{m.name}</text>
          <text x={x(m.km)} y={H - b + 31} textAnchor={anchor(m.km)} fontSize={10} fill={SC.muted}>{fmtM(c.ground)} m{c.t2 != null ? ` · ${c.t2.toFixed(0)}°` : ""}</text>
        </g>; })}
        {probe && <g pointerEvents="none">
          <line x1={x(probe.km)} x2={x(probe.km)} y1={t} y2={H - b} stroke={SC.white} strokeOpacity={0.5} strokeDasharray="2 3" />
          <circle cx={x(probe.km)} cy={y(probe.ground)} r={4.5} fill={SC.teal} stroke={SC.ink} strokeWidth={1.5} />
          {probe.z != null && <circle cx={x(probe.km)} cy={y(probe.z)} r={4} fill={SC.white} stroke={SC.ink} strokeWidth={1.5} />}
        </g>}
      </svg>
      {probe && <div data-testid="snowcast-tooltip" className="sc-glass pointer-events-none absolute z-10 w-44 rounded-xl px-3 py-2 text-xs text-foreground" style={{ left: tipRight ? undefined : tipLeft + 12, right: tipRight ? W - tipLeft + 12 : undefined, top: Math.max(4, Math.min(H - 150, probe.z != null ? y(probe.z) - 40 : t + 8)) }}>
        <div className="text-muted-foreground">km {probe.km.toFixed(1)} · {fmtM(probe.z ?? probe.ground)} m</div>
        <div className="mt-0.5 font-display text-2xl font-semibold leading-none">{probe.t != null ? `${probe.t.toFixed(1)}°` : "–"}</div>
        <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-[11px]">
          {probe.ws != null && probe.wd != null && <><dt className="text-muted-foreground">Wind</dt><dd className="text-right">{dirName(probe.wd)} {Math.round(probe.ws)} km/h</dd></>}
          {probe.rh != null && <><dt className="text-muted-foreground">Feuchte</dt><dd className="text-right">{Math.round(probe.rh)} %</dd></>}
          {probe.snowLine != null && <><dt className="text-muted-foreground">Schneefallgrenze</dt><dd className="text-right">{fmtM(probe.snowLine)} m</dd></>}
          <dt className="text-muted-foreground">Gelände</dt><dd className="text-right">{fmtM(probe.ground)} m</dd>
          {probe.precip >= WET_MM && <><dt className="text-muted-foreground">Niederschlag</dt><dd className="text-right">{probe.precip.toFixed(1)} mm/h</dd></>}
        </dl>
      </div>}
    </div>
  );
}
