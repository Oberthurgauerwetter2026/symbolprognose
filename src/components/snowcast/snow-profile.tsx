import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { useAnalyses } from "@/components/snowcast/section-chart";
import { WindFlow, type FlowField } from "@/components/snowcast/wind-flow";
import { nearbySnowcastPlace, snowcastPeaks } from "@/lib/snowcast-places";
import { interpAt, wetBulb, type Level } from "@/lib/snowcast";
import type { Column, SectionHour } from "@/lib/snowcast-data";
import { SC, WET_MM, zoneRgba, type Phase, axisTicks, simpleTicks, dirName, dryLine, fitLabels, fmtM, groundPhase, hash01, inversionLayers, kmStep, monotonePath, phaseCss, precipParticleCount, sectionWind, probeAt, smoothPath, snowChance, tempRgb } from "@/lib/snowcast-view";

export type ProfileLayers = { temp: boolean; iso: boolean; wind: boolean; precip: boolean; freezing: boolean; band: boolean; inv: boolean; cool: boolean };
export type Cursor = { km: number; z: number | null };
type Mark = { km: number; name: string; /** Nächste winterlichere Art am Ort nach der gewählten Stunde, mit Uhrzeit. */ next?: { kind: Phase; when: string } | null };
const SHORT: Record<Phase, string> = { snow: "Schnee", sleet: "Schneeregen", freezing: "Gefr. Regen", rain: "Regen" };
type Pt = [number, number];

const lerp = (a: number, b: number, f: number) => a + (b - a) * f;
/** Standardansicht: Gelände, Schneefallgrenze, Niederschlag und dezente Windströmung; die Übergangszone steckt im weichen Verlauf der Farbflächen. */
const SIMPLE: ProfileLayers = { temp: false, iso: false, wind: true, precip: true, freezing: false, band: false, inv: false, cool: false };
const WARM = "#f2b56b", COLD = "#7fd0ff", DRYLINE = "#f0d3a8";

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
function windAt(levels: Level[], z: number, tol: number) {
  let best: Level | null = null;
  for (const l of levels) if (!best || Math.abs(l.z - z) < Math.abs(best.z - z)) best = l;
  return best && Math.abs(best.z - z) < tol ? best : null;
}
/** Zusammenhängende Abschnitte ohne Lücken. */
function runs<T>(vals: (T | null)[]): { i: number; v: T }[][] {
  const out: { i: number; v: T }[][] = [[]];
  vals.forEach((v, i) => { if (v == null) { if (out.at(-1)!.length) out.push([]); } else out.at(-1)!.push({ i, v }); });
  return out.filter((r) => r.length > 0);
}

