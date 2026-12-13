import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { getLayerStations } from '@/lib/current-conditions.functions';
import { PRESET_ROUTES, columnStepKm, sampleStops } from '@/lib/snowcast';
import { cachedLoad, deviceStore, SECTION_CACHE, TERRAIN_CACHE } from '@/lib/snowcast-cache';
import { loadSection, loadTerrain } from '@/lib/snowcast-data';
import { snowcastStill } from '@/lib/snowcast-still';
import { groundPhase, hash01, monotonePath, phaseCss, SC, smoothPath, WET_MM, zoneRgba } from '@/lib/snowcast-view';

const POINTS = PRESET_ROUTES[0]!.points;
const SAMPLES = sampleStops(POINTS, columnStepKm(POINTS));
const KEY = SAMPLES.map(s => `${s.lat.toFixed(3)},${s.lon.toFixed(3)}`).join(';');
const W = 600, H = 300, BASE = H;

/** One small still, no map, playback, wind animation or interactive chart. */
export function SnowPreview() {
  const wrap = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false), [now, setNow] = useState(0);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const observer = new IntersectionObserver(entries => setVisible(entries.some(e => e.isIntersecting)), { rootMargin: '200px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible) return;
    const refresh = () => setNow(Date.now());
    refresh();
    const timer = setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [visible]);
  const q = useQuery({ queryKey: ['snowcast', KEY], queryFn: () => cachedLoad(deviceStore(), SECTION_CACHE, KEY, () => loadSection(SAMPLES)), staleTime: 15 * 60_000, refetchInterval: visible ? 15 * 60_000 : false, enabled: visible, retry: 1 });
  const terrain = useQuery({ queryKey: ['snowcast-terrain', KEY], queryFn: () => cachedLoad(deviceStore(), TERRAIN_CACHE, KEY, () => loadTerrain(POINTS)), staleTime: Infinity, enabled: visible, retry: 1 });
  const loadStations = useServerFn(getLayerStations);
  const stations = useQuery({ queryKey: ['overview-layer-stations'], queryFn: () => loadStations(), staleTime: 5 * 60_000, refetchInterval: visible ? 5 * 60_000 : false, enabled: visible, retry: 1 });
  const still = useMemo(() => snowcastStill(q.data?.hours ?? [], stations.data?.stations ?? [], now), [q.data, stations.data, now]);
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx || !still) return;
    const { hour, analyses, top } = still, cols = hour.columns, kmMax = cols.at(-1)!.sample.km;
    const x = (km: number) => km / kmMax * W;
    const y = (z: number) => BASE * (1 - Math.max(0, Math.min(top, z)) / top);
    ctx.fillStyle = SC.ink; ctx.fillRect(0, 0, W, H);
    // The original profile's soft relative-to-snowline field at thumbnail resolution.
    const off = document.createElement('canvas'); off.width = 180; off.height = 90;
    const field = off.getContext('2d'); if (!field) return;
    const image = field.createImageData(off.width, off.height);
    const kernel = [0.08, 0.2, 0.44, 0.75, 1, 0.75, 0.44, 0.2, 0.08];
    const wet = cols.map((_, i) => {
      let sum = 0, weight = 0;
      kernel.forEach((w, d) => { const c = cols[i + d - 4]; if (c) { sum += w * ((c.precip ?? 0) >= WET_MM ? 1 : 0); weight += w; } });
      return weight ? sum / weight : 0;
    });
    for (let ix = 0; ix < off.width; ix++) {
      const km = kmMax * ix / (off.width - 1);
      let i = 0; while (i < cols.length - 2 && cols[i + 1]!.sample.km < km) i++;
      const a = cols[i]!, b = cols[i + 1]!, la = analyses[i]?.snowLine, lb = analyses[i + 1]?.snowLine;
      if (la == null || lb == null) continue;
      const f = Math.max(0, Math.min(1, (km - a.sample.km) / (b.sample.km - a.sample.km))), ease = f * f * (3 - 2 * f);
      const line = la + (lb - la) * ease, wetness = wet[i]! + (wet[i + 1]! - wet[i]!) * f;
      for (let iy = 0; iy < off.height; iy++) {
        const rgba = zoneRgba(top * (1 - (iy + 0.5) / off.height), line, line, line, wetness, top * 0.4);
        const k = (iy * off.width + ix) * 4;
        image.data[k] = rgba[0]; image.data[k + 1] = rgba[1]; image.data[k + 2] = rgba[2]; image.data[k + 3] = Math.round(rgba[3] * 255);
      }
    }
    field.putImageData(image, 0, 0); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(off, 0, 0, W, BASE);
    // Static precipitation only where the current column actually has precipitation.
    cols.forEach((c, i) => {
      const a = analyses[i]; if (!a || (c.precip ?? 0) < WET_MM) return;
      const kind = groundPhase(a, c.ground, c.t2), count = Math.min(20, Math.ceil((c.precip ?? 0) * 5));
      ctx.strokeStyle = phaseCss(kind, c.precip ?? 0); ctx.fillStyle = ctx.strokeStyle; ctx.lineWidth = 1.4;
      const left = i ? (x(cols[i - 1]!.sample.km) + x(c.sample.km)) / 2 : 0;
      const right = i < cols.length - 1 ? (x(cols[i + 1]!.sample.km) + x(c.sample.km)) / 2 : W;
      for (let j = 0; j < count; j++) {
        const px = left + hash01(i * 101 + j * 13) * (right - left), py = 25 + hash01(i * 307 + j * 7) * Math.max(1, y(c.ground) - 35);
        ctx.beginPath(); if (kind === 'snow') { ctx.arc(px, py, 1.8, 0, Math.PI * 2); ctx.fill(); } else { ctx.moveTo(px, py); ctx.lineTo(px - 1, py + 6); ctx.stroke(); }
      }
    });
    const profile = terrain.data ?? cols.map(c => ({ km: c.sample.km, z: c.ground }));
    const scale = (profile.at(-1)?.km || kmMax) / kmMax;
    const surface = smoothPath(profile.map(p => [x(p.km / scale), y(p.z)]));
    const rock = ctx.createLinearGradient(0, BASE * 0.6, 0, H); rock.addColorStop(0, SC.terrainTop); rock.addColorStop(1, SC.terrainBottom);
    ctx.fillStyle = rock; ctx.fill(new Path2D(`${surface} L${W},${H} L0,${H}Z`));
    ctx.strokeStyle = SC.terrainEdge; ctx.lineWidth = 1; ctx.stroke(new Path2D(surface));
    // Missing snowline columns split the line; they never become an invented bridge.
    let run: [number, number][] = [];
    const stroke = () => { if (run.length > 1) ctx.stroke(new Path2D(monotonePath(run))); run = []; };
    ctx.strokeStyle = SC.white; ctx.lineWidth = 2.5; ctx.setLineDash(wet.some(w => w > 0) ? [] : [7, 5]);
    analyses.forEach((a, i) => { if (a.snowLine == null) stroke(); else run.push([x(cols[i]!.sample.km), y(a.snowLine)]); }); stroke(); ctx.setLineDash([]);
  }, [still, terrain.data]);
  const missing = q.isError || (q.isSuccess && now > 0 && !still);
  return <div ref={wrap} data-tile-preview className="absolute inset-0 overflow-hidden bg-(--tile-dark)">
    {still && <canvas ref={canvas} width={W} height={H} role="img" aria-label="Aktuelles Geländeprofil mit Schneefallgrenze" className="absolute inset-0 size-full object-cover" />}
    {!still && <p className="absolute inset-x-0 bottom-0 px-2 py-1 text-[10px] text-muted-foreground">{missing ? 'Aktuelles Profil momentan nicht verfügbar' : 'Aktuelles Profil wird geladen …'}</p>}
  </div>;
}