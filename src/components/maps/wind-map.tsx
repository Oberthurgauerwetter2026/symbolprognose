import { withErrorBoundary } from "@/components/app-error-boundary";
import { SourceFooter } from "@/components/source-footer";
import { ForeignReliefLayers } from "./foreign-relief-layers";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  MapContainer,
  GeoJSON,
  Marker,
  TileLayer,
  useMap,
} from "react-leaflet";
import { MapGrabber, dockBtn, DOCK_CLASS } from "./map-dock";
import { SegmentBar } from "@/components/maps/segment-bar";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { attachCanvasZoomAnim, detachCanvasZoomAnim } from "./canvas-zoom-anim";
import { REGION_HOLES } from "./radar-base-geo";
import type { Feature, FeatureCollection, Polygon } from "geojson";
import { Pause, Play, ChevronLeft, ChevronRight, Settings, Info, X, Plus, Minus } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";

import regionData from "@/data/region.json";
import lakeData from "@/data/lake.json";
import switzerlandData from "@/data/switzerland.json";
import thurgauData from "@/data/thurgau.json";


import { type WindPayload, type WindFrame } from "@/lib/wind.functions";
import { windFramesQuery } from "@/lib/map-queries";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { FilmstripTimeline } from "./filmstrip-timeline";
import { WIND_SCALE, windColor } from "@/lib/wind-scale";
import { maximumWindFrame, parseWindMaxHours, type WindMaxHours } from "@/lib/wind-max";

const BRAND = "#2561a1";
const REGION = regionData as unknown as FeatureCollection;
const LAKE = lakeData as unknown as FeatureCollection;
const SWITZERLAND = switzerlandData as unknown as FeatureCollection;
const THURGAU = thurgauData as unknown as FeatureCollection;


// --- Böen-Farbskala (km/h, 5er-Schritte bis 40, dann 10er) ---


const HOUR_MS = 3600_000;

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function lerpDirection(a: number, b: number, t: number) {
  const diff = ((b - a + 540) % 360) - 180;
  return (a + diff * t + 360) % 360;
}

function interpolateWindFrame(a: WindFrame, b: WindFrame, tMs: number): WindFrame {
  const aMs = Date.parse(a.t);
  const bMs = Date.parse(b.t);
  const span = Math.max(1, bMs - aMs);
  const t = Math.max(0, Math.min(1, (tMs - aMs) / span));
  const n = Math.min(a.gust.length, b.gust.length, a.speed.length, b.speed.length, a.dir.length, b.dir.length);
  const gust = new Array<number>(n);
  const speed = new Array<number>(n);
  const dir = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    gust[i] = lerp(a.gust[i] ?? 0, b.gust[i] ?? 0, t);
    speed[i] = lerp(a.speed[i] ?? 0, b.speed[i] ?? 0, t);
    dir[i] = lerpDirection(a.dir[i] ?? 0, b.dir[i] ?? 0, t);
  }
  return { t: new Date(tMs).toISOString(), gust, speed, dir };
}

function buildHourlyWindFrames(frames: WindFrame[]): WindFrame[] {
  if (frames.length < 2) return frames;
  const times = frames.map((f) => Date.parse(f.t));
  const start = Math.ceil(times[0] / HOUR_MS) * HOUR_MS;
  const end = Math.floor(times[times.length - 1] / HOUR_MS) * HOUR_MS;
  const out: WindFrame[] = [];
  let cursor = 0;
  for (let tMs = start; tMs <= end; tMs += HOUR_MS) {
    while (cursor < times.length - 2 && times[cursor + 1] < tMs) cursor++;
    const exact = times.indexOf(tMs);
    if (exact >= 0) {
      out.push(frames[exact]);
    } else if (times[cursor] <= tMs && tMs <= times[cursor + 1]) {
      out.push(interpolateWindFrame(frames[cursor], frames[cursor + 1], tMs));
    }
  }
  return out;
}

// --- Outline / mask GeoJSON wie Radar ---
const OUTSIDE_MASK: FeatureCollection = (() => {
  const holes: number[][][] = [...REGION_HOLES];
  for (const fc of [LAKE]) {
    for (const f of fc.features) {
      const g = f.geometry;
      if (!g) continue;
      if (g.type === "Polygon" && g.coordinates[0]) holes.push(g.coordinates[0]);
      else if (g.type === "MultiPolygon")
        for (const p of g.coordinates) if (p[0]) holes.push(p[0]);
    }
  }
  const world = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
  const feat: Feature<Polygon> = {
    type: "Feature",
    properties: {},
    geometry: { type: "Polygon", coordinates: [world, ...holes] },
  };
  return { type: "FeatureCollection", features: [feat] };
})();

const OUTSIDE_CH_MASK: FeatureCollection = (() => {
  const holes: number[][][] = [];
  for (const fc of [SWITZERLAND, LAKE]) {
    for (const f of fc.features) {
      const g = f.geometry;
      if (!g) continue;
      if (g.type === "Polygon" && g.coordinates[0]) holes.push(g.coordinates[0]);
      else if (g.type === "MultiPolygon")
        for (const p of g.coordinates) if (p[0]) holes.push(p[0]);
    }
  }
  const world = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
  const feat: Feature<Polygon> = {
    type: "Feature",
    properties: {},
    geometry: { type: "Polygon", coordinates: [world, ...holes] },
  };
  return { type: "FeatureCollection", features: [feat] };
})();