export function SnowProfile({ hour, marks, terrain, layers: chosen, cursor, onCursor, top, fill = false, simple = false, height, analysis = false }: {
  hour: SectionHour; marks: Mark[]; terrain: { km: number; z: number }[] | null; layers: ProfileLayers;
  cursor: Cursor | null; onCursor: (c: Cursor | null) => void; /** Obere Grenze der Höhenachse in m. */ top: number; fill?: boolean; /** Vereinfachte Standardansicht. */ simple?: boolean; /** Feste Höhe in px (Handy: Grafik samt Zeitleiste passt auf den Bildschirm). */ height?: number | null; /** Clearer symbols and inward-faded wet edges, opt-in for the atmosphere analysis only. */ analysis?: boolean;
}) {
  const layers = simple ? SIMPLE : chosen;
  const wetMaskId = `sc-analysis-wet-${useId().replace(/:/g, "")}`;
  const wrap = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), field = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ w: 900, h: 468 });
  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const measure = () => { const w = Math.max(280, el.clientWidth); setSize({ w, h: fill ? Math.max(260, el.clientHeight) : height ? Math.round(height) : simple && w < 520 ? Math.round(Math.max(360, Math.min(440, w * 1.15))) : Math.round(Math.max(simple ? 300 : 320, Math.min(simple ? 560 : 580, w * (simple ? 0.52 : 0.54)))) }); };
    const ro = new ResizeObserver(measure); ro.observe(el); measure();
    return () => ro.disconnect();
  }, [fill, simple, height]);
  const an = useAnalyses(hour);
  const cols = hour.columns, last = cols.length - 1, kmMax = cols.at(-1)?.sample.km || 1;
  const W = size.w, H = size.h, small = W < 560;
  const l = small ? 38 : 52, r = 12, t = 12, b = simple ? 76 : 62;
  const pw = W - l - r, ph = H - t - b, base = H - b;
  const x = (km: number) => l + (km / kmMax) * pw, y = (z: number) => t + ph * (1 - Math.max(0, Math.min(z, top)) / top);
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
    if ((!layers.temp && !simple) || cols.length < 2) return;
    const NX = simple ? 180 : 120, NY = simple ? 90 : 64, img = new ImageData(NX, NY), ease = (v: number) => v * v * (3 - 2 * v);
    // Nässe über mehrere Stützpunkte geglättet: einzelne Schauer geben einen weichen Schein statt senkrechter Säulen
    const KERNEL = [0.08, 0.2, 0.44, 0.75, 1, 0.75, 0.44, 0.2, 0.08];
    const wetSm = cols.map((_, i) => { let sum = 0, n = 0; KERNEL.forEach((kw, d) => { const c = cols[i + d - 4]; if (c) { sum += kw * ((c.precip ?? 0) >= WET_MM ? 1 : 0); n += kw; } }); return n ? sum / n : 0; });
    for (let ix = 0; ix < NX; ix++) {
      const km = (kmMax * ix) / (NX - 1);
      let i = 0; while (i < cols.length - 2 && cols[i + 1]!.sample.km < km) i++;
      const a = cols[i]!, bb = cols[i + 1]!;
      const f = bb.sample.km > a.sample.km ? Math.max(0, Math.min(1, (km - a.sample.km) / (bb.sample.km - a.sample.km))) : 0;
      // Standardansicht: Flächen relativ zur Schneefallgrenze (eisblau darüber, warm darunter), trocken deutlich dezenter
      const a0 = an[i], a1 = an[i + 1];
      if (simple) {
        if (!a0 || !a1 || a0.snowLine == null || a1.snowLine == null) continue;
        // Übergang überall gleich breit: die gerechnete Mischzone springt zwischen Nachbarpunkten und gäbe Kanten
        const ln = lerp(a0.snowLine, a1.snowLine, ease(f));
        const wetness = lerp(wetSm[i]!, wetSm[i + 1]!, f);
        for (let iy = 0; iy < NY; iy++) {
          const [cr, cg, cb, al] = zoneRgba(top * (1 - (iy + 0.5) / NY), ln, ln, ln, wetness, top * 0.4), k = (iy * NX + ix) * 4;
          img.data[k] = cr; img.data[k + 1] = cg; img.data[k + 2] = cb; img.data[k + 3] = Math.round(al * 255);
        }
        continue;
      }
      for (let iy = 0; iy < NY; iy++) {
        const z = top * (1 - (iy + 0.5) / NY), ta = tAt(a, z), tb = tAt(bb, z);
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
  }, [hour, an, cols, kmMax, pw, ph, layers.temp, top, simple]);

  // Grenzlinien laufen monoton von Säule zu Säule (kein Überschwingen zwischen den Modellpunkten)
  const line = (vals: (number | null)[]) => runs(vals).filter((s) => s.length > 1).map((s) => monotonePath(s.map(({ i, v }): Pt => [cx(i), y(v)])));
  const isoVals = top <= 2000 ? [-10, -6, -4, -2, 2, 4, 6, 10] : [-20, -15, -10, -5, 5, 10, 15];
  const isos = layers.iso ? isoVals.map((v) => {
    const segs = runs(cols.map((c) => isoHeight(c.levels, v, c.ground))).filter((s) => s.length > 1);
    const first = segs[0]?.[Math.min(1, (segs[0]?.length ?? 1) - 1)];
    return { v, paths: segs.map((s) => monotonePath(s.map(({ i, v: z }): Pt => [cx(i), y(z)]))), label: first && first.v < top ? { x: cx(first.i), y: y(first.v) } : null };
  }) : [];
  const freezing = line(an.map((a) => a.freezing));
  const snow = line(an.map((a) => a.snowLine));
  const hi = an.map((a, i) => a.snowHigh ?? a.snowLine ?? cols[i]!.ground), lo = an.map((a, i) => a.snowLow ?? a.snowLine ?? cols[i]!.ground);
  const band = cols.length > 1 ? `${monotonePath(cols.map((_, i): Pt => [cx(i), y(hi[i]!)]))} ${monotonePath(cols.map((_, i): Pt => [cx(i), y(lo[i]!)]).reverse(), "L")}Z` : "";

  // Gelände: feines Profil, sonst die Modellsäulen
  const profile = useMemo(() => (terrain && terrain.length > 2 ? terrain : cols.map((c) => ({ km: c.sample.km, z: c.ground }))), [terrain, cols]);
  const pScale = (profile.at(-1)?.km || kmMax) / kmMax;
  const tp = profile.map((p): Pt => [x(p.km / pScale), y(p.z)]);
  const surface = smoothPath(tp);
  const peaks = useMemo(() => snowcastPeaks(cols.map((c) => c.sample)), [cols]);
  const peakLabels = peaks.map((p) => `${p.name} · ${p.elev.toLocaleString("de-CH")} m`);
  const peakWidths = peakLabels.map((label) => label.length * (small ? 5.5 : 6) + 4);
  // Drop crowded labels instead of shifting them away from their route position.
  const peakX = peaks.map((p, i) => Math.max(l, Math.min(W - r - peakWidths[i]!, x(p.km) - peakWidths[i]! / 2)));
  const visiblePeaks = peaks.filter((_, i) => !peakX.slice(0, i).some((px, j) => Math.abs(px - peakX[i]!) < Math.max(peakWidths[j]!, peakWidths[i]!) + 10));
  const ground = `${surface} L${(W - r).toFixed(1)},${base.toFixed(1)} L${l},${base.toFixed(1)}Z`;
  const near = (km: number) => cols.reduce((best, c, i) => (Math.abs(c.sample.km - km) < Math.abs(cols[best]!.sample.km - km) ? i : best), 0);

  const bearingAt = (i: number) => {
    const a = cols[Math.max(0, i - 1)]!.sample, b = cols[Math.min(last, i + 1)]!.sample;
    return Math.atan2((b.lon - a.lon) * Math.cos((a.lat + b.lat) * Math.PI / 360), b.lat - a.lat) * 180 / Math.PI;
  };

  // Niederschlag: Schleier in den Radarfarben je Art, dazu fallende Teilchen
  const wet = cols.map((c) => (c.precip ?? 0) >= WET_MM);
  const phases = cols.map((c, i) => groundPhase(an[i]!, c.ground, c.t2));
  const wetRuns = runs(wet.map((w, i) => (w ? i : null)));
  const cloudTop = (i: number) => Math.min(top * 0.96, Math.max(hi[i]! + 1400, cols[i]!.ground + 1800));
  const veils = layers.precip && !simple ? wetRuns.flatMap((s, n) => {
    const a = s[0]!.i, z = s.at(-1)!.i, mm = Math.max(...s.map(({ i }) => cols[i]!.precip ?? 0));
    const edge = (f: (i: number) => number): Pt[] => [[cell0(a), f(a)], ...s.map(({ i }): Pt => [cx(i), f(i)]), [cell1(z), f(z)]];
    const zone = (up: Pt[], down: Pt[]) => `${monotonePath(up)} ${monotonePath([...down].reverse(), "L")}Z`;
    const topE = edge((i) => y(cloudTop(i))), hiE = edge((i) => y(hi[i]!)), loE = edge((i) => y(lo[i]!)), floor: Pt[] = [[cell0(a), base], [cell1(z), base]];
    return [
      { k: `${n}s`, d: zone(topE, hiE), fill: phaseCss("snow", mm) },
      { k: `${n}m`, d: zone(hiE, loE), fill: phaseCss("sleet", mm) },
      { k: `${n}r`, d: zone(loE, floor), fill: phaseCss("rain", mm) },
    ];
  }) : [];
  // Bodenkante in der Farbe der Niederschlagsart, wo es nass ist
  const caps = layers.precip ? (["snow", "sleet", "freezing"] as const).flatMap((kind) => runs(profile.map((p, k) => { const j = near(p.km / pScale); return wet[j] && phases[j] === kind ? tp[k]! : null; }))
    .filter((s) => s.length > 1).map((s) => ({ d: smoothPath(s.map(({ v }) => v)), color: kind === "snow" ? SC.white : phaseCss(kind, 2) }))) : [];
  const particles: { k: string; px: number; py: number; flake: boolean; delay: number; s: number; o: number; drift: number }[] = [];
  if (layers.precip) cols.forEach((c, i) => {
    if (!wet[i]) return;
    const n = precipParticleCount(c.precip, cell1(i) - cell0(i));
    for (let k = 0; k < n; k++) {
      const z = c.ground + 40 + hash01(i * 17 + k * 13 + 5) * (cloudTop(i) - c.ground - 40);
      const w = windAt(c.levels, z, top <= 2000 ? 220 : 400);
      const drift = layers.wind && w ? Math.max(-8, Math.min(8, sectionWind(w.ws, w.wd, bearingAt(i)) / 5)) : 0;
      const flake = z > hi[i]! ? true : z >= lo[i]! ? k % 2 === 0 : false;
      particles.push({ drift, k: `${i}-${k}`, px: lerp(cell0(i), cell1(i), hash01(i * 31 + k * 7)), py: y(z), flake, delay: -hash01(i * 3 + k * 29) * 4.6, s: 0.65 + hash01(i * 11 + k) ** 2 * 1.3, o: 0.72 + hash01(i * 23 + k * 5) * 0.28 });
    }
  });
  const wetClip = wetRuns.map((s) => ({ x: cell0(s[0]!.i), w: cell1(s.at(-1)!.i) - cell0(s[0]!.i) }));
  // Fade only inside the existing wet extent: never put precipitation in a dry column.
  const wetEdges = wetRuns.map((s, j) => ({ ...wetClip[j]!, left: s[0]!.i > 0, right: s.at(-1)!.i < last }));

  // Niederschlagsabkühlung: Abstand zwischen der Grenze nach Lufttemperatur und der gerechneten Schneefallgrenze
  const dl = cols.map((c) => dryLine(c.levels, c.ground));
  const gap = cols.map((_, i) => (wet[i] && an[i]?.snowLine != null ? dl[i]! - an[i]!.snowLine! : 0));
  const coolMax = gap.reduce((m, g, i) => (g > (gap[m] ?? 0) ? i : m), 0);
  const showCool = layers.cool && (gap[coolMax] ?? 0) >= 80;

  // Inversionen und Kaltluftseen
  const inv = layers.inv ? cols.map((c) => inversionLayers(c.levels, c.ground, 1)) : [];
  const invRects = inv.flatMap((list, i) => list.filter((v) => v.base < top).map((v, k) => ({ k: `${i}-${k}`, x: cell0(i), w: cell1(i) - cell0(i), y: y(v.top), h: Math.max(3, y(v.base) - y(v.top)), cold: v.groundBased })));
  const strongest = (cold: boolean) => inv.reduce<{ i: number; base: number; top: number; dT: number } | null>((m, list, i) => { for (const v of list) if (v.groundBased === cold && v.dT >= 1 && v.base < top && (!m || v.dT > m.dT)) m = { i, ...v }; return m; }, null);
  const invLabel = strongest(false), lakeLabel = strongest(true);

  // Windpfeile bleiben in drei Höhen (Experte); die Strömung selbst zeichnen frei ziehende Windteilchen.
  const rows = [0.3, 0.55, 0.8].map((f) => Math.round((top * f) / 100) * 100), tol = top <= 2000 ? 220 : 400;
  const windStep = Math.max(1, Math.round(cols.length / (small ? 4 : 7)));
  const windCols = layers.wind ? cols.filter((_, i) => i % windStep === Math.floor(windStep / 2)) : [];
  // Windfeld für die Teilchen: Wind entlang der Strecke zwischen Säulen und Höhen linear, Gelände aus dem feinen Profil
  let flow: FlowField | null = null;
  if (layers.wind && cols.length > 1 && pw > 0 && ph > 0) {
    const NX = 64, NY = 40, along = new Float32Array(NX * NY), temperature = new Float32Array(NX * NY), groundY = new Float32Array(NX), slope = new Float32Array(NX);
    const us = cols.map((c, i) => { const br = bearingAt(i); return c.levels.map((lv) => sectionWind(lv.ws, lv.wd, br)); });
    const uAt = (i: number, z: number) => {
      const lv = cols[i]!.levels, u = us[i]!;
      if (!lv.length) return NaN;
      if (z <= lv[0]!.z) return u[0]!;
      for (let k = 1; k < lv.length; k++) if (z <= lv[k]!.z) { const a = lv[k - 1]!, bb = lv[k]!; return lerp(u[k - 1]!, u[k]!, bb.z > a.z ? (z - a.z) / (bb.z - a.z) : 0); }
      return u[u.length - 1]!;
    };
    let i = 0, k = 0;
    for (let ix = 0; ix < NX; ix++) {
      const km = (kmMax * ix) / (NX - 1), sx = l + (pw * ix) / (NX - 1);
      while (i < cols.length - 2 && cols[i + 1]!.sample.km < km) i++;
      while (k < tp.length - 2 && tp[k + 1]![0] < sx) k++;
      const a = cols[i]!, bb = cols[i + 1]!, f = bb.sample.km > a.sample.km ? Math.max(0, Math.min(1, (km - a.sample.km) / (bb.sample.km - a.sample.km))) : 0;
      const g0 = tp[k]!, g1 = tp[k + 1] ?? g0;
      groundY[ix] = lerp(g0[1], g1[1], g1[0] > g0[0] ? Math.max(0, Math.min(1, (sx - g0[0]) / (g1[0] - g0[0]))) : 0) - t;
      for (let iy = 0; iy < NY; iy++) {
        const z = top * (1 - iy / (NY - 1)), n = iy * NX + ix;
        along[n] = lerp(uAt(i, z), uAt(i + 1, z), f);
        const ta = tAt(a, z), tb = tAt(bb, z);
        temperature[n] = ta != null && tb != null ? lerp(ta, tb, f) : NaN;
      }
    }
    // Geglättete Neigung: die Strömung zeichnet den Bergrücken nach, nicht jede Geländezacke
    const dxp = pw / (NX - 1);
    for (let ix = 0; ix < NX; ix++) { const a = Math.max(0, ix - 3), bb = Math.min(NX - 1, ix + 3); slope[ix] = (groundY[bb]! - groundY[a]!) / ((bb - a) * dxp); }
    flow = { nx: NX, ny: NY, along, temperature, groundY, slope, mPerPx: top / ph };
  }

  // Standardansicht: Höhenmarken alle 500 m
  const ticks = simple ? simpleTicks(top) : axisTicks(top);
  const step = kmStep(kmMax), kmTicks: number[] = [];
  if (!simple) for (let k = step; k < kmMax - step * 0.35; k += step) kmTicks.push(k);
  // Ortsangaben: mittig unter dem Ort, nie über den Rand oder in den Nachbarn hinein; passt nicht alles, fällt eine Zwischenstation weg
  const places = marks.map((m) => {
    const j = near(m.km), c = cols[j]!, now = wet[j] ? phases[j]! : null, nx = simple && m.next && m.next.kind !== now ? m.next : null, kind = now ?? nx?.kind ?? null;
    const tw = c.t2 != null && c.rh2 != null ? wetBulb(c.t2, c.rh2) : null, chance = tw == null ? 0 : snowChance(tw);
    const when = nx ? (small ? nx.when.replace(" Uhr", "") : nx.when) : "";
    const lines = [m.name, `${fmtM(c.ground)} m${c.t2 != null ? ` · ${Math.round(c.t2) + 0}°` : ""}`, simple ? (kind ? SHORT[kind] : "trocken") : chance > 0 ? `Schnee ${chance} %` : "", nx ? (now ? `${SHORT[nx.kind]} ${when}` : when) : ""];
    const width = Math.max(lines[0]!.length * (small ? 7.4 : 8.4), lines[1]!.length * 5.9, lines[2]!.length * 6.3, lines[3]!.length * 5.7) + 4;
    return { m, c, kind, lines, width };
  });
  const labelX = fitLabels(places.map((p) => x(p.c.sample.km)), places.map((p) => p.width), 4, W - 4, 8);
  const lowest = an.reduce<{ i: number; z: number } | null>((m, a, i) => (a.snowLine != null && (!m || a.snowLine < m.z) ? { i, z: a.snowLine } : m), null);
  // Höchster Punkt der Grenze nur, wenn er sich klar vom tiefsten abhebt und nicht direkt daneben liegt
  const highest = an.reduce<{ i: number; z: number } | null>((m, a, i) => (a.snowLine != null && (!m || a.snowLine > m.z) ? { i, z: a.snowLine } : m), null);
  const pills = [lowest, highest && lowest && highest.z - lowest.z >= 200 && Math.abs(cx(highest.i) - cx(lowest.i)) > 90 && highest.z > cols[highest.i]!.ground + 50 ? highest : null].filter((v): v is { i: number; z: number } => v != null && v.z < top);
  const zoneAt = simple && lowest ? (lowest.i < last / 2 ? last : 0) : -1, zoneZ = zoneAt >= 0 ? an[zoneAt]?.snowLine ?? null : null;
  const probe = cursor ? probeAt(hour, an, Math.max(0, Math.min(kmMax, cursor.km)), simple ? null : cursor.z) : null;
  const probePlace = probe ? nearbySnowcastPlace(probe, marks.map((m) => ({ ...cols[near(m.km)]!.sample, name: m.name }))) : null;
  const probePeak = probe ? peaks.find((p) => Math.abs(p.km - probe.km) < 0.8) : null;
  // Finger: die Anzeige bleibt nach dem Loslassen kurz stehen, statt sofort zu verschwinden
  const hide = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(hide.current), []);

  const move = (e: PointerEvent<SVGSVGElement>) => {
    window.clearTimeout(hide.current);
    const box = e.currentTarget.getBoundingClientRect(), px = e.clientX - box.left, py = e.clientY - box.top;
    if (px < l - 8 || px > W - r + 8) { onCursor(null); return; }
    onCursor({ km: Math.max(0, Math.min(1, (px - l) / pw)) * kmMax, z: Math.max(0, Math.min(1, 1 - (py - t) / ph)) * top });
  };
  const leave = (e: PointerEvent<SVGSVGElement>) => {
    window.clearTimeout(hide.current);
    if (e.pointerType === "mouse") onCursor(null); else hide.current = window.setTimeout(() => onCursor(null), 3500);
  };
  // Tastatur: Pfeile links/rechts fahren die Strecke ab, auf/ab die Höhe; Esc blendet die Anzeige aus.
  const keyMove = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "Escape") { onCursor(null); return; }
    const dx = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0, dz = e.key === "ArrowDown" ? -1 : e.key === "ArrowUp" ? 1 : 0;
    if (!dx && !dz) return;
    e.preventDefault();
    window.clearTimeout(hide.current);
    const from = cursor ?? { km: kmMax / 2, z: top / 2 }, fine = e.shiftKey ? 0.25 : 1;
    onCursor({ km: Math.max(0, Math.min(kmMax, from.km + dx * fine * kmMax / 50)), z: Math.max(0, Math.min(top, (from.z ?? top / 2) + dz * fine * top / 40)) });
  };
  const halo = { paintOrder: "stroke" as const, stroke: SC.ink, strokeOpacity: 0.6, strokeWidth: 3 };
  const tipLeft = probe ? x(probe.km) : 0, tipRight = tipLeft > W * 0.58;

  return (
    <div ref={wrap} data-snowcast-profile className={`relative w-full select-none ${fill ? "h-full" : ""}`} style={fill ? undefined : { height: H }}>
      <canvas ref={canvas} data-x={l} data-y={t} data-w={pw} data-h={ph} className="pointer-events-none absolute" style={{ left: l, top: t, width: pw, height: ph }} aria-hidden />
      {flow && <WindFlow field={flow} left={l} top={t} width={pw} height={ph} />}
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 touch-pan-y" role="img" aria-label={`${simple ? "Höhenprofil der Strecke mit Schneefallgrenze" : "Vertikalschnitt mit Temperatur, Wind, Nullgradgrenze und Schneefallgrenze"}. Pfeiltasten zeigen die Werte entlang der Strecke.`}
        tabIndex={0} data-arrow-keys aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Escape" onKeyDown={keyMove} onBlur={() => { window.clearTimeout(hide.current); onCursor(null); }} fontFamily="SF Pro Text, -apple-system, system-ui, sans-serif" onPointerMove={move} onPointerDown={move} onPointerLeave={leave}>
        <defs>
          <linearGradient id="sc-terrain" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={SC.terrainTop} /><stop offset="1" stopColor={SC.terrainBottom} /></linearGradient>
          <linearGradient id="sc-band" gradientUnits="userSpaceOnUse" x1="0" y1={t} x2="0" y2={base}><stop offset="0" stopColor={SC.white} stopOpacity="0.16" /><stop offset="1" stopColor={SC.ice} stopOpacity="0.1" /></linearGradient>
          <filter id="sc-soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="6" /></filter>
          <filter id="sc-glow" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="4" /></filter>
          <clipPath id="sc-ground"><path d={ground} /></clipPath>
          <clipPath id="sc-plot"><rect x={l} y={t} width={pw} height={ph} /></clipPath>
          <clipPath id="sc-wet">{wetClip.map((c, j) => <rect key={j} x={c.x} y={t} width={c.w} height={ph} />)}</clipPath>
          {analysis && <>
            {wetEdges.map((c, j) => { const edge = Math.min(30, c.w / 3) / c.w; return <linearGradient key={j} id={`${wetMaskId}-${j}`}>
              <stop offset="0" stopColor="white" stopOpacity={c.left ? 0 : 1} />
              <stop offset={edge} stopColor="white" />
              <stop offset={1 - edge} stopColor="white" />
              <stop offset="1" stopColor="white" stopOpacity={c.right ? 0 : 1} />
            </linearGradient>; })}
            <mask id={wetMaskId} maskUnits="userSpaceOnUse" x={l} y={t} width={pw} height={ph} style={{ maskType: "alpha" }}>
              {wetEdges.map((c, j) => <rect key={j} x={c.x} y={t} width={c.w} height={ph} fill={`url(#${wetMaskId}-${j})`} />)}
            </mask>
          </>}
        </defs>
        {ticks.map((z) => <g key={z}>
          <line x1={l} x2={W - r} y1={y(z)} y2={y(z)} stroke={SC.white} strokeOpacity={0.07} />
          <text x={l - 7} y={y(z) + 3.5} textAnchor="end" fontSize={10.5} fill={SC.muted}>{fmtM(z)}</text>
        </g>)}
        <text x={l - 7} y={base + 3.5} textAnchor="end" fontSize={9.5} fill={SC.muted} fillOpacity={0.75}>{small ? "m" : "m ü. M."}</text>
        <g clipPath="url(#sc-plot)">
          {invRects.map((v) => <rect key={v.k} x={v.x} y={v.y} width={v.w} height={v.h} fill={v.cold ? COLD : WARM} fillOpacity={v.cold ? 0.28 : 0.17} filter="url(#sc-soft)" />)}
          {isos.map(({ v, paths, label }) => <g key={v}>
            {paths.map((d, j) => <path key={j} d={d} fill="none" stroke={SC.white} strokeOpacity={0.24} strokeWidth={0.8} />)}
            {label && <text x={label.x} y={label.y - 4} fontSize={11} fontWeight={600} fill={SC.white} fillOpacity={0.85} textAnchor="middle" {...halo}>{v > 0 ? "+" : ""}{v}°</text>}
          </g>)}
          <g mask={analysis ? `url(#${wetMaskId})` : undefined}><g filter="url(#sc-soft)">{veils.map((v) => <path key={v.k} d={v.d} fill={v.fill} fillOpacity={analysis ? 0.42 : 0.3} />)}</g></g>
          {layers.band && band && <path d={band} fill="url(#sc-band)" />}
          {analysis && layers.band && <g data-testid="snow-phase-boundaries" fill="none" stroke={SC.white} strokeWidth={1.2} strokeOpacity={0.7} strokeDasharray="3 4">
            {[...line(an.map(a => a.snowHigh)), ...line(an.map(a => a.snowLow))].map((d, j) => <path key={j} d={d} />)}
          </g>}
          {layers.freezing && freezing.map((d, j) => <g key={j}>
            {analysis && <path d={d} fill="none" stroke={SC.ink} strokeWidth={4.2} strokeOpacity={0.7} strokeDasharray="6 5" />}
            <path d={d} fill="none" stroke={SC.teal} strokeWidth={analysis ? 2 : 1.4} strokeDasharray="6 5" strokeLinecap="round" />
          </g>)}
          {showCool && <g clipPath="url(#sc-wet)">
            {line(dl).map((d, j) => <path key={j} d={d} fill="none" stroke={DRYLINE} strokeOpacity={0.8} strokeWidth={1.1} strokeDasharray="1.5 4" strokeLinecap="round" />)}
            {cols.map((_, i) => (gap[i]! >= 80 && i !== coolMax && i % 2 === coolMax % 2 ? <path key={i} d={`M${cx(i).toFixed(1)},${(y(dl[i]!) + 3).toFixed(1)} V${(y(an[i]!.snowLine!) - 5).toFixed(1)} m-2.6,-3.4 l2.6,3.4 l2.6,-3.4`} fill="none" stroke={DRYLINE} strokeOpacity={0.45} strokeWidth={1} strokeLinecap="round" strokeLinejoin="round" /> : null))}
          </g>}
          {/* Ohne Niederschlag ist es nur die mögliche Schneefallgrenze: gestrichelt; wo es nass ist, leuchtend durchgezogen */}
          {snow.map((d, j) => <path key={`p${j}`} d={d} fill="none" stroke={SC.white} strokeOpacity={simple ? 0.9 : 0.75} strokeWidth={simple ? 2.2 : 1.6} strokeDasharray="7 6" strokeLinecap="round" />)}
          <g clipPath="url(#sc-wet)" mask={analysis ? `url(#${wetMaskId})` : undefined}>{snow.map((d, j) => <g key={j}>
            <path d={d} fill="none" stroke={SC.ice} strokeOpacity={0.6} strokeWidth={9} filter="url(#sc-glow)" />
            {analysis && <path d={d} fill="none" stroke={SC.ink} strokeOpacity={0.65} strokeWidth={5.5} />}
            <path d={d} fill="none" stroke={SC.white} strokeWidth={simple ? 3.6 : analysis ? 3.2 : 2.8} strokeLinecap="round" strokeLinejoin="round" />
          </g>)}</g>
          {/* Teilchen nur an Stützpunkten mit gerechnetem Niederschlag; Grösse, Deckkraft und Tempo streuen für Tiefe */}
          <g data-testid={analysis ? "snow-analysis-particles" : undefined} mask={analysis ? `url(#${wetMaskId})` : undefined}>
          {particles.map((p) => <g key={p.k} transform={`translate(${p.px.toFixed(1)},${p.py.toFixed(1)})`} opacity={p.o.toFixed(2)} style={{ "--sc-drift": `${p.drift}px` } as CSSProperties}>
            {analysis ? p.flake
              ? <g className="sc-flake" style={{ animationDelay: `${p.delay}s`, animationDuration: `${(5.2 - p.s * 1.5).toFixed(2)}s` }}>
                <path d="M0,-3.4 V3.4 M-2.94,-1.7 L2.94,1.7 M-2.94,1.7 L2.94,-1.7" transform={`scale(${(0.9 + p.s * 0.25).toFixed(2)})`} stroke={SC.white} strokeWidth={1.2} strokeLinecap="round" style={{ filter: `drop-shadow(0 1px 1px ${SC.ink})` }} />
              </g>
              : <g className="sc-drop" style={{ animationDelay: `${p.delay / 2}s`, animationDuration: `${(2.3 - p.s * 0.5).toFixed(2)}s` }}>
                <path d="M0,-4.2 C-0.9,-2.3 -2.1,-0.6 -2.1,1 A2.1,2.1 0 0 0 2.1,1 C2.1,-0.6 0.9,-2.3 0,-4.2Z" transform={`rotate(9) scale(${(0.9 + p.s * 0.25).toFixed(2)})`} fill={SC.drop} stroke={SC.ink} strokeWidth={0.65} />
              </g>
              : p.flake
              ? <circle r={1.4 * p.s + 0.45} fill={SC.white} stroke={SC.ice} strokeWidth={0.3} className="sc-flake" style={{ animationDelay: `${p.delay}s`, animationDuration: `${(5.2 - p.s * 1.5).toFixed(2)}s` }} />
              : <g transform="rotate(9)"><line y1={-3.4 * p.s - 1} y2={3.4 * p.s + 1} stroke={SC.drop} strokeWidth={0.95 + p.s * 0.55} strokeLinecap="round" className="sc-drop" style={{ animationDelay: `${p.delay / 2}s`, animationDuration: `${(2.3 - p.s * 0.5).toFixed(2)}s` }} /></g>}
          </g>)}
          </g>
          {!simple && windCols.map((c) => rows.map((z) => {
            const w = windAt(c.levels, z, tol); if (!w || z < c.ground + 180) return null;
            const len = 11 + (Math.min(w.ws, 100) / 100) * 15, arrow = `M0,${len / 2} L0,${-len / 2} M-3.4,${-len / 2 + 4.6} L0,${-len / 2} L3.4,${-len / 2 + 4.6}`;
            return <g key={`${c.sample.km}-${z}`} transform={`translate(${x(c.sample.km).toFixed(1)},${y(z).toFixed(1)})`}>
              <g transform={`rotate(${(w.wd + 180).toFixed(0)})`}><g className="sc-wind">
                <path d={arrow} fill="none" stroke={SC.ink} strokeOpacity={0.5} strokeWidth={3.6} strokeLinecap="round" strokeLinejoin="round" />
                <path d={arrow} fill="none" stroke={SC.white} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
              </g></g>
              <text y={len / 2 + 13} fontSize={11} fontWeight={600} textAnchor="middle" fill={SC.white} {...halo}>{Math.round(w.ws)}</text>
            </g>;
          }))}
        </g>
        {/* Gelände mit leichter Tiefe: heller Rücken dahinter, Schraffur und Lichtkante */}
        <path d={ground} transform="translate(7,-5)" fill={SC.terrainTop} fillOpacity={0.32} clipPath="url(#sc-plot)" />
        <path d={ground} fill="url(#sc-terrain)" />
        <g clipPath="url(#sc-ground)" fill="none" stroke={SC.white}>
          {[9, 21, 36].map((dy, k) => <path key={dy} d={surface} transform={`translate(0,${dy})`} strokeOpacity={0.07 - k * 0.018} strokeWidth={1} />)}
          <path d={surface} transform="translate(0,2.5)" stroke={SC.ink} strokeOpacity={0.5} strokeWidth={4} />
        </g>
        <path d={surface} fill="none" stroke={SC.terrainEdge} strokeOpacity={0.85} strokeWidth={1.2} strokeLinejoin="round" />
        {caps.map((c, j) => <path key={j} d={c.d} fill="none" stroke={c.color} strokeOpacity={0.95} strokeWidth={2.6} strokeLinecap="round" />)}
        {visiblePeaks.map((p) => {
          const i = peaks.indexOf(p), px = x(p.km), terrainPoint = tp.reduce((best, pt) => Math.abs(pt[0] - px) < Math.abs(best[0] - px) ? pt : best, tp[0] ?? [px, base]);
          const py = Math.min(base - 8, terrainPoint[1] + 30);
          const labelCenter = peakX[i]! + peakWidths[i]! / 2;
          return <g key={p.name} data-testid="snowcast-peak" pointerEvents="none">
            <line x1={px} x2={labelCenter} y1={terrainPoint[1] + 2} y2={py - 11} stroke={SC.muted} strokeOpacity={0.5} strokeWidth={0.8} />
            <text x={labelCenter} y={py} textAnchor="middle" fontSize={small ? 9.5 : 10.5} fill={SC.muted} {...halo}>{peakLabels[i]}</text>
          </g>;
        })}
        {invLabel && <text x={Math.min(Math.max(cx(invLabel.i), l + 60), W - r - 60)} y={y(invLabel.top) - 5} textAnchor="middle" fontSize={10.5} fontWeight={600} fill={WARM} {...halo}>Inversion +{invLabel.dT.toFixed(1)}°</text>}
        {lakeLabel && <text x={Math.min(Math.max(cx(lakeLabel.i), l + 60), W - r - 60)} y={y(lakeLabel.top) - 5} textAnchor="middle" fontSize={10.5} fontWeight={600} fill={COLD} {...halo}>Kaltluftsee</text>}
        {showCool && <text x={Math.min(Math.max(cx(coolMax) + 8, l + 4), W - r - 120)} y={(y(dl[coolMax]!) + y(an[coolMax]!.snowLine!)) / 2 + 3.5} fontSize={10.5} fontWeight={600} fill={DRYLINE} {...halo}>−{fmtM(gap[coolMax]!)} m Abkühlung</text>}
        {zoneZ != null && zoneZ < top * 0.94 && (() => { const right = zoneAt > 0, px = right ? W - r - 8 : l + 8, py = y(zoneZ), anchor = right ? "end" as const : "start" as const;
          return <g fontSize={small ? 11 : 12.5} fontWeight={600} textAnchor={anchor}>
            {py - t > 24 && <text x={px} y={py - 9} fill={SC.white} {...halo}>Schnee</text>}
            {zoneZ > cols[zoneAt]!.ground + top * 0.09 && <text x={px} y={py + 18} fill={SC.drop} {...halo}>Regen</text>}
          </g>; })()}
        {kmTicks.map((k) => <g key={k}>
          <line x1={x(k)} x2={x(k)} y1={base - 4} y2={base} stroke={SC.muted} strokeOpacity={0.7} />
          <text x={x(k)} y={base - 7} textAnchor="middle" fontSize={9.5} fill={SC.muted} fillOpacity={0.85}>{k} km</text>
        </g>)}
        {layers.freezing && an[last]?.freezing != null && an[last]!.freezing! < top && <text x={W - r - 6} y={y(an[last]!.freezing!) - 6} textAnchor="end" fontSize={11} fontWeight={600} fill={SC.teal} {...halo}>0 °C</text>}
        {pills.map((pl) => { const label = `${fmtM(pl.z)} m`, wd = label.length * 6.6 + 18, px = Math.min(Math.max(cx(pl.i), l + wd / 2 + 2), W - r - wd / 2 - 2), py = Math.max(t + 24, y(pl.z));
          return <g key={pl.i}><rect x={px - wd / 2} y={py - 26} width={wd} height={18} rx={4} fill={SC.white} /><text x={px} y={py - 13.2} textAnchor="middle" fontSize={11} fontWeight={700} fill={SC.ink}>{label}</text></g>; })}
        {places.map((p, mi) => { const lx = labelX[mi]; return <g key={p.m.name + p.m.km}>
          <circle cx={x(p.c.sample.km)} cy={y(p.c.ground)} r={3} fill={SC.white} stroke={SC.ink} strokeWidth={1} />
          {lx != null && <g data-testid="snowcast-place">
            <text x={lx} y={base + 19} fontSize={small ? 12 : 13.5} fontWeight={700} fill={SC.white}>{p.lines[0]}</text>
            <text x={lx} y={base + 34} fontSize={10.5} fill={SC.muted}>{p.lines[1]}</text>
            {/* Standardansicht: Niederschlagsart am Ort zur gewählten Stunde; Späteres immer mit Uhrzeit */}
            {p.lines[2] && <text x={lx} y={base + (simple ? 49 : 48)} fontSize={simple ? 11 : 10.5} fontWeight={600} fill={simple ? (p.kind ? phaseCss(p.kind, 0.3) : SC.muted) : phaseCss("snow", 0.1)}>{p.lines[2]}</text>}
            {p.lines[3] && <text x={lx} y={base + 63} fontSize={10.5} fill={SC.muted}>{p.lines[3]}</text>}
          </g>}
        </g>; })}
        {probe && <g pointerEvents="none">
          <line x1={x(probe.km)} x2={x(probe.km)} y1={t} y2={base} stroke={SC.white} strokeOpacity={0.5} strokeDasharray="2 3" />
          <circle cx={x(probe.km)} cy={y(probe.ground)} r={4.5} fill={SC.teal} stroke={SC.ink} strokeWidth={1.5} />
          {probe.z != null && <circle cx={x(probe.km)} cy={y(probe.z)} r={4} fill={SC.white} stroke={SC.ink} strokeWidth={1.5} />}
        </g>}
      </svg>
      {/* Standardansicht: schmale Anzeige am oberen Rand, fährt waagrecht mit und liegt nie unter dem Finger */}
      {probe && simple && (() => { const j = near(probe.km), kind = wet[j] ? phases[j]! : null, tw = 168;
        return <div data-testid="snowcast-tooltip" className="sc-glass sc-tip pointer-events-none absolute z-10 rounded-md px-2.5 py-1.5 text-[11px] leading-tight text-foreground" style={{ width: tw, top: 2, left: Math.max(2, Math.min(W - tw - (fill ? 2 : 46), tipLeft - tw / 2)) }}>
          {probePeak ? <div className="mb-0.5 font-semibold">{probePeak.name} · {probePeak.elev.toLocaleString("de-CH")} m</div> : probePlace && <div className="mb-0.5 font-semibold">Bei {probePlace}</div>}
          <div className="flex items-baseline justify-between gap-2"><span className="text-muted-foreground">{probePeak ? "Am Boden" : `${fmtM(probe.ground)} m`}</span><span className="font-display text-sm font-semibold tabular-nums">{probe.t != null ? `${Math.round(probe.t) + 0}°` : "–"}</span></div>
          <div className="mt-0.5 flex items-baseline justify-between gap-2"><span className="text-muted-foreground">Schneefallgrenze</span><span className="font-semibold tabular-nums">{probe.snowLine != null ? `${fmtM(probe.snowLine)} m` : "–"}</span></div>
          <div className="mt-0.5 font-semibold" style={{ color: kind ? phaseCss(kind, 0.3) : SC.muted }}>{kind ? `${SHORT[kind]} · ${probe.precip.toFixed(1)} mm/h` : "trocken"}</div>
        </div>; })()}
      {probe && !simple && <div data-testid="snowcast-tooltip" className="sc-glass sc-tip pointer-events-none absolute z-10 w-48 rounded-md px-3 py-2 text-xs text-foreground" style={{ left: tipRight ? undefined : tipLeft + 12, right: tipRight ? W - tipLeft + 12 : undefined, top: Math.max(4, Math.min(H - 176, probe.z != null ? y(probe.z) - 40 : t + 8)) }}>
        {probePeak ? <div className="font-semibold">{probePeak.name} · {probePeak.elev.toLocaleString("de-CH")} m</div> : probePlace && <div className="font-semibold">Bei {probePlace}</div>}
        <div className="text-muted-foreground">{fmtM(probe.z ?? probe.ground)} m</div>
        <div className="mt-0.5 font-display text-2xl font-semibold leading-none">{probe.t != null ? `${probe.t.toFixed(1)}°` : "–"}</div>
        <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-[11px]">
          {!simple && probe.tw != null && <><dt className="text-muted-foreground">Feuchtkugel</dt><dd className="text-right">{probe.tw.toFixed(1)}°</dd></>}
          {!simple && probe.rh != null && <><dt className="text-muted-foreground">Feuchte</dt><dd className="text-right">{Math.round(probe.rh)} %</dd></>}
          {!simple && probe.ws != null && probe.wd != null && <><dt className="text-muted-foreground">Wind</dt><dd className="text-right">{dirName(probe.wd)} {Math.round(probe.ws)} km/h</dd></>}
          {probe.snowLine != null && <><dt className="text-muted-foreground">Schneefallgrenze</dt><dd className="text-right">{fmtM(probe.snowLine)} m</dd></>}
          <dt className="text-muted-foreground">Gelände</dt><dd className="text-right">{fmtM(probe.ground)} m</dd>
          {probe.precip >= WET_MM && <><dt className="text-muted-foreground">Niederschlag</dt><dd className="text-right">{probe.precip.toFixed(1)} mm/h</dd></>}
        </dl>
      </div>}
    </div>
  );
}