const REGION_OUTLINE: FeatureCollection = (() => {
  const rings: number[][][] = [];
  for (const f of REGION.features) {
    const g = f.geometry;
    if (!g) continue;
    if (g.type === "Polygon") for (const r of g.coordinates) rings.push(r);
    else if (g.type === "MultiPolygon")
      for (const p of g.coordinates) for (const r of p) rings.push(r);
  }
  const key = (p: number[]) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`;
  const segKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const count = new Map<string, number>();
  for (const r of rings) {
    for (let i = 0; i < r.length - 1; i++) {
      const k = segKey(key(r[i]), key(r[i + 1]));
      count.set(k, (count.get(k) ?? 0) + 1);
    }
  }
  const adj = new Map<string, Map<string, number[]>>();
  const pt = new Map<string, number[]>();
  for (const r of rings) {
    for (let i = 0; i < r.length - 1; i++) {
      const a = r[i];
      const b = r[i + 1];
      const ka = key(a);
      const kb = key(b);
      if (count.get(segKey(ka, kb)) !== 1) continue;
      pt.set(ka, a);
      pt.set(kb, b);
      if (!adj.has(ka)) adj.set(ka, new Map());
      if (!adj.has(kb)) adj.set(kb, new Map());
      adj.get(ka)!.set(kb, b);
      adj.get(kb)!.set(ka, a);
    }
  }
  const lines: number[][][] = [];
  const visited = new Set<string>();
  const edgeKey = (a: string, b: string) => segKey(a, b);
  for (const start of adj.keys()) {
    for (const [next] of adj.get(start)!) {
      const ek = edgeKey(start, next);
      if (visited.has(ek)) continue;
      const line: number[][] = [pt.get(start)!];
      let prev = start;
      let cur = next;
      visited.add(ek);
      line.push(pt.get(cur)!);
      while (true) {
        const neighbors = adj.get(cur);
        if (!neighbors) break;
        let nx: string | null = null;
        for (const [n] of neighbors) {
          if (n === prev) continue;
          if (visited.has(edgeKey(cur, n))) continue;
          nx = n;
          break;
        }
        if (!nx) break;
        visited.add(edgeKey(cur, nx));
        line.push(pt.get(nx)!);
        prev = cur;
        cur = nx;
        if (cur === start) break;
      }
      lines.push(line);
    }
  }
  const feat: Feature = {
    type: "Feature",
    properties: {},
    geometry: { type: "MultiLineString", coordinates: lines },
  };
  return { type: "FeatureCollection", features: [feat] };
})();

import { CityMarkers } from "./city-markers";


const maxBoundsExt: L.LatLngBoundsExpression = [
  [46.6, 7.4],
  [48.6, 11.6],
];


function InvalidateOnResize() {
  const map = useMap();
  useEffect(() => {
    const fit = () => map.invalidateSize();
    fit();
    window.addEventListener("resize", fit);
    const ro = new ResizeObserver(fit);
    ro.observe(map.getContainer());
    return () => {
      window.removeEventListener("resize", fit);
      ro.disconnect();
    };
  }, [map]);
  return null;
}

function useMapZoom(): number {
  const map = useMap();
  const [z, setZ] = useState<number>(() => map.getZoom());
  useEffect(() => {
    const update = () => setZ(map.getZoom());
    map.on("zoomend zoom", update);
    return () => {
      map.off("zoomend zoom", update);
    };
  }, [map]);
  return z;
}

function ZoomGate({ minZoom, children }: { minZoom: number; children: React.ReactNode }) {
  const z = useMapZoom();
  if (z < minZoom) return null;
  return <>{children}</>;
}

// --- Bilineares Sampling auf dem Wind-Grid (gridLat aufsteigend, gridLon aufsteigend) ---
function makeSampler(payload: WindPayload, frame: WindFrame, nextFrame: WindFrame | null, t: number) {
  const { gridLat, gridLon } = payload;
  const nLat = gridLat.length;
  const nLon = gridLon.length;
  const lat0 = gridLat[0];
  const latN = gridLat[nLat - 1];
  const lon0 = gridLon[0];
  const lonN = gridLon[nLon - 1];

  const sampleArr = (arr: number[], fxRaw: number, fyRaw: number) => {
    const x0 = Math.floor(fxRaw);
    const y0 = Math.floor(fyRaw);
    const x1 = x0 + 1;
    const y1 = y0 + 1;
    const tx = fxRaw - x0;
    const ty = fyRaw - y0;
    const inX0 = x0 >= 0 && x0 < nLon;
    const inX1 = x1 >= 0 && x1 < nLon;
    const inY0 = y0 >= 0 && y0 < nLat;
    const inY1 = y1 >= 0 && y1 < nLat;
    if ((!inX0 && !inX1) || (!inY0 && !inY1)) return 0;
    const v00 = inX0 && inY0 ? arr[y0 * nLon + x0] : 0;
    const v01 = inX1 && inY0 ? arr[y0 * nLon + x1] : 0;
    const v10 = inX0 && inY1 ? arr[y1 * nLon + x0] : 0;
    const v11 = inX1 && inY1 ? arr[y1 * nLon + x1] : 0;
    return (
      v00 * (1 - tx) * (1 - ty) +
      v01 * tx * (1 - ty) +
      v10 * (1 - tx) * ty +
      v11 * tx * ty
    );
  };

  const sample = (arr: number[], arrNext: number[] | null, lat: number, lon: number) => {
    const fx = ((lon - lon0) / (lonN - lon0)) * (nLon - 1);
    const fy = ((lat - lat0) / (latN - lat0)) * (nLat - 1);
    const a = sampleArr(arr, fx, fy);
    if (!arrNext) return a;
    const b = sampleArr(arrNext, fx, fy);
    const ease = t * t * (3 - 2 * t);
    return a + (b - a) * ease;
  };

  // Richtung sauber blenden (Vektor-Mittel, vermeidet 359→1 Sprünge).
  const sampleDir = (lat: number, lon: number) => {
    const dCur = sample(frame.dir, null, lat, lon);
    if (!nextFrame) return dCur;
    const dNxt = sampleArr(nextFrame.dir,
      ((lon - lon0) / (lonN - lon0)) * (nLon - 1),
      ((lat - lat0) / (latN - lat0)) * (nLat - 1));
    const ease = t * t * (3 - 2 * t);
    const ax = Math.cos((dCur * Math.PI) / 180);
    const ay = Math.sin((dCur * Math.PI) / 180);
    const bx = Math.cos((dNxt * Math.PI) / 180);
    const by = Math.sin((dNxt * Math.PI) / 180);
    const cx = ax + (bx - ax) * ease;
    const cy = ay + (by - ay) * ease;
    let d = (Math.atan2(cy, cx) * 180) / Math.PI;
    if (d < 0) d += 360;
    return d;
  };

  return {
    nLat,
    nLon,
    lat0,
    latN,
    lon0,
    lonN,
    gust: (lat: number, lon: number) => sample(frame.gust, nextFrame?.gust ?? null, lat, lon),
    speed: (lat: number, lon: number) => sample(frame.speed, nextFrame?.speed ?? null, lat, lon),
    dir: sampleDir,
  };
}

// --------------------------------------------------------------------------
// Color overlay — bilinear interpolated gust grid as canvas underlay.
// --------------------------------------------------------------------------
type WindMeasure = "gust" | "speed";
/** Laufende Wiedergabe: Stunde und Fortschritt zur nächsten, gemeinsam geführt. */
type WindCursor = { idx: number; progress: number };
type WindTimeline = { frames: WindFrame[]; cursor: { current: WindCursor } };

function WindColorOverlay({
  payload,
  frame,
  opacity = 0.55,
  measure = "gust",
  fluid = false,
  timeline = null,
}: {
  payload: WindPayload;
  frame: WindFrame;
  nextFrame: WindFrame | null;
  progress: number;
  opacity?: number;
  /** Farbfläche aus Böen (Standard) oder Mittelwind. */
  measure?: WindMeasure;
  /** App-Ansicht: weiche Flächen und Überblenden zwischen den Stunden. */
  fluid?: boolean;
  /** Nur während der Wiedergabe gesetzt. */
  timeline?: WindTimeline | null;
}) {
  const map = useMap();
  const timelineRef = useRef<WindTimeline | null>(timeline);
  timelineRef.current = timeline;
  const busyRef = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const layerRef = useRef<L.Layer | null>(null);

  useEffect(() => {
    const CanvasLayer = L.Layer.extend({
      onAdd(this: L.Layer & { _canvas?: HTMLCanvasElement }) {
        const pane = map.getPanes().overlayPane;
        const cv = L.DomUtil.create("canvas", "wind-color-canvas") as HTMLCanvasElement;
        cv.style.position = "absolute";
        cv.style.pointerEvents = "none";
        cv.style.willChange = "transform";
        cv.style.zIndex = "440";
        pane.appendChild(cv);
        this._canvas = cv;
        canvasRef.current = cv;
        map.on("moveend resize", redraw);
        attachCanvasZoomAnim(map, cv, redraw);
        redraw();
        return this;
      },
      onRemove(this: L.Layer & { _canvas?: HTMLCanvasElement }) {
        if (this._canvas) this._canvas.remove();
        map.off("moveend resize", redraw);
        detachCanvasZoomAnim(this._canvas);
        canvasRef.current = null;
        return this;
      },
    });
    const layer = new (CanvasLayer as unknown as new () => L.Layer)();
    layer.addTo(map);
    layerRef.current = layer;
    return () => {
      layer.remove();
      layerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);

  // Frame-Canvas-Cache: pro Frame einmal rendern, danach nur blitten.
  const cacheRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  // New forecast data may keep the same valid time: identify the actual frame, not just its timestamp.
  const frameIds = useRef(new WeakMap<WindFrame, number>());
  const frameId = useRef(0);
  const viewKeyRef = useRef<string>("");
  const CACHE_MAX = 64;

  const redrawRef = useRef<() => void>(() => {});
  function redraw() {
    redrawRef.current();
  }
  // Cache-Invalidierung erfolgt im Redraw über den View-Key (Zoom, Grösse,
  // DPR, Center) — nicht schon bei `zoomstart`/`movestart`.


  /** Farbbild einer Stunde im aktuellen Kartenausschnitt (einmal rechnen, danach nur zeichnen). */
  const renderFrame = (f: WindFrame, size: L.Point): HTMLCanvasElement | null => {
    let id = frameIds.current.get(f);
    if (id === undefined) {
      id = ++frameId.current;
      frameIds.current.set(f, id);
    }
    const cacheKey = `${measure}|${id}`;
    const hit = cacheRef.current.get(cacheKey);
    if (hit) {
      cacheRef.current.delete(cacheKey);
      cacheRef.current.set(cacheKey, hit);
      return hit;
    }
    const sampler = makeSampler(payload, f, null, 0);
    const STEP = fluid ? 3 : 1;
    const lowW = Math.max(1, Math.ceil(size.x / STEP));
    const lowH = Math.max(1, Math.ceil(size.y / STEP));
    const off = document.createElement("canvas");
    off.width = lowW;
    off.height = lowH;
    const offCtx = off.getContext("2d");
    if (!offCtx) return null;
    const img = offCtx.createImageData(lowW, lowH);
    const data = img.data;
    // Web-Mercator ist achsengetrennt: Länge je Spalte, Breite je Zeile einmal bestimmen.
    const lngs = new Float64Array(lowW);
    const lats = new Float64Array(lowH);
    for (let lx = 0; lx < lowW; lx++) lngs[lx] = map.containerPointToLatLng([lx * STEP, 0]).lng;
    for (let ly = 0; ly < lowH; ly++) lats[ly] = map.containerPointToLatLng([0, ly * STEP]).lat;

    for (let ly = 0; ly < lowH; ly++) {
      const lat = lats[ly] ?? 0;
      if (lat < sampler.lat0 - 0.1 || lat > sampler.latN + 0.1) continue;
      for (let lx = 0; lx < lowW; lx++) {
        const lng = lngs[lx] ?? 0;
        if (lng < sampler.lon0 - 0.1 || lng > sampler.lonN + 0.1) continue;
        const v = measure === "speed" ? sampler.speed(lat, lng) : sampler.gust(lat, lng);
        const [r, gg, b] = windColor(v);
        const idx = (ly * lowW + lx) * 4;
        data[idx] = r;
        data[idx + 1] = gg;
        data[idx + 2] = b;
        data[idx + 3] = 255;
      }
    }
    offCtx.putImageData(img, 0, 0);

    cacheRef.current.set(cacheKey, off);
    while (cacheRef.current.size > CACHE_MAX) {
      const firstKey = cacheRef.current.keys().next().value;
      if (firstKey === undefined) break;
      cacheRef.current.delete(firstKey);
    }
    return off;
  };

  /** Zeichnet die aktuelle Stunde; während der Wiedergabe gleitend zur nächsten überblendet. */
  const paintRef = useRef<() => void>(() => {});
  paintRef.current = () => {
    const cv = canvasRef.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const size = map.getSize();
    const dpr = window.devicePixelRatio || 1;
    let a = frame;
    let b: WindFrame | null = null;
    let t = 0;
    const tl = timelineRef.current;
    if (tl) {
      const cur = tl.frames[tl.cursor.current.idx];
      if (cur) {
        a = cur;
        b = tl.frames[tl.cursor.current.idx + 1] ?? null;
        t = Math.max(0, Math.min(1, tl.cursor.current.progress));
      }
    }
    const first = renderFrame(a, size);
    if (!first) return;
    // Nächste Stunde schon zu Beginn rechnen, damit das Überblenden nicht stockt.
    const second = b ? renderFrame(b, size) : null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.x, size.y);
    ctx.imageSmoothingEnabled = fluid;
    ctx.globalAlpha = 1;
    ctx.drawImage(first, 0, 0, first.width, first.height, 0, 0, size.x, size.y);
    if (second && t > 0) {
      ctx.globalAlpha = t;
      ctx.drawImage(second, 0, 0, second.width, second.height, 0, 0, size.x, size.y);
      ctx.globalAlpha = 1;
    }
  };

  redrawRef.current = () => {
    const cv = canvasRef.current;
    if (!cv) return;
    const size = map.getSize();
    const dpr = window.devicePixelRatio || 1;
    cv.width = size.x * dpr;
    cv.height = size.y * dpr;
    cv.style.width = size.x + "px";
    cv.style.height = size.y + "px";
    cv.style.opacity = String(opacity);
    const topLeft = map.containerPointToLayerPoint([0, 0]);
    L.DomUtil.setPosition(cv, topLeft);

    const center = map.getCenter();
    const viewKey = `${map.getZoom()}|${size.x}x${size.y}|${dpr}|${center.lat.toFixed(4)}|${center.lng.toFixed(4)}`;
    if (viewKey !== viewKeyRef.current) {
      cacheRef.current.clear();
      viewKeyRef.current = viewKey;
    }
    paintRef.current();
  };

  const animating = fluid && timeline !== null;
  useEffect(() => {
    redrawRef.current();
  }, [frame, opacity, payload, measure, animating]);

  // Während die Karte verschoben oder gezoomt wird, bleibt das Bild stehen:
  // neu gerechnete Stunden würden sonst zum alten Ausschnitt versetzt liegen.
  useEffect(() => {
    const start = () => { busyRef.current = true; };
    const end = () => { busyRef.current = false; };
    map.on("movestart zoomstart", start);
    map.on("moveend zoomend", end);
    return () => {
      map.off("movestart zoomstart", start);
      map.off("moveend zoomend", end);
    };
  }, [map]);

  useEffect(() => {
    if (!animating) return;
    let raf = 0;
    const loop = () => {
      if (!busyRef.current) paintRef.current();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [animating]);

  return null;
}

// --------------------------------------------------------------------------
// Particle / tracer layer — many slow particles, subtle trails.
// --------------------------------------------------------------------------
interface Particle {
  x: number; // container px
  y: number;
  age: number;
  maxAge: number;
}

function WindParticleLayer({
  payload,
  frame,
  nextFrame,
  progress,
  enabled,
  cursor = null,
}: {
  payload: WindPayload;
  frame: WindFrame;
  nextFrame: WindFrame | null;
  progress: number;
  enabled: boolean;
  /** App-Ansicht: gleitender Fortschritt zwischen zwei Stunden. */
  cursor?: { current: WindCursor } | null;
}) {
  const map = useMap();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const rafRef = useRef<number>(0);
  const frameRef = useRef<{ frame: WindFrame; next: WindFrame | null; progress: number }>({
    frame,
    next: nextFrame,
    progress,
  });
  const payloadRef = useRef<WindPayload>(payload);
  const cursorRef = useRef(cursor);
  cursorRef.current = cursor;

  useEffect(() => {
    frameRef.current = { frame, next: nextFrame, progress };
  }, [frame, nextFrame, progress]);
  useEffect(() => {
    payloadRef.current = payload;
  }, [payload]);

  useEffect(() => {
    const CanvasLayer = L.Layer.extend({
      onAdd(this: L.Layer & { _canvas?: HTMLCanvasElement; _sync?: () => void }) {
        const pane = map.getPanes().overlayPane;
        const cv = L.DomUtil.create("canvas", "wind-particle-canvas") as HTMLCanvasElement;
        cv.style.position = "absolute";
        cv.style.pointerEvents = "none";
        cv.style.willChange = "transform";
        cv.style.zIndex = "445";
        pane.appendChild(cv);
        this._canvas = cv;
        canvasRef.current = cv;
        const sync = () => syncSize(cv);
        this._sync = sync;
        sync();
        map.on("moveend resize", sync);
        attachCanvasZoomAnim(map, cv, sync);
        return this;
      },
      onRemove(this: L.Layer & { _canvas?: HTMLCanvasElement; _sync?: () => void }) {
        if (this._sync) map.off("moveend resize", this._sync);
        detachCanvasZoomAnim(this._canvas);
        if (this._canvas) this._canvas.remove();
        canvasRef.current = null;
        return this;
      },
    });
    const layer = new (CanvasLayer as unknown as new () => L.Layer)();
    layer.addTo(map);

    function syncSize(cv: HTMLCanvasElement) {
      const size = map.getSize();
      const dpr = window.devicePixelRatio || 1;
      cv.width = size.x * dpr;
      cv.height = size.y * dpr;
      cv.style.width = size.x + "px";
      cv.style.height = size.y + "px";
      const topLeft = map.containerPointToLayerPoint([0, 0]);
      L.DomUtil.setPosition(cv, topLeft);
      const ctx = cv.getContext("2d");
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, size.x, size.y);
      }
      particlesRef.current = [];
    }

    return () => {
      layer.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);

  useEffect(() => {
    if (!enabled) {
      const cv = canvasRef.current;
      const ctx = cv?.getContext("2d");
      if (cv && ctx) ctx.clearRect(0, 0, cv.width, cv.height);
      cancelAnimationFrame(rafRef.current);
      return;
    }

    const reduced = typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const tick = () => {
      const cv = canvasRef.current;
      const ctx = cv?.getContext("2d");
      if (!cv || !ctx) {
        rafRef.current = requestAnimationFrame(tick);
        return;
      }
      const size = map.getSize();
      const dpr = window.devicePixelRatio || 1;
      // Ensure transform stays in CSS px.
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const sampler = makeSampler(
        payloadRef.current,
        frameRef.current.frame,
        frameRef.current.next,
        frameRef.current.next ? cursorRef.current?.current.progress ?? frameRef.current.progress : frameRef.current.progress,
      );

      // Density scales with viewport and inversely with zoom: more flow when zoomed out.
      const zoom = map.getZoom();
      const zoomFactor = Math.max(0.7, Math.min(1.4, 1.6 - (zoom - 9) * 0.15));
      const targetCount = Math.round(((size.x * size.y) / 3200) * zoomFactor);
      const particles = particlesRef.current;
      while (particles.length < targetCount) {
        particles.push({
          x: Math.random() * size.x,
          y: Math.random() * size.y,
          age: Math.random() * 80,
          maxAge: 70 + Math.random() * 60,
        });
      }
      if (particles.length > targetCount) particles.length = targetCount;

      // Fading trail (slower fade → longer streaks).
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "rgba(0,0,0,0.05)";
      ctx.fillRect(0, 0, size.x, size.y);
      ctx.globalCompositeOperation = "source-over";

      ctx.lineCap = "round";

      // Movement scale: ~0.014 CSS px / (km/h) per frame → "many slow particles".
      const MOVE = reduced ? 0 : 0.014;
      const MAX_STEP = 2.2;

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const ll = map.containerPointToLatLng([p.x, p.y]);
        if (
          ll.lat < sampler.lat0 ||
          ll.lat > sampler.latN ||
          ll.lng < sampler.lon0 ||
          ll.lng > sampler.lonN
        ) {
          p.x = Math.random() * size.x;
          p.y = Math.random() * size.y;
          p.age = 0;
          continue;
        }

        const sp = sampler.speed(ll.lat, ll.lng);
        const dr = sampler.dir(ll.lat, ll.lng);
        // meteorological direction: wind FROM dr → moves TOWARDS dr+180.
        const rad = ((dr + 180) * Math.PI) / 180;
        // screen: x → east, y → south.
        let dx = Math.sin(rad) * sp * MOVE;
        let dy = -Math.cos(rad) * sp * MOVE;
        const mag = Math.hypot(dx, dy);
        if (mag > MAX_STEP) {
          dx = (dx / mag) * MAX_STEP;
          dy = (dy / mag) * MAX_STEP;
        }

        const nx = p.x + dx;
        const ny = p.y + dy;
        // Dark halo for contrast over any color-layer hue.
        ctx.strokeStyle = "rgba(10,15,30,0.75)";
        ctx.lineWidth = 3.0;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(nx, ny);
        ctx.stroke();
        // Bright white core.
        ctx.strokeStyle = "rgba(255,255,255,1)";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(nx, ny);
        ctx.stroke();


        p.x = nx;
        p.y = ny;
        p.age++;
        if (p.age > p.maxAge || nx < 0 || ny < 0 || nx > size.x || ny > size.y) {
          p.x = Math.random() * size.x;
          p.y = Math.random() * size.y;
          p.age = 0;
        }
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [enabled, map]);

  return null;
}

// --------------------------------------------------------------------------
// Arrow layer — small directional glyphs on a fixed pixel grid (zoom ≥ 11).
// --------------------------------------------------------------------------
function WindArrowLayer({
  payload,
  frame,
  nextFrame,
  progress,
  enabled,
}: {
  payload: WindPayload;
  frame: WindFrame;
  nextFrame: WindFrame | null;
  progress: number;
  enabled: boolean;
}) {
  const map = useMap();
  const z = useMapZoom();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const CanvasLayer = L.Layer.extend({
      onAdd(this: L.Layer & { _canvas?: HTMLCanvasElement }) {
        const pane = map.getPanes().overlayPane;
        const cv = L.DomUtil.create("canvas", "wind-arrow-canvas") as HTMLCanvasElement;
        cv.style.position = "absolute";
        cv.style.pointerEvents = "none";
        cv.style.willChange = "transform";
        cv.style.zIndex = "450";
        pane.appendChild(cv);
        this._canvas = cv;
        canvasRef.current = cv;
        map.on("moveend resize", redraw);
        attachCanvasZoomAnim(map, cv, redraw);
        return this;
      },
      onRemove(this: L.Layer & { _canvas?: HTMLCanvasElement }) {
        if (this._canvas) this._canvas.remove();
        map.off("moveend resize", redraw);
        detachCanvasZoomAnim(this._canvas);
        canvasRef.current = null;
        return this;
      },
    });
    const layer = new (CanvasLayer as unknown as new () => L.Layer)();
    layer.addTo(map);
    return () => {
      layer.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);

  const redrawRef = useRef<() => void>(() => {});
  function redraw() {
    redrawRef.current();
  }

  redrawRef.current = () => {
    const cv = canvasRef.current;
    if (!cv) return;
    const size = map.getSize();
    const dpr = window.devicePixelRatio || 1;
    cv.width = size.x * dpr;
    cv.height = size.y * dpr;
    cv.style.width = size.x + "px";
    cv.style.height = size.y + "px";
    const topLeft = map.containerPointToLayerPoint([0, 0]);
    L.DomUtil.setPosition(cv, topLeft);
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.x, size.y);

    const tickerView = new URLSearchParams(window.location.search).get("clean") === "1";
    if (!enabled || (z < 11 && !tickerView)) return;

    const sampler = makeSampler(payload, frame, nextFrame, progress);
    const STEP = z >= 13 ? 46 : 58;

    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    for (let py = STEP / 2; py < size.y; py += STEP) {
      for (let px = STEP / 2; px < size.x; px += STEP) {
        const ll = map.containerPointToLatLng([px, py]);
        if (
          ll.lat < sampler.lat0 ||
          ll.lat > sampler.latN ||
          ll.lng < sampler.lon0 ||
          ll.lng > sampler.lonN
        )
          continue;
        const sp = sampler.speed(ll.lat, ll.lng);
        if (sp < 1) continue;
        const dr = sampler.dir(ll.lat, ll.lng);
        const rad = ((dr + 180) * Math.PI) / 180;
        const len = Math.max(tickerView ? 12 : 3, Math.min(STEP * 0.9, sp * 0.55));
        const dx = Math.sin(rad) * len;
        const dy = -Math.cos(rad) * len;
        const x0 = px - dx / 2;
        const y0 = py - dy / 2;
        const x1 = px + dx / 2;
        const y1 = py + dy / 2;

        ctx.strokeStyle = "rgba(20,30,50,0.85)";
        ctx.lineWidth = Math.max(1.0, Math.min(2.0, 1.0 + sp * 0.015));
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();

        // Arrow head
        const ah = Math.max(2.5, Math.min(7, len * 0.28));
        const ang = Math.atan2(dy, dx);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x1 - ah * Math.cos(ang - 0.5), y1 - ah * Math.sin(ang - 0.5));
        ctx.moveTo(x1, y1);
        ctx.lineTo(x1 - ah * Math.cos(ang + 0.5), y1 - ah * Math.sin(ang + 0.5));
        ctx.stroke();
      }
    }
  };

  useEffect(() => {
    redrawRef.current();
  }, [payload, frame, nextFrame, progress, z, enabled]);

  return null;
}

// --------------------------------------------------------------------------
// Hover tooltip — speed (km/h) + direction.
// --------------------------------------------------------------------------
function dirCardinal(deg: number): string {
  const dirs = ["N", "NNO", "NO", "ONO", "O", "OSO", "SO", "SSO", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  return dirs[Math.round(((deg % 360) / 22.5)) % 16];
}

function WindHoverTooltip({
  payload,
  frame,
  nextFrame,
  progress,
  maximum = false,
}: {
  payload: WindPayload;
  frame: WindFrame;
  nextFrame: WindFrame | null;
  progress: number;
  maximum?: boolean;
}) {
  const map = useMap();
  const tipRef = useRef<HTMLDivElement | null>(null);
  const [info, setInfo] = useState<{ x: number; y: number; lat: number; lng: number } | null>(null);
  const sampler = useMemo(() => makeSampler(payload, frame, nextFrame, progress), [payload, frame, nextFrame, progress]);

  useEffect(() => {
    const onMove = (e: L.LeafletMouseEvent) => {
      const { lat, lng } = e.latlng;
      if (
        lat < sampler.lat0 ||
        lat > sampler.latN ||
        lng < sampler.lon0 ||
        lng > sampler.lonN
      ) {
        setInfo(null);
        return;
      }
      setInfo({
        x: e.containerPoint.x,
        y: e.containerPoint.y,
        lat,
        lng,
      });
    };
    const onOut = () => setInfo(null);
    map.on("mousemove", onMove);
    map.on("mouseout", onOut);
    return () => {
      map.off("mousemove", onMove);
      map.off("mouseout", onOut);
    };
  }, [map, sampler]);

  if (!info) return null;
  const gust = sampler.gust(info.lat, info.lng);
  const speed = sampler.speed(info.lat, info.lng);
  const dir = sampler.dir(info.lat, info.lng);
  const size = map.getSize();
  const xRight = info.x > size.x - 160;
  const yBottom = info.y > size.y - 80;
  return (
    <div
      ref={tipRef}
      role="tooltip"
      className={maximum
        ? "pointer-events-none absolute z-[460] flex items-center gap-1.5 whitespace-nowrap rounded-md bg-card/95 px-2.5 py-1 text-xs font-semibold tabular-nums text-card-foreground shadow-md ring-1 ring-border backdrop-blur-md"
        : "pointer-events-none absolute z-[460] rounded-md bg-white/95 px-2 py-1.5 text-[11px] font-medium shadow-md ring-1 ring-black/5"}
      style={{
        left: xRight ? info.x - 12 : info.x + 12,
        top: yBottom ? info.y - 8 : info.y + 12,
        transform: xRight ? "translateX(-100%)" : undefined,
      }}
    >
      {maximum ? <>
        <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: `rgb(${windColor(gust).join(",")})` }} />
        {Math.round(gust)} km/h
      </> : <div className="font-semibold text-neutral-900">
        Böen {Math.round(gust)} km/h
      </div>}
      {!maximum && <div className="text-neutral-600">
        Mittel {Math.round(speed)} km/h · {dirCardinal(dir)} ({Math.round(dir)}°)
      </div>}
    </div>
  );
}

// --------------------------------------------------------------------------
// Timeline (simplified version of radar timeline)
// --------------------------------------------------------------------------
function fmtBubble(d: Date): string {
  const wd = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"][d.getDay()];
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `Prognose: ${wd}, ${hh}:${mm}`;
}

// WindTimeline wurde durch die geteilte FilmstripTimeline ersetzt.


// --------------------------------------------------------------------------
// Main map
// --------------------------------------------------------------------------
type DisplayMode = "flow" | "arrows" | "both";

/** Kurzformat für die Widget-Pille: „Prognose: Mo, 19:00“. */
function fmtWidgetTime(d: Date): string {
  const wd = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"][d.getDay()];
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `Prognose: ${wd}, ${hh}:${mm}`;
}

const windSegments = (hours: WindMaxHours) => [
  { value: "speed", label: "Mittelwind" },
  { value: "gust", label: "Böen" },
  { value: "max", label: `Stärkste Böen ${hours} h` },
] as const;

function WindMapInner({
  bare = false,
  snapshot = false,
  tabs = false,
}: { bare?: boolean; snapshot?: boolean; /** App-Seite: Reiter Mittelwind/Böen und gleitende Wiedergabe. */ tabs?: boolean } = {}) {
  const { data, isLoading, error } = useQuery(windFramesQuery());

  const rawFrames = data?.frames ?? [];
  const frames = useMemo(() => buildHourlyWindFrames(rawFrames), [rawFrames]);
  const [idx, setIdx] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(2);
  // progress-State entfernt: keine Per-RAF-Repaints im Color-Overlay/Arrows.
  const progress = 0;
  const [arrowsOn, setArrowsOn] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);
  const [maxOn, setMaxOn] = useState(false);
  const [maxHours, setMaxHours] = useState<WindMaxHours>(24);
  const [measure, setMeasure] = useState<WindMeasure>("gust");
  const cursorRef = useRef<WindCursor>({ idx: 0, progress: 0 });
  useEffect(() => {
    const hours = parseWindMaxHours(new URLSearchParams(window.location.search).get("max"));
    if (hours) { setMaxHours(hours); setMaxOn(true); }
  }, []);
  // Ticker-Vorschau (clean=1): Windpfeile immer zeigen, da keine Knöpfe sichtbar sind.
  useEffect(() => { if (new URLSearchParams(window.location.search).get("clean") === "1") setArrowsOn(true); }, []);
  const [mapInst, setMapInst] = useState<L.Map | null>(null);
  const isMobile = useIsMobile();
  const idxRef = useRef<number | null>(null);
  const progressRef = useRef(0);

  useEffect(() => {
    idxRef.current = idx;
  }, [idx]);

  useEffect(() => {
    if (frames.length === 0) return;
    if (snapshot) {
      // Widget: Frame, der der aktuellen Stunde am nächsten liegt.
      const now = Date.now();
      let best = 0;
      let bestDiff = Infinity;
      frames.forEach((f, i) => {
        const diff = Math.abs(Date.parse(f.t) - now);
        if (diff < bestDiff) {
          bestDiff = diff;
          best = i;
        }
      });
      if (idx !== best) setIdx(best);
      return;
    }
    if (idx === null) setIdx(0);
  }, [frames, idx, snapshot]);

  useEffect(() => {
    if (!playing || frames.length === 0) {
      progressRef.current = 0;
      return;
    }
    progressRef.current = 0;
    // Steht der Cursor am letzten Frame (z. B. nach einem Durchlauf), von
    // vorne starten, sonst würde Play sofort wieder stoppen.
    if (idxRef.current === null || idxRef.current >= frames.length - 1) {
      idxRef.current = 0;
      setIdx(0);
    }
    cursorRef.current.idx = idxRef.current ?? 0;
    cursorRef.current.progress = 0;
    const FRAME_MS = 1800 / speed;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = now - last;
      last = now;
      let p = progressRef.current + dt / FRAME_MS;
      if (p >= 1) {
        p = p - 1;
        if (p >= 1) p = 0;
        const cur = idxRef.current ?? 0;
        // Endlosschleife: am Ende wieder beim ersten Frame beginnen.
        const next = cur + 1 >= frames.length ? 0 : cur + 1;
        idxRef.current = next;
        setIdx(next);
      }

      progressRef.current = p;
      cursorRef.current.idx = idxRef.current ?? 0;
      cursorRef.current.progress = p;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, frames.length]);

  const currentFrame = idx !== null ? frames[idx] ?? null : null;
  const nextFrame = playing && idx !== null && currentFrame
    ? frames[idx + 1] ?? null
    : null;
  // Maximalböen: pro Gitterpunkt die stärkste Böe im gewählten Zeitraum aus dem Modell.
  const maxFrame = useMemo<WindFrame | null>(() => {
    return maximumWindFrame(frames, Date.now(), maxHours);
  }, [frames, maxHours]);
  const showMax = maxOn && maxFrame !== null && measure === "gust";
  const fluid = tabs && !snapshot;
  const showFlow = !showMax;
  const showArrows = arrowsOn;

  return (
    <div className={cn("@container", bare ? "relative flex h-full w-full flex-col" : "space-y-3")}>
      {tabs && !snapshot && (
        <SegmentBar
          label="Windart"
          value={measure === "speed" ? "speed" : maxOn ? "max" : "gust"}
          options={windSegments(maxHours)}
          onChange={(next) => {
            setMeasure(next === "speed" ? "speed" : "gust");
            if (next !== "speed") setMaxOn(next === "max");
          }}
        />
      )}
      <div
        data-desktop-map={!bare || undefined}
        className={cn(
          "map-attrib-compact relative overflow-hidden shadow-lg",
          bare
            ? "h-full w-full min-h-0 flex-1"
            : tabs
              ? "-mx-3 h-[clamp(220px,calc(100svh-300px),480px)] w-auto sm:mx-0 sm:h-[600px] sm:w-full sm:rounded-2xl"
              : "-mx-3 h-[560px] w-auto sm:mx-0 sm:h-[600px] sm:w-full sm:rounded-2xl",
        )}
      >
        <MapContainer
          center={[47.575, 9.35]}
          zoom={9.5}
          zoomSnap={0.5}
          zoomDelta={0.5}
          maxBounds={maxBoundsExt}
          maxBoundsViscosity={1.0}
          minZoom={9}
          maxZoom={15}
          scrollWheelZoom
          zoomControl={false}
          attributionControl={false}
          style={{ height: "100%", width: "100%", background: "#ebefeb" }}
        >
          <InvalidateOnResize />
          <ForeignReliefLayers />
          <TileLayer
            url="https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.leichte-basiskarte_reliefschattierung/default/current/3857/{z}/{x}/{y}.png"
            maxZoom={18}
            opacity={0.55}
            attribution='Quelle: Oberthurgauer Wetter · © <a href="https://www.swisstopo.admin.ch/">swisstopo</a> · MeteoSchweiz'
          />
          <GeoJSON
            data={OUTSIDE_CH_MASK}
            style={() => ({ stroke: false, fillColor: "#3a4148", fillOpacity: 0.3 })}
            interactive={false}
          />
          <GeoJSON
            data={OUTSIDE_MASK}
            style={() => ({ stroke: false, fillColor: "#5a6670", fillOpacity: 0.18 })}
            interactive={false}
          />
          <GeoJSON
            data={SWITZERLAND}
            style={() => ({ color: "#ffffff", weight: 1.2, opacity: 0.95, fill: false })}
            interactive={false}
          />
          <GeoJSON
            data={THURGAU}
            style={() => ({ color: "#1f4d80", weight: 1, opacity: 0.45, fill: false })}
            interactive={false}
          />
          {/* See deckend über den Grenzen: keine Grenzlinien im Wasser */}
          <GeoJSON
            data={LAKE}
            style={() => ({ color: "#5ba8c8", weight: 1.2, fillColor: "#d7e9ee", fillOpacity: 1 })}
            interactive={false}
          />
          <GeoJSON
            data={REGION_OUTLINE}
            style={() => ({ color: "#1f4d80", weight: 2, opacity: 0.9, fill: false })}
            interactive={false}
          />

          {data && currentFrame && (
            <>
              <WindColorOverlay
                payload={data}
                frame={showMax && maxFrame ? maxFrame : currentFrame}
                nextFrame={showMax ? null : nextFrame}
                opacity={0.55}
                progress={progress}
                measure={showMax ? "gust" : measure}
                fluid={fluid}
                timeline={fluid && playing && !showMax ? { frames, cursor: cursorRef } : null}
              />
              <WindParticleLayer
                payload={data}
                frame={currentFrame}
                nextFrame={nextFrame}
                progress={progress}
                enabled={showFlow}
                cursor={fluid && playing ? cursorRef : null}
              />
              <WindArrowLayer
                payload={data}
                frame={currentFrame}
                nextFrame={nextFrame}
                progress={progress}
                enabled={showArrows && !showMax}
              />
              <WindHoverTooltip
                payload={data}
                frame={showMax && maxFrame ? maxFrame : currentFrame}
                nextFrame={showMax ? null : nextFrame}
                progress={showMax ? 0 : progress}
                maximum={showMax}
              />
            </>
          )}

          <CityMarkers />
          <MapGrabber onMap={setMapInst} />

        </MapContainer>


        {/* Steuerungs-Dock rechts oben: Zoom, Legende */}
        <div className={DOCK_CLASS}>
          <button type="button" aria-label="Hineinzoomen" title="Hineinzoomen" onClick={() => mapInst?.zoomIn()} className={dockBtn(false)}>
            <Plus className="h-4 w-4" />
          </button>
          <button type="button" aria-label="Herauszoomen" title="Herauszoomen" onClick={() => mapInst?.zoomOut()} className={dockBtn(false)}>
            <Minus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setLegendOpen((v) => !v)}
            aria-pressed={legendOpen}
            aria-label={legendOpen ? "Legende schliessen" : "Legende anzeigen"}
            title="Legende"
            className={dockBtn(legendOpen)}
          >
            <Info className="h-4 w-4" />
          </button>
        </div>

        {!snapshot && !tabs && measure === "gust" && <button
          type="button"
          onClick={() => setMaxOn((v) => !v)}
          aria-pressed={maxOn}
          className={cn(
            "absolute left-3 top-3 z-[450] rounded-full px-3 py-1 text-[11px] font-semibold shadow backdrop-blur",
            maxOn ? "bg-[#2561a1] text-white" : "bg-white/90 text-neutral-800",
          )}
        >
          {maxOn ? `Stärkste Böen nächste ${maxHours} h` : `Stärkste Böen ${maxHours} h`}
        </button>}

        {legendOpen && (
          <div data-map-legend aria-label="Windlegende" className="map-legend-glass wind-legend absolute right-[3.75rem] top-3 z-[450] w-44 max-w-[calc(100%-5rem)] p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[13px] font-semibold">{showMax ? `Stärkste Böen ${maxHours} h · km/h` : measure === "speed" ? "Mittelwind km/h" : "Böen km/h"}</span>
              <button
                type="button"
                aria-label="Legende schliessen"
                onClick={() => setLegendOpen(false)}
                className="wind-legend-close"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {[...WIND_SCALE].reverse().map((s) => (
              <div key={s.v} className="wind-legend-row">
                <span
                  className="inline-block h-3 w-5 shrink-0 rounded-sm"
                  style={{ background: `rgb(${s.rgb.join(",")})` }}
                />
                <span className="tabular-nums">{s.label}</span>
              </div>
            ))}
          </div>
        )}

        {/* Widget: Prognosezeit als kleine Pille im Bild */}
        {snapshot && currentFrame && (
          <div className="pointer-events-none absolute left-3 top-3 z-[400] rounded-full bg-black/40 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur">
            {fmtWidgetTime(new Date(currentFrame.t))}
          </div>
        )}
      </div>

      {/* Steuerpanel — bare: schwebend über der Karte; sonst Panel unter der Karte (analog Radar) */}
      {!snapshot && (
      <div
        className={cn(
          bare
            ? "pointer-events-none absolute inset-x-2 bottom-2 z-[450] sm:inset-x-3 sm:bottom-3"
            : "w-full",
        )}
      >
        <div
          data-weather-controls
          className={cn(
            "rounded-xl border border-neutral-200 p-2 text-neutral-900 sm:p-2.5",
            bare
              ? "pointer-events-auto bg-white/90 shadow-lg backdrop-blur"
              : "bg-white shadow-sm",
          )}
        >

            {isLoading && (
              <p className="text-center text-xs text-neutral-500">Lade Winddaten …</p>
            )}
            {error && (
              <p className="text-center text-xs text-red-600">
                Winddaten konnten nicht geladen werden.
              </p>
            )}
            {data && frames.length === 0 && !isLoading && (
              <p className="text-center text-xs text-neutral-500">
                {data.warning ?? "Keine Prognosedaten verfügbar."}
              </p>
            )}

            {data && frames.length > 0 && idx !== null && (
              <div className="flex items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={() => setPlaying((p) => !p)}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-white shadow-sm transition hover:brightness-110 sm:h-7 sm:w-7"
                  style={{ background: BRAND, borderColor: BRAND }}
                  aria-label={playing ? "Pause" : "Play"}
                >
                  {playing ? <Pause className="h-4 w-4 sm:h-3.5 sm:w-3.5" /> : <Play className="h-4 w-4 translate-x-px sm:h-3.5 sm:w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => { setPlaying(false); setIdx((cur) => Math.max(0, (cur ?? 0) - 1)); }}
                  className="hidden sm:inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50 sm:h-7 sm:w-7"
                  aria-label="Vorheriger Frame"
                >
                  <ChevronLeft className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                </button>
                <div className="min-w-0 flex-1">
                  <FilmstripTimeline
                    frames={frames.map((f) => ({ ms: Date.parse(f.t) }))}
                    idx={idx ?? 0}
                    isMobile={isMobile}
                    playing={playing}
                    color={BRAND}
                    bandMode="forecast-only"
                    ariaLabel="Windprognose-Zeit"
                    formatBubble={fmtBubble}
                    onChange={(i: number) => { setIdx(i); setPlaying(false); }}
                  />
                </div>

                <button
                  type="button"
                  onClick={() => { setPlaying(false); setIdx((cur) => Math.min(frames.length - 1, (cur ?? 0) + 1)); }}
                  className="hidden sm:inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50 sm:h-7 sm:w-7"
                  aria-label="Nächster Frame"
                >
                  <ChevronRight className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                </button>

                <Popover>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50 sm:h-7 sm:w-7"
                      aria-label="Einstellungen"
                    >
                      <Settings className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent
                    data-weather-controls
                    side="top"
                    align="end"
                    sideOffset={8}
                    collisionPadding={12}
                    className="z-[1000] w-64 border-neutral-200 bg-white p-3 text-neutral-900 shadow-xl"
                  >
                    <div className="space-y-3">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <label htmlFor="wind-arrows-toggle" className="text-[11px] font-semibold text-neutral-600">
                            Windpfeile
                          </label>
                          <Switch
                            id="wind-arrows-toggle"
                            checked={arrowsOn}
                            onCheckedChange={setArrowsOn}
                          />
                        </div>
                        <p className="mt-1 text-[10px] text-neutral-500">Pfeile werden ab Zoom 11 sichtbar.</p>
                      </div>
                      <div>
                        <p className="mb-1.5 text-[11px] font-semibold text-neutral-600">Geschwindigkeit</p>
                        <div className="inline-flex w-full items-center rounded-full border border-neutral-200 bg-white p-0.5">
                          {[1, 2, 5, 10].map((s) => {
                            const active = speed === s;
                            return (
                              <button
                                key={s}
                                type="button"
                                onClick={() => setSpeed(s)}
                                className={cn(
                                  "flex-1 rounded-full px-2 py-1 text-[11px] font-semibold transition",
                                  active ? "text-white shadow-sm" : "text-neutral-600 hover:text-neutral-900",
                                )}
                                style={active ? { background: BRAND } : undefined}
                              >
                                {s}×
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </PopoverContent>
                </Popover>
              </div>
            )}
          </div>
        </div>
      )}


      {data && (
        <SourceFooter map data="MeteoSchweiz, Open-Meteo" className="px-3 sm:px-0" updated={new Intl.DateTimeFormat("de-CH", {
          timeZone: "Europe/Zurich", hour: "2-digit", minute: "2-digit",
        }).format(new Date(data.generatedAt))}>
          {data.warning ? ` · Hinweis: ${data.warning}` : ""}
        </SourceFooter>
      )}
    </div>
  );
}


/** Öffentliche Variante mit Fehler-Auffangbereich (keine weisse Seite). */
export const WindMap = withErrorBoundary(WindMapInner, "Die Windkarte", 480);
