import { withErrorBoundary } from "@/components/app-error-boundary";
import { SourceFooter } from "@/components/source-footer";
import { ForeignReliefLayers } from "./foreign-relief-layers";
import { RadarPageGradient } from "./radar-page-gradient";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { useIsMobile } from "@/hooks/use-mobile";
import { toast } from "sonner";

import { useQuery } from "@tanstack/react-query";
import {
  MapContainer,
  GeoJSON,
  Marker,
  TileLayer,
  useMap,
} from "react-leaflet";
import { MapGrabber, dockBtn, DOCK_CLASS } from "./map-dock";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { attachCanvasZoomAnim, detachCanvasZoomAnim } from "./canvas-zoom-anim";
import { boltJitter, boltSvg, BOLT_RADAR, LIGHTNING_ENABLED } from "./lightning-bolt";
import type { Feature, FeatureCollection, Polygon } from "geojson";
import { REGION, LAKE, LAKE_FULL, SWITZERLAND, THURGAU, OUTSIDE_MASK, REGION_OUTLINE, OUTSIDE_CH_MASK } from "./radar-base-geo";
import { blendPhaseRgb, phaseCore } from "@/lib/phase-blend";
import { Pause, Play, ChevronLeft, ChevronRight, Settings, Clock, Info, Zap, Snowflake, Plus, Minus, LocateFixed } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";



import { type RadarPayload, type RadarFrame } from "@/lib/radar.functions";
import { getLightningStrikes, type LightningStrike } from "@/lib/lightning.functions";
import { advectFramesQuery, d2FramesQuery, radarFramesQuery } from "@/lib/map-queries";
import { D2_REASON_TEXT, mergeD2Frames, NOWCAST_STANDARD_TEXT, type D2Status } from "@/lib/d2-frames";
import { ADVECT_REASON_TEXT, advectedOnly, mergeAdvectFrames, type AdvectStatus } from "@/lib/advect-frames";
import { cn } from "@/lib/utils";
import { FilmstripTimeline } from "./filmstrip-timeline";
import {
  advancePlayback, playbackSample, buildTimelineSteps, nextModelHour, radarNowMs, type PlaybackPosition,
  advanceFluid, createPlayhead, fluidSegment, FLUID_SPEEDS, type FluidState,
  FORECAST_ANIMATION_DEFAULT, FORECAST_ANIMATION_KEY, FORECAST_ANIMATION_OPTIONS, originalStepMs, parseForecastAnimation, type ForecastAnimationMode,
  FLUID_HOUR_MS, HOLD_HOUR_MS, HOLD_TRANSITIONS, HOLD_TRANSITION_DEFAULT, HOLD_TRANSITION_KEY, holdShownMs, parseHoldTransition, naturalShownMs,
  SEQUENCE_STEPS, SEQUENCE_STEP_DEFAULT, SEQUENCE_STEP_KEY, parseSequenceStep, sequenceShownMs,
  advectQuarterMs, FLUID_QUARTER_MS,
  HYBRID_QUARTERS, HYBRID_QUARTER_DEFAULT, HYBRID_QUARTER_KEY, hybridHourMs, hybridNowcastMs, hybridShownMs, parseHybridQuarter, measurementLoopFrames,
} from "./radar-playback";
import { RadarFluidLayer, fluidRenderingSupported, type FluidGate, type FluidStats, type FluidStep } from "./radar-fluid-layer";
import { FluidStatsLine } from "./fluid-stats-line";
import { CityMarkers } from "./city-markers";
import { LiveLocationLayer } from "./live-location";
import { requestLivePosition, useLivePosition } from "@/lib/live-position";
import { sampleRadarBand } from "./forecast-edge-sampling";
import { attenuateRadarBand } from "@/lib/radar-nowcast";
import { PrecipParticlesLayer } from "./precip-particles-layer";
import { PHASE_FZRA, PHASE_RAIN, PHASE_SLEET, PHASE_SNOW, createMask, createMaskStore, maskCode, type PrecipMask, type PrecipMaskStore } from "@/lib/precip-particles";
import { SCALE, DISPLAY_SCALE, EMBED_DISPLAY_SCALE, SNOW_SCALE, SLEET_SCALE, FZRA_SCALE, phaseFromAlpha } from "@/lib/radar-palette";

const RadarPaletteContext = createContext(EMBED_DISPLAY_SCALE);
// Nur das App-Radar: Ablage für das Abbild der Niederschlagsflächen, über dem
// die bewegten Flocken und Tropfen erscheinen. Ohne Ablage bleiben die festen Zeichen.
const PrecipMaskContext = createContext<PrecipMaskStore | null>(null);
const FRAME_MASKS = new WeakMap<HTMLCanvasElement, PrecipMask>();





const BRAND = "#2561a1";

/** Externe Seiten dürfen den Speicher sperren; Einstellungen sind dann einfach nicht persistent. */
function readRadarPreference(key: string): string | null {
  if (typeof window === "undefined") return null;
  try { return window.localStorage.getItem(key); } catch { return null; }
}
function writeRadarPreference(key: string, value: string): void {
  try { window.localStorage.setItem(key, value); } catch { /* eingebettete Seite ohne Speicherzugriff */ }
}

const MEASUREMENT_COLOR = "#1f7a3a";
const FORECAST_COLOR = BRAND;
const FILMSTRIP_MEASUREMENT_COLOR = "#9ca3af";
const FILMSTRIP_FORECAST_COLOR = BRAND;



// Niederschlags-Farbskala (mm/h) — MeteoSchweiz-CombiPrecip-Reset.
// MUSS exakt zu PRECIP_SCALE in scripts/ingest_radar.py passen
// (gleiche Schwellen + RGBA), damit Messung-PNG und Forecast-Canvas
// identisch aussehen. Alpha hier 0..1; die finale Deckkraft setzt die
// einheitliche ImageOverlay-/Canvas-`opacity` im Frontend.

// Weichere Anzeige-Palette (gleiche Schwellen/Alpha wie SCALE, aber weniger
// gesättigt — Stilvorlage: pastellige Schneefarben wie in der MCH-App).
// SCALE bleibt die Decode-Referenz zu den PNG-Farben; nur die Darstellung
// wird über DISPLAY_SCALE gefärbt.

function colorFor(mmh: number, displayScale: typeof DISPLAY_SCALE): [number, number, number, number] {
  // Quantisierte harte Bänder — gibt scharfe Iso-Konturen wie auf MCH-CombiPrecip.
  if (mmh < displayScale[0].mmh) return [0, 0, 0, 0];
  let band = displayScale[0];
  for (let i = displayScale.length - 1; i >= 0; i--) {
    if (mmh >= displayScale[i].mmh) {
      band = displayScale[i];
      break;
    }
  }
  return [band.rgb[0], band.rgb[1], band.rgb[2], band.a];
}








// Schnee-Farbskala (mm/h Wasser-Äquivalent) — stark entsättigt, damit
// Schnee nicht mit dem Violett bei Starkregen (≥80 mm/h) verwechselt wird.

// Schneeregen (Mischphase, 30–70 % Schneeanteil): Graublau, nach Intensität.
function sleetRgbFor(mmh: number): [number, number, number] {
  return mmh >= SLEET_SCALE[1].mmh ? SLEET_SCALE[1].rgb : SLEET_SCALE[0].rgb;
}
function sleetColorFor(mmh: number): [number, number, number, number] {
  return [...sleetRgbFor(mmh), 0.85];
}

// Gefrierender Regen (Glatteis): kräftiges Rosa-Rot mit weissen Tropfen,
// damit die Gefahr sofort auffällt.
function fzraRgbFor(mmh: number): [number, number, number] {
  return mmh >= FZRA_SCALE[1].mmh ? FZRA_SCALE[1].rgb : FZRA_SCALE[0].rgb;
}

// Testweise: gut sichtbare Schneeflocken (Stern mit 8 Armen) in Schneeflächen.
// Ein/Aus über Button; Modulvariable, Overlays werden beim Umschalten neu gemountet.
let FLAKES_ON = true;
const FLAKE_RGB: [number, number, number] = [255, 255, 255];
function isFlakePixel(x: number, y: number, cell = 11, arm = 2): boolean {
  if (!FLAKES_ON) return false;
  // Regelmässiges, versetztes Raster (jede zweite Reihe um halbe Zelle verschoben).
  const cy = Math.floor(y / cell);
  const xs = x + (cy & 1 ? Math.floor(cell / 2) : 0);
  const cx = Math.floor(xs / cell);
  const c = Math.floor(cell / 2);
  const dx = (xs - cx * cell) - c;
  const dy = (y - cy * cell) - c;
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (Math.max(ax, ay) > arm) return false;
  return dx === 0 || dy === 0 || ax === ay;
}

// Schneeregen: weisse Tropfen in der Türkis-Fläche (Mischung aus
// Flocken und Tropfen). Gleicher Ein/Aus-Zustand wie die Flocken.
const DROP_RGB: [number, number, number] = [255, 255, 255];
function isDropPixel(x: number, y: number, cell = 18): boolean {
  if (!FLAKES_ON) return false;
  const cy = Math.floor(y / cell);
  const xs = x + (cy & 1 ? Math.floor(cell / 2) : 0);
  const cx = Math.floor(xs / cell);
  const c = Math.floor(cell / 2);
  const dx = (xs - cx * cell) - c;
  const dy = (y - cy * cell) - c;
  // Tropfen: schlanke Spitze oben, runder Bauch — ca. 3 px breit, 5 px hoch.
  if (dy === -2 || dy === -1) return dx === 0;
  if (dy === 0 || dy === 1) return Math.abs(dx) <= 1;
  if (dy === 2) return dx === 0;
  return false;
}

// Schneeregen als Gemisch: Tropfen und Flocken abwechselnd im versetzten
// Raster (Schachbrett der Zellen).
function isSleetMarkPixel(x: number, y: number, cell = 18): boolean {
  if (!FLAKES_ON) return false;
  const cy = Math.floor(y / cell);
  const xs = x + (cy & 1 ? Math.floor(cell / 2) : 0);
  const cx = Math.floor(xs / cell);
  return (cx + cy) & 1 ? isFlakePixel(x, y, cell, 2) : isDropPixel(x, y, cell);
}

// Phasen-Kodierung im PNG-Alpha — MUSS zu scripts/_phase.py passen.
// 245/255 = Regen, 230 = Schneeregen, 215 = Schnee.
// Nur exakte Codes (±3) zählen — 235/245/255 sind Regenstufen (sonst
// würde die schwächste Prognose-Stufe als Schneeregen-Saum erscheinen).

function snowColorFor(mmh: number): [number, number, number, number] {
  if (mmh < SNOW_SCALE[0].mmh) return [0, 0, 0, 0];
  for (let i = SNOW_SCALE.length - 1; i >= 0; i--) {
    if (mmh >= SNOW_SCALE[i].mmh) {
      const [r, g, b] = SNOW_SCALE[i].rgb;
      const a = 0.85;
      return [r, g, b, a];
    }
  }
  return [0, 0, 0, 0];
}


const regionBounds: L.LatLngBoundsExpression = [
  [47.4744785, 9.1771913],
  [47.6392538, 9.4773698],
];

// Exakt die Daten-Bbox: so liegt die harte Datenkante immer knapp aussen am
// Kartenrand und wirkt nicht abgeschnitten.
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
    update();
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

function toLeafletBounds(bounds: L.LatLngBoundsExpression): L.LatLngBounds {
  return bounds instanceof L.LatLngBounds
    ? bounds
    : L.latLngBounds(bounds as L.LatLngExpression[]);
}

function StableImageOverlay({
  url,
  bounds,
  opacity,
  zIndex,
  className,
}: {
  url: string;
  bounds: L.LatLngBoundsExpression;
  opacity: number;
  zIndex?: number;
  className?: string;
}) {
  const map = useMap();
  const overlayRef = useRef<L.ImageOverlay | null>(null);
  const latestUrlRef = useRef(url);

  useEffect(() => {
    const overlay = L.imageOverlay(url, toLeafletBounds(bounds), { opacity, zIndex, className }).addTo(map);
    overlayRef.current = overlay;
    latestUrlRef.current = url;
    return () => {
      overlay.remove();
      overlayRef.current = null;
    };
    // Leaflet layer stays mounted; frame changes use setUrl after preload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);

  useEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    overlay.setBounds(toLeafletBounds(bounds));
    overlay.setOpacity(opacity);
    if (typeof zIndex === "number") overlay.setZIndex(zIndex);
  }, [bounds, opacity, zIndex]);

  useEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay || latestUrlRef.current === url) return;
    let cancelled = false;
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      if (cancelled) return;
      latestUrlRef.current = url;
      overlay.setUrl(url);
    };
    // Ein Ladefehler ist kein leeres Bild: bisherige Darstellung behalten und
    // zweimal nachladen, bevor die Ebene auf die fehlende Adresse wechselt.
    let attempt = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    img.onerror = () => {
      if (cancelled) return;
      if (attempt < 2) {
        attempt++;
        retryTimer = setTimeout(() => {
          if (cancelled) return;
          img.src = `${url}${url.includes("?") ? "&" : "?"}retry=${attempt}`;
        }, 3000);
        return;
      }
      latestUrlRef.current = url;
      overlay.setUrl(url);
    };
    img.src = url;
    if (img.complete) {
      latestUrlRef.current = url;
      overlay.setUrl(url);
    }
    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [url]);

  return null;
}



function nearestFrameIndexForMs(frames: RadarFrame[], targetMs: number): number {
  if (frames.length === 0) return 0;
  let best = 0;
  let bestDt = Infinity;
  for (let i = 0; i < frames.length; i++) {
    const dt = Math.abs(Date.parse(frames[i].t) - targetMs);
    if (dt < bestDt) {
      bestDt = dt;
      best = i;
    }
  }
  return best;
}

function bracketFramesForMs(
  frames: RadarFrame[],
  targetMs: number,
  predicate?: (frame: RadarFrame) => boolean,
): { frame: RadarFrame | null; nextFrame: RadarFrame | null; progress: number } {
  const eligible = predicate ? frames.filter(predicate) : frames;
  if (eligible.length === 0) return { frame: null, nextFrame: null, progress: 0 };
  if (eligible.length === 1) return { frame: eligible[0], nextFrame: null, progress: 0 };

  const firstMs = Date.parse(eligible[0].t);
  if (targetMs <= firstMs) return { frame: eligible[0], nextFrame: eligible[1], progress: 0 };

  const last = eligible[eligible.length - 1];
  const lastMs = Date.parse(last.t);
  if (targetMs >= lastMs) return { frame: last, nextFrame: null, progress: 0 };

  for (let i = 0; i < eligible.length - 1; i++) {
    const a = eligible[i];
    const b = eligible[i + 1];
    const aMs = Date.parse(a.t);
    const bMs = Date.parse(b.t);
    if (targetMs >= aMs && targetMs < bMs) {
      const span = Math.max(1, bMs - aMs);
      return {
        frame: a,
        nextFrame: b,
        progress: Math.max(0, Math.min(1, (targetMs - aMs) / span)),
      };
    }
  }

  const idx = nearestFrameIndexForMs(eligible, targetMs);
  return { frame: eligible[idx], nextFrame: eligible[idx + 1] ?? null, progress: 0 };
}

function timelineStateForMs(
  frames: RadarFrame[],
  renderMs: number,
) {
  const all = bracketFramesForMs(frames, renderMs);
  const displayIdx = nearestFrameIndexForMs(frames, renderMs);

  return {
    renderMs,
    displayIdx,
    frame: all.frame,
    nextFrame: all.nextFrame,
    progress: all.progress,
  };
}

/**
 * Canvas-Overlay-Layer, der ein Niederschlags-Grid mit bilinearer Interpolation
 * über die Karte rendert. Updates per setFrame() ohne Layer-Neuaufbau.
 */
function PrecipOverlay({
  payload,
  frame,
  nextFrame,
  progress,
  opacity = 1,
  prewarmFrames,
}: {
  payload: RadarPayload;
  frame: RadarFrame | null;
  nextFrame?: RadarFrame | null;
  progress?: number;
  opacity?: number;
  prewarmFrames?: RadarFrame[];
}) {
  const displayScale = useContext(RadarPaletteContext);
  const map = useMap();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const layerRef = useRef<L.Layer | null>(null);
  const maskStore = useContext(PrecipMaskContext);
  const maskOwner = useRef({}).current;
  const opacityRef = useRef(opacity);
  opacityRef.current = opacity;
  useEffect(() => () => maskStore?.clear(maskOwner), [maskStore, maskOwner]);

  // Advektives Resampling wurde entfernt — pro Framepaar wechselnde Shift-
  // Vektoren liessen die Prognose-Bänder sichtbar wackeln. Jetzt wird nur noch
  // die Intensität der beiden benachbarten Datenframes interpoliert.




  // Canvas-Layer einmalig anlegen.
  useEffect(() => {
    const CanvasLayer = L.Layer.extend({
      onAdd(this: L.Layer & { _canvas?: HTMLCanvasElement }) {
        const pane = map.getPanes().overlayPane;
        const cv = L.DomUtil.create("canvas", "radar-canvas") as HTMLCanvasElement;
        cv.style.position = "absolute";
        cv.style.pointerEvents = "none";
        cv.style.willChange = "transform";
        cv.style.opacity = "1";
        cv.style.zIndex = "440";
        // Beide Layer (Messung-Fallback und Prognose) bekommen denselben
        // leichten Kontrast wie das MCH-PNG (.mch-precip), damit Farbskala
        // und Wahrnehmung über alle Quellen hinweg konsistent bleiben.
        cv.style.filter = "contrast(1.05)";
        (cv.style as unknown as { imageRendering: string }).imageRendering = "auto";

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

  // Frame-Canvas-Cache: pro Frame wird das fertige Low-Res-Bild einmal
  // gerendert und gecacht; Scrub/Play blittet nur noch. Optik unverändert.
  const cacheRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const viewKeyRef = useRef<string>("");
  const lookupRef = useRef<{
    key: string;
    lowW: number;
    lowH: number;
    fx: Float32Array;
    fy: Float32Array;
    valid: Uint8Array;
    contourScale?: Float32Array;
  } | null>(null);
  const CACHE_MAX = 512;

  // Timeline-Refs: nextFrame + progress werden pro Animation-Tick als Prop
  // gesetzt; redrawRef liest sie über Refs, damit Play/Scrub dieselbe
  // kontinuierliche Zeitachse nutzen.
  const nextFrameRef = useRef<RadarFrame | null>(null);
  const progressRef = useRef<number>(0);
  


  const redrawRef = useRef<() => void>(() => {});
  const redrawScheduledRef = useRef<number | null>(null);
  function redraw() {
    if (redrawScheduledRef.current !== null) return;
    redrawScheduledRef.current = requestAnimationFrame(() => {
      redrawScheduledRef.current = null;
      redrawRef.current();
    });
  }
  // Cache-Invalidierung passiert im Redraw über den View-Key (Zoom, Grösse,
  // DPR, Center). Ein Leeren bereits bei `zoomstart`/`movestart` würde das
  // Bild während der Bewegung entwerten und den Redraw danach verzögern.


  redrawRef.current = () => {
    const cv = canvasRef.current;
    if (!cv || !frame) return;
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
    ctx.clearRect(0, 0, cv.width, cv.height);

    const { gridLat, gridLon } = payload;
    const nLat = gridLat.length;
    const nLon = gridLon.length;
    // Prognose- und Mess-Frames werden identisch gerendert: keine zusätzliche
    // Glättung für die Prognose, damit Kanten und Bandgrössen gleich wirken.
    const rawVals = frame.values;
    const rawSnow = frame.snowValues;
    const vals = rawVals;
    const snowVals = rawSnow;

    if (!vals || vals.length === 0) { maskStore?.clear(maskOwner); return; }

    // Weicher Übergang zum nächsten Feld: rein gewichtete Mischung der
    // Intensitäten (keine Geometrieverformung, keine geschätzte Bewegung).
    // `progress` liefert bereits die Fade-Gewichtung (0 = Feld hält stabil).
    const nf = nextFrameRef.current;
    const QSTEPS = 24;
    const nextValsRaw =
      nf && Array.isArray(nf.values) && nf.values.length === vals.length ? nf.values : null;
    const wRaw = Math.max(0, Math.min(1, progressRef.current || 0));
    const blendW = nextValsRaw ? Math.round(wRaw * QSTEPS) / QSTEPS : 0;
    const nextVals = blendW > 0 ? nextValsRaw : null;
    const nextSnow =
      nextVals && nf && Array.isArray(nf.snowValues) && nf.snowValues.length === vals.length
        ? nf.snowValues
        : null;
    const STEP = 2;
    const lowWForView = Math.max(1, Math.ceil(size.x / STEP));
    const lowHForView = Math.max(1, Math.ceil(size.y / STEP));

    // View-Key — Cache invalidiert bei Pan/Zoom/Resize/DPR-Wechsel.
    const center = map.getCenter();
    const viewKey = `${map.getZoom()}|${size.x}x${size.y}|${dpr}|${center.lat.toFixed(4)}|${center.lng.toFixed(4)}|${STEP}`;
    if (viewKey !== viewKeyRef.current) {
      cacheRef.current.clear();
      lookupRef.current = null;
      viewKeyRef.current = viewKey;
    }

    let lookup = lookupRef.current;
    if (!lookup || lookup.key !== viewKey) {
      const fx = new Float32Array(lowWForView * lowHForView);
      const fy = new Float32Array(lowWForView * lowHForView);
      const valid = new Uint8Array(lowWForView * lowHForView);

      for (let ly = 0; ly < lowHForView; ly++) {
        for (let lx = 0; lx < lowWForView; lx++) {
          const cell = ly * lowWForView + lx;
          const px = lx * STEP;
          const py = ly * STEP;
          const ll = map.containerPointToLatLng([px, py]);
          const fxRaw = ((ll.lng - gridLon[0]) / (gridLon[nLon - 1] - gridLon[0])) * (nLon - 1);
          const fyRaw = ((ll.lat - gridLat[0]) / (gridLat[nLat - 1] - gridLat[0])) * (nLat - 1);
          const BUFFER = 3;
          if (fxRaw < -BUFFER || fxRaw > nLon - 1 + BUFFER) continue;
          if (fyRaw < -BUFFER || fyRaw > nLat - 1 + BUFFER) continue;
          fx[cell] = fxRaw;
          fy[cell] = fyRaw;
          valid[cell] = 1;
        }
      }
      lookup = { key: viewKey, lowW: lowWForView, lowH: lowHForView, fx, fy, valid };
      lookupRef.current = lookup;
    }


    const cacheKey = `${frame.t}|${frame.source ?? ""}${
      nextVals ? `>${nf?.t ?? ""}@${blendW}` : ""
    }`;
    let off = cacheRef.current.get(cacheKey) ?? null;
    let lowW: number;
    let lowH: number;

    if (off) {
      // LRU-Touch.
      cacheRef.current.delete(cacheKey);
      cacheRef.current.set(cacheKey, off);
      lowW = off.width;
      lowH = off.height;
    } else {
      lowW = lookup.lowW;
      lowH = lookup.lowH;
      const mask = maskStore ? createMask(size.x, size.y, 8) : null;

      const img = ctx.createImageData(lowW, lowH);
      const data = img.data;

      // Catmull-Rom-Sampling (bikubisch, separabel).
      //
      // WICHTIG (dauerhafte Vorgabe): Grid-Frames der Prognose dürfen nie
      // blockig erscheinen. Bilineare Interpolation über das grobe Modellgitter
      // erzeugt sichtbare Rechteckkanten — deshalb hier durchgehend Catmull-Rom.
      const at = (arr: number[], x: number, y: number) => {
        const cx = x < 0 ? 0 : x > nLon - 1 ? nLon - 1 : x;
        const cy = y < 0 ? 0 : y > nLat - 1 ? nLat - 1 : y;
        return arr[cy * nLon + cx] ?? 0;
      };
      const cubic = (p0: number, p1: number, p2: number, p3: number, t: number) => {
        const t2 = t * t;
        const t3 = t2 * t;
        return (
          p0 * (-0.5 * t3 + t2 - 0.5 * t) +
          p1 * (1.5 * t3 - 2.5 * t2 + 1) +
          p2 * (-1.5 * t3 + 2 * t2 + 0.5 * t) +
          p3 * (0.5 * t3 - 0.5 * t2)
        );
      };
      const sampleAt = (arr: number[], fx: number, fy: number) => {
        if (fx < -1 || fx > nLon || fy < -1 || fy > nLat) return 0;
        const x1 = Math.floor(fx);
        const y1 = Math.floor(fy);
        const tx = fx - x1;
        const ty = fy - y1;
        const rows: number[] = [];
        for (let dy = -1; dy <= 2; dy++) {
          const yy = y1 + dy;
          rows.push(
            cubic(
              at(arr, x1 - 1, yy),
              at(arr, x1, yy),
              at(arr, x1 + 1, yy),
              at(arr, x1 + 2, yy),
              tx,
            ),
          );
        }
        const v = cubic(rows[0], rows[1], rows[2], rows[3], ty);
        return v > 0 ? v : 0;
      };


      for (let ly = 0; ly < lowH; ly++) {
        for (let lx = 0; lx < lowW; lx++) {
          const cell = ly * lowW + lx;
          if (!lookup.valid[cell]) continue;
          const fxRaw = lookup.fx[cell];
          const fyRaw = lookup.fy[cell];

          const sx = fxRaw;
          const sy = fyRaw;

          let v = sampleAt(vals, sx, sy);
          if (nextVals) v = v * (1 - blendW) + sampleAt(nextVals, sx, sy) * blendW;

          const minV = 0.1;
          if (v < minV) continue;

          let snowFrac = 0;
          if (snowVals) {
            let sv = sampleAt(snowVals, sx, sy);
            if (nextSnow) sv = sv * (1 - blendW) + sampleAt(nextSnow, sx, sy) * blendW;
            if (v >= 0.1 && sv >= 0.05) snowFrac = Math.max(0, Math.min(1, sv / 0.7 / v));
          }
          if (mask && (lx & 3) === 0 && (ly & 3) === 0) {
            mask.data[(ly >> 2) * mask.w + (lx >> 2)] = maskCode(snowFrac > 0.7 ? PHASE_SNOW : snowFrac > 0.3 ? PHASE_SLEET : PHASE_RAIN, v);
            mask.any = true;
          }

          const [r, g, b, a] = snowFrac > 0.7
            ? isFlakePixel(lx, ly) ? [...FLAKE_RGB, 0.95] : snowColorFor(v)
            : snowFrac > 0.3
              ? isSleetMarkPixel(lx, ly) ? [...DROP_RGB, 0.95] : sleetColorFor(v)
              : colorFor(v, displayScale);
          if (a === 0) continue;
          const alpha = Math.round(a * 255);
          if (alpha === 0) continue;
          const idx = (ly * lowW + lx) * 4;
          data[idx] = r;
          data[idx + 1] = g;
          data[idx + 2] = b;
          data[idx + 3] = alpha;
        }
      }

      off = document.createElement("canvas");
      off.width = lowW;
      off.height = lowH;
      const offCtx = off.getContext("2d");
      if (!offCtx) return;
      offCtx.putImageData(img, 0, 0);
      if (mask) FRAME_MASKS.set(off, mask);

      cacheRef.current.set(cacheKey, off);
      while (cacheRef.current.size > CACHE_MAX) {
        const firstKey = cacheRef.current.keys().next().value;
        if (firstKey === undefined) break;
        cacheRef.current.delete(firstKey);
      }
    }

    // Crossfade/Optical-Flow-Blend deaktiviert — Prognose wechselt hart wie die Messung.

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(off, 0, 0, lowW, lowH, 0, 0, size.x, size.y);
    ctx.restore();
    if (maskStore) {
      if (opacityRef.current > 0) maskStore.publish(maskOwner, FRAME_MASKS.get(off) ?? null);
      else maskStore.clear(maskOwner);
    }
  };


  // Frame off-screen rendern und in `cacheRef` ablegen (ohne sichtbare Canvas
  // anzufassen). Wird vom Pre-Warm verwendet, damit Scrub/Play später nur
  // noch blitten — kein Lazy-Render-Stocker beim ersten Anzeigen eines Frames.
  const buildOffscreenRef = useRef<(f: RadarFrame) => HTMLCanvasElement | null>(() => null);
  buildOffscreenRef.current = (f: RadarFrame): HTMLCanvasElement | null => {
    const lookup = lookupRef.current;
    if (!lookup) return null;
    const cacheKey = `${f.t}|${f.source ?? ""}`;
    const existing = cacheRef.current.get(cacheKey);
    if (existing) return existing;
    const { gridLat, gridLon } = payload;
    const nLat = gridLat.length;
    const nLon = gridLon.length;
    // Identische Optik für Messung und Prognose — keine Zusatzglättung.

    const rawVals = f.values;
    const rawSnow = f.snowValues;
    if (!rawVals || rawVals.length === 0) return null;
    const vals = rawVals;
    const snowVals = rawSnow;

    if (!vals || vals.length === 0) return null;
    const lowW = lookup.lowW;
    const lowH = lookup.lowH;
    const off = document.createElement("canvas");
    off.width = lowW;
    off.height = lowH;
    const offCtx = off.getContext("2d");
    if (!offCtx) return null;
    const img = offCtx.createImageData(lowW, lowH);
    const data = img.data;
    const viewSize = map.getSize();
    const mask = maskStore ? createMask(viewSize.x, viewSize.y, 8) : null;
    const sampleAt = (arr: number[], fx: number, fy: number) => {
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const x1 = x0 + 1;
      const y1 = y0 + 1;
      const txL = fx - x0;
      const tyL = fy - y0;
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
        v00 * (1 - txL) * (1 - tyL) +
        v01 * txL * (1 - tyL) +
        v10 * (1 - txL) * tyL +
        v11 * txL * tyL
      );
    };
    for (let ly = 0; ly < lowH; ly++) {
      for (let lx = 0; lx < lowW; lx++) {
        const cell = ly * lowW + lx;
        if (!lookup.valid[cell]) continue;
        const fxRaw = lookup.fx[cell];
        const fyRaw = lookup.fy[cell];
        const sx = fxRaw;
        const sy = fyRaw;
        let v = sampleAt(vals, sx, sy);
        const minV = 0.1;
        if (v < minV) continue;
        let snowFrac = 0;
        if (snowVals) {
          const sv = sampleAt(snowVals, sx, sy);
          if (v >= 0.1 && sv >= 0.05) snowFrac = Math.max(0, Math.min(1, sv / 0.7 / v));
        }
        if (mask && (lx & 3) === 0 && (ly & 3) === 0) {
          const mi = (ly >> 2) * mask.w + (lx >> 2);
          if (mi < mask.data.length) {
            mask.data[mi] = maskCode(snowFrac > 0.7 ? PHASE_SNOW : snowFrac > 0.3 ? PHASE_SLEET : PHASE_RAIN, v);
            mask.any = true;
          }
        }
        const [r, g, b, a] = snowFrac > 0.7
          ? isFlakePixel(lx, ly) ? [...FLAKE_RGB, 0.95] : snowColorFor(v)
          : snowFrac > 0.3
            ? isSleetMarkPixel(lx, ly) ? [...DROP_RGB, 0.95] : sleetColorFor(v)
            : colorFor(v, displayScale);
        if (a === 0) continue;
        const alpha = Math.round(a * 255);
        if (alpha === 0) continue;
        const px = (ly * lowW + lx) * 4;
        data[px] = r;
        data[px + 1] = g;
        data[px + 2] = b;
        data[px + 3] = alpha;
      }
    }
    offCtx.putImageData(img, 0, 0);
    if (mask) FRAME_MASKS.set(off, mask);
    cacheRef.current.set(cacheKey, off);
    while (cacheRef.current.size > CACHE_MAX) {
      const firstKey = cacheRef.current.keys().next().value;
      if (firstKey === undefined) break;
      cacheRef.current.delete(firstKey);
    }
    return off;
  };


  // Frame-/Payload-Wechsel neu zeichnen.
  useEffect(() => {
    redraw();
  }, [frame, payload]);

  // Pre-Warm: nach Map-Idle alle Cadence-Frames off-screen vorberechnen,
  // damit Scrubbing/Play instant blittet (kein Lazy-Render). Bricht ab,
  // sobald die View wechselt (movestart/zoomstart leert den Cache).
  useEffect(() => {
    if (!prewarmFrames || prewarmFrames.length === 0) return;
    let cancelled = false;
    let idleHandle: number | null = null;
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;

    const w = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (h: number) => void;
    };
    const schedule = (cb: () => void) => {
      if (w.requestIdleCallback) {
        idleHandle = w.requestIdleCallback(cb, { timeout: 200 });
      } else {
        timeoutHandle = setTimeout(cb, 0);
      }
    };
    const clearScheduled = () => {
      if (idleHandle !== null && w.cancelIdleCallback) {
        w.cancelIdleCallback(idleHandle);
        idleHandle = null;
      }
      if (timeoutHandle !== null) {
        clearTimeout(timeoutHandle);
        timeoutHandle = null;
      }
    };

    let i = 0;
    const step = () => {
      if (cancelled) return;
      // Warten bis Lookup-Tabelle steht (nach erstem redraw).
      if (!lookupRef.current) {
        timeoutHandle = setTimeout(step, 80);
        return;
      }
      const f = prewarmFrames[i];
      if (f && (f.values?.length ?? 0) > 0) {
        buildOffscreenRef.current(f);
      }
      i++;
      if (i < prewarmFrames.length) {
        schedule(step);
      }
    };

    const start = () => {
      i = 0;
      clearScheduled();
      schedule(step);
    };

    const reset = () => {
      clearScheduled();
      // Cache wird durch zoomstart/movestart-Handler bereits geleert;
      // hier nur neu starten, sobald die Map ruht.
    };

    map.on("movestart zoomstart resize", reset);
    map.on("moveend zoomend", start);
    // Initial nach kurzem Delay (lässt initialen redraw zuerst laufen).
    timeoutHandle = setTimeout(start, 120);

    return () => {
      cancelled = true;
      clearScheduled();
      map.off("movestart zoomstart resize", reset);
      map.off("moveend zoomend", start);
    };
  }, [prewarmFrames, payload, map]);



  // Timeline-Sync: nextFrame/progress in Refs spiegeln und Redraw triggern.
  useEffect(() => {
    nextFrameRef.current = nextFrame ?? null;
    progressRef.current = typeof progress === "number" ? progress : 0;
    redraw();
  }, [nextFrame, progress]);

  // Canvas-Opacity nachziehen.
  useEffect(() => {
    const cv = canvasRef.current;
    if (cv) cv.style.opacity = String(Math.max(0, Math.min(1, opacity)));
    if (maskStore) redraw();
  }, [opacity]);

  return null;
}

/**
 * Messungs-PNG (MCH CombiPrecip) → Canvas-Layer mit identischer Optik wie
 * `PrecipOverlay` der Prognose: PNG wird einmalig zu einem mm/h-Grid decodiert
 * (RGB → nächste SCALE-Bande), beim Rendern bilinear über Lat/Lon gesampelt
 * und mit harten Farbbändern (`colorFor`) gezeichnet. Kein Glätten, kein Blur.
 */
function MeasurementCanvasOverlay({
  url,
  nextUrl,
  blend = 0,
  intensityFactor = 1,
  bounds,
  opacity,
  prefetchUrls,
  phaseUrl,
  phaseBounds,
}: {
  url: string;
  phaseUrl?: string | null;
  phaseBounds?: { minLat: number; maxLat: number; minLon: number; maxLon: number } | null;
  /** Zielfeld des weichen Übergangs (optional). */
  nextUrl?: string | null;
  /** Gewicht von `nextUrl` (0 = nur `url`, 1 = nur `nextUrl`). */
  blend?: number;
  intensityFactor?: number;
  bounds: { minLat: number; maxLat: number; minLon: number; maxLon: number };
  opacity: number;
  prefetchUrls?: string[];
}) {
  const displayScale = useContext(RadarPaletteContext);
  const map = useMap();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const layerRef = useRef<L.Layer | null>(null);
  const maskStore = useContext(PrecipMaskContext);
  const maskOwner = useRef({}).current;
  useEffect(() => () => maskStore?.clear(maskOwner), [maskStore, maskOwner]);
  // `band` = Index der Farbstufe (0 = kein Niederschlag, 1…SCALE.length).
  // Interpolation/Glättung laufen über den Bandindex, nicht über den
  // quantisierten mm/h-Wert — sonst kippen Pixel innerhalb einer Fläche in
  // die Nachbarfarbe (Farbpunkt-Artefakt).
  type DecodedRadar = {
    w: number;
    h: number;
    mmh: Float32Array;
    band: Float32Array;
    /** 0 = Regen, 1 = Schneeregen, 2 = Schnee, 3 = gefrierender Regen (aus PNG-Alpha, siehe scripts/_phase.py). */
    phase: Uint8Array;
    smoothBand?: Float32Array;
  };
  const sourceRef = useRef<DecodedRadar | null>(null);
  const cacheRef = useRef<Map<string, DecodedRadar>>(new Map());
  const DECODE_CACHE_MAX = 96;
  // Unused payload placeholder for redraw signature (kept to avoid churn).
  const payload: RadarPayload | undefined = undefined;
  void payload;


  const redrawRef = useRef<() => void>(() => {});
  const redrawScheduledRef = useRef<number | null>(null);
  function redraw() {
    if (redrawScheduledRef.current !== null) return;
    redrawScheduledRef.current = requestAnimationFrame(() => {
      redrawScheduledRef.current = null;
      redrawRef.current();
    });
  }

  const ensureSmooth = (src: DecodedRadar): Float32Array => {
    if (src.smoothBand) return src.smoothBand;
    const sw = src.w;
    const sh = src.h;
    const smooth = new Float32Array(sw * sh);
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        let sum = 0;
        let cnt = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= sh) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= sw) continue;
            sum += src.band[yy * sw + xx];
            cnt++;
          }
        }
        smooth[y * sw + x] = cnt > 0 ? sum / cnt : 0;
      }
    }
    src.smoothBand = smooth;
    return smooth;
  };

  useEffect(() => {
    const CanvasLayer = L.Layer.extend({
      onAdd(this: L.Layer & { _canvas?: HTMLCanvasElement }) {
        const pane = map.getPanes().overlayPane;
        const cv = L.DomUtil.create("canvas", "radar-canvas") as HTMLCanvasElement;
        cv.style.position = "absolute";
        cv.style.pointerEvents = "none";
        cv.style.willChange = "transform";
        cv.style.zIndex = "460";
        cv.style.filter = "contrast(1.05)";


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

  // PNG → mm/h-Grid decoding mit LRU-Cache pro Quell-URL. Aktuelles und
  // Zielfeld werden beide dekodiert, damit der weiche Übergang ohne
  // Nachladepause (und damit ohne Aufblitzen) läuft.
  useEffect(() => {
    let cancelled = false;
    const retryTimers: ReturnType<typeof setTimeout>[] = [];
    const decode = (u: string, attempt = 0) => {
      const failed = () => {
        if (cancelled) return;
        if (u === url) toast.error("Bild für diese Zeit fehlt – letzte verfügbare Darstellung bleibt sichtbar.", { id: "radar-frame-missing" });
        if (attempt < 2) retryTimers.push(setTimeout(() => decode(u, attempt + 1), 3000));
      };
      const cached = cacheRef.current.get(u);
      if (cached) {
        // Reinsert to mark as recent.
        cacheRef.current.delete(u);
        cacheRef.current.set(u, cached);
        if (u === url) {
          sourceRef.current = cached;
          toast.dismiss("radar-frame-missing");
        }
        redraw();
        return;
      }
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.decoding = "async";
      img.onload = () => {
        if (cancelled) return;
        const cw = img.naturalWidth;
        const ch = img.naturalHeight;
        if (cw <= 1 || ch <= 1) { failed(); return; }
        const c = document.createElement("canvas");
        c.width = cw;
        c.height = ch;
        const cx = c.getContext("2d", { willReadFrequently: true });
        if (!cx) return;
        cx.drawImage(img, 0, 0);
        let data: Uint8ClampedArray;
        try {
          data = cx.getImageData(0, 0, cw, ch).data;
        } catch {
          return;
        }
        const mmh = new Float32Array(cw * ch);
        const band = new Float32Array(cw * ch);
        const phase = new Uint8Array(cw * ch);
        for (let i = 0; i < cw * ch; i++) {
          const o = i * 4;
          const a = data[o + 3];
          if (a < 8) {
            mmh[i] = 0;
            band[i] = 0;
            continue;
          }
          const r = data[o];
          const g = data[o + 1];
          const b = data[o + 2];
          let bestD = Infinity;
          let bestMmh = 0;
          let bestBand = 0;
          for (let si = 0; si < SCALE.length; si++) {
            const s = SCALE[si];
            const dr = r - s.rgb[0];
            const dg = g - s.rgb[1];
            const db = b - s.rgb[2];
            const d = dr * dr + dg * dg + db * db;
            if (d < bestD) {
              bestD = d;
              bestMmh = s.mmh;
              bestBand = si + 1;
            }
          }
          mmh[i] = bestMmh;
          band[i] = bestBand;
          phase[i] = phaseFromAlpha(a);
        }
        const entry = { w: cw, h: ch, mmh, band, phase };
        cacheRef.current.set(u, entry);
        while (cacheRef.current.size > DECODE_CACHE_MAX) {
          const firstKey = cacheRef.current.keys().next().value;
          if (firstKey === undefined) break;
          cacheRef.current.delete(firstKey);
        }
        if (u === url) {
          sourceRef.current = entry;
          toast.dismiss("radar-frame-missing");
        }
        redraw();
      };
      img.onerror = failed;
      img.src = u;
    };
    decode(url);
    if (nextUrl && nextUrl !== url) decode(nextUrl);
    if (phaseUrl) decode(phaseUrl);
    return () => {
      cancelled = true;
      retryTimers.forEach(clearTimeout);
    };
  }, [url, nextUrl, phaseUrl]);




  // Pre-Decode aller bekannten Radar-PNGs, damit Scrubben über alle
  // Messzeitpunkte ohne Lazy-Decode-Stocker läuft. Idle-gescheduled.
  useEffect(() => {
    if (!prefetchUrls || prefetchUrls.length === 0) return;
    let cancelled = false;
    const w = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (h: number) => void;
    };
    let idleHandle: number | null = null;
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    const schedule = (cb: () => void) => {
      if (w.requestIdleCallback) {
        idleHandle = w.requestIdleCallback(cb, { timeout: 400 });
      } else {
        timeoutHandle = setTimeout(cb, 0);
      }
    };

    const decodeOne = (u: string, done: () => void) => {
      if (cancelled) return;
      if (cacheRef.current.has(u)) {
        done();
        return;
      }
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.decoding = "async";
      img.onload = () => {
        if (cancelled) {
          done();
          return;
        }
        const cw = img.naturalWidth;
        const ch = img.naturalHeight;
        if (cw <= 1 || ch <= 1) {
          done();
          return;
        }
        const c = document.createElement("canvas");
        c.width = cw;
        c.height = ch;
        const cx = c.getContext("2d", { willReadFrequently: true });
        if (!cx) {
          done();
          return;
        }
        cx.drawImage(img, 0, 0);
        let data: Uint8ClampedArray;
        try {
          data = cx.getImageData(0, 0, cw, ch).data;
        } catch {
          done();
          return;
        }
        const mmh = new Float32Array(cw * ch);
        const band = new Float32Array(cw * ch);
        const phase = new Uint8Array(cw * ch);
        for (let i = 0; i < cw * ch; i++) {
          const o = i * 4;
          const a = data[o + 3];
          if (a < 8) {
            mmh[i] = 0;
            band[i] = 0;
            continue;
          }
          const r = data[o];
          const g = data[o + 1];
          const b = data[o + 2];
          let bestD = Infinity;
          let bestMmh = 0;
          let bestBand = 0;
          for (let si = 0; si < SCALE.length; si++) {
            const s = SCALE[si];
            const dr = r - s.rgb[0];
            const dg = g - s.rgb[1];
            const db = b - s.rgb[2];
            const d = dr * dr + dg * dg + db * db;
            if (d < bestD) {
              bestD = d;
              bestMmh = s.mmh;
              bestBand = si + 1;
            }
          }
          mmh[i] = bestMmh;
          band[i] = bestBand;
          phase[i] = phaseFromAlpha(a);
        }
        cacheRef.current.set(u, { w: cw, h: ch, mmh, band, phase });
        while (cacheRef.current.size > DECODE_CACHE_MAX) {
          const firstKey = cacheRef.current.keys().next().value;
          if (firstKey === undefined) break;
          cacheRef.current.delete(firstKey);
        }
        done();
      };
      img.onerror = () => done();
      img.src = u;
    };

    let i = 0;
    const step = () => {
      if (cancelled) return;
      if (i >= prefetchUrls.length) return;
      const u = prefetchUrls[i++];
      decodeOne(u, () => {
        if (!cancelled) schedule(step);
      });
    };
    schedule(step);

    return () => {
      cancelled = true;
      if (idleHandle !== null && w.cancelIdleCallback) w.cancelIdleCallback(idleHandle);
      if (timeoutHandle !== null) clearTimeout(timeoutHandle);
    };
  }, [prefetchUrls]);

  // Frame-Cache pro (URL, view-key) — spart Neuberechnung beim Scrub/Play.
  const frameCanvasCacheRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const viewKeyRef = useRef<string>("");
  const FRAME_CACHE_MAX = 64;

  redrawRef.current = () => {
    const cv = canvasRef.current;
    if (!cv) return;
    const cachedA = cacheRef.current.get(url);
    const srcA = cachedA ?? sourceRef.current ?? null;
    const srcBRaw = nextUrl && nextUrl !== url ? cacheRef.current.get(nextUrl) ?? null : null;
    if (!srcA && !srcBRaw) return;

    // Weicher Übergang: rein gewichtete Mischung der Intensitätsfelder in
    // EINER Zeichenfläche. Dadurch bleibt die Farbdichte konstant (kein
    // Aufhellen/Abdunkeln durch gestapelte Halbtransparenzen) und die
    // Geometrie der Flächen wird nicht verformt.
    const QSTEPS = 24;
    let wRaw = Math.max(0, Math.min(1, typeof blend === "number" ? blend : 0));
    if (!srcBRaw) wRaw = 0;
    if (!srcA) wRaw = 1;
    const w = Math.round(wRaw * QSTEPS) / QSTEPS;
    const fieldA = w >= 1 ? null : srcA;
    const fieldB = w <= 0 ? null : srcBRaw;
    if (!fieldA && !fieldB) return;

    const size = map.getSize();
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== size.x * dpr || cv.height !== size.y * dpr) {
      cv.width = size.x * dpr;
      cv.height = size.y * dpr;
      cv.style.width = size.x + "px";
      cv.style.height = size.y + "px";
    }
    const tl = map.containerPointToLayerPoint([0, 0]);
    L.DomUtil.setPosition(cv, tl);
    const ctx = cv.getContext("2d");
    if (!ctx) return;

    const { minLat, maxLat, minLon, maxLon } = bounds;
    // Nowcast: Phase ortsfest am Zielort (Gelände + aktuelle Atmosphäre),
    // nur die Intensität wandert mit der Zugbahn.
    const phaseField = phaseUrl && phaseBounds ? cacheRef.current.get(phaseUrl) ?? null : null;
    const phaseFieldReady = !!phaseField;
    const center = map.getCenter();
    const viewKey = `${map.getZoom()}|${size.x}x${size.y}|${dpr}|${center.lat.toFixed(4)}|${center.lng.toFixed(4)}`;
    if (viewKey !== viewKeyRef.current) {
      frameCanvasCacheRef.current.clear();
      viewKeyRef.current = viewKey;
    }
    // Nowcast-Schritte teilen dieselbe URL und unterscheiden sich nur durch
    // die verschobene Bbox — sie muss Teil des Schlüssels sein.
    const cacheKey = `${fieldA ? url : ""}>${fieldB ? nextUrl : ""}@${
      fieldA && fieldB ? w : 0
    }|${intensityFactor}|${phaseFieldReady ? phaseUrl : ""}|${viewKey}|${minLat.toFixed(5)},${maxLat.toFixed(5)},${minLon.toFixed(5)},${maxLon.toFixed(5)}`;
    // A fallback belongs to a different timestamp, not to the requested URL.
    const canCache = Boolean(cachedA);
    let off = canCache ? frameCanvasCacheRef.current.get(cacheKey) ?? null : null;

    if (!off) {
      // Volle Bildschirmauflösung für scharfe Ränder (keine "Würste").
      const STEP = 1;
      const lowW = Math.max(1, Math.ceil(size.x / STEP));
      const lowH = Math.max(1, Math.ceil(size.y / STEP));
      off = document.createElement("canvas");
      off.width = lowW;
      off.height = lowH;
      const offCtx = off.getContext("2d");
      if (!offCtx) return;
      const img = offCtx.createImageData(lowW, lowH);
      const dArr = img.data;
      const MASK_CELL = 6;
      const mask = maskStore ? createMask(size.x, size.y, MASK_CELL) : null;
      const latSpan = maxLat - minLat;
      const lonSpan = maxLon - minLon;

      // Prognosebilder tragen bereits Radar-Körnung aus dem Ingest — kein
      // zusätzlicher 3×3-Weichzeichner, sonst entstehen glatte „Würste“.
      const isForecastUrl = (u?: string | null) => !!u && u.includes("/forecast/");
      const smoothA = fieldA ? (isForecastUrl(url) ? fieldA.band : ensureSmooth(fieldA)) : null;
      const smoothB = fieldB ? (isForecastUrl(nextUrl) ? fieldB.band : ensureSmooth(fieldB)) : null;
      const sampleField = (
        field: DecodedRadar,
        arr: Float32Array,
        fx: number,
        fy: number,
        forecast: boolean,
      ) => {
        return sampleRadarBand(arr, field.w, field.h, fx, fy, forecast);
      };

      const wA = fieldA && fieldB ? 1 - w : fieldA ? 1 : 0;
      const wB = fieldA && fieldB ? w : fieldB ? 1 : 0;
      const intensityThresholds = SCALE.map((s) => s.mmh);

      // Mercator ist separabel: Länge hängt nur von x, Breite nur von y ab.
      const colLng = new Float64Array(lowW);
      const rowLat = new Float64Array(lowH);
      for (let lx = 0; lx < lowW; lx++) colLng[lx] = map.containerPointToLatLng([lx * STEP, 0]).lng;
      for (let ly = 0; ly < lowH; ly++) rowLat[ly] = map.containerPointToLatLng([0, ly * STEP]).lat;
      // Muster-Koordinaten in 2-px-Einheiten, damit Flocken/Tropfen gleich gross bleiben.
      const PAT = 2 / STEP;
      const phaseScore = (pf: DecodedRadar, fx: number, fy: number) => {
        // Bilineare Interpolation eines Phasen-Indikators (0 Regen, 0.5
        // Schneeregen, 1 Schnee) → glatte, fein aufgelöste Phasengrenzen.
        const ph = pf.phase;
        if (!ph) return 0;
        const x0 = Math.max(0, Math.min(pf.w - 1, Math.floor(fx)));
        const y0 = Math.max(0, Math.min(pf.h - 1, Math.floor(fy)));
        const x1 = Math.min(pf.w - 1, x0 + 1);
        const y1 = Math.min(pf.h - 1, y0 + 1);
        const tx = Math.max(0, Math.min(1, fx - x0));
        const ty = Math.max(0, Math.min(1, fy - y0));
        const s = (p: number) => (p === 2 ? 1 : p === 1 ? 0.5 : 0);
        return (
          s(ph[y0 * pf.w + x0]) * (1 - tx) * (1 - ty) +
          s(ph[y0 * pf.w + x1]) * tx * (1 - ty) +
          s(ph[y1 * pf.w + x0]) * (1 - tx) * ty +
          s(ph[y1 * pf.w + x1]) * tx * ty
        );
      };

      const fzraScore = (pf: DecodedRadar, fx: number, fy: number) => {
        const ph = pf.phase;
        if (!ph) return 0;
        const x0 = Math.max(0, Math.min(pf.w - 1, Math.floor(fx)));
        const y0 = Math.max(0, Math.min(pf.h - 1, Math.floor(fy)));
        const x1 = Math.min(pf.w - 1, x0 + 1);
        const y1 = Math.min(pf.h - 1, y0 + 1);
        const tx = Math.max(0, Math.min(1, fx - x0));
        const ty = Math.max(0, Math.min(1, fy - y0));
        const s = (p: number) => (p === 3 ? 1 : 0);
        return (
          s(ph[y0 * pf.w + x0]) * (1 - tx) * (1 - ty) +
          s(ph[y0 * pf.w + x1]) * tx * (1 - ty) +
          s(ph[y1 * pf.w + x0]) * (1 - tx) * ty +
          s(ph[y1 * pf.w + x1]) * tx * ty
        );
      };

      for (let ly = 0; ly < lowH; ly++) {
        const lat = rowLat[ly];
        if (lat < minLat || lat > maxLat) continue;
        for (let lx = 0; lx < lowW; lx++) {
          const ll = { lat, lng: colLng[lx] };
          if (ll.lng < minLon || ll.lng > maxLon) continue;
          let v = 0;
          if (fieldA && smoothA) {
            const fx = ((ll.lng - minLon) / lonSpan) * (fieldA.w - 1);
            const fy = ((maxLat - ll.lat) / latSpan) * (fieldA.h - 1);
            if (fx >= 0 && fx <= fieldA.w - 1 && fy >= 0 && fy <= fieldA.h - 1) {
              v += wA * sampleField(fieldA, smoothA, fx, fy, isForecastUrl(url));
            }
          }
          if (fieldB && smoothB) {
            const fx = ((ll.lng - minLon) / lonSpan) * (fieldB.w - 1);
            const fy = ((maxLat - ll.lat) / latSpan) * (fieldB.h - 1);
            if (fx >= 0 && fx <= fieldB.w - 1 && fy >= 0 && fy <= fieldB.h - 1) {
              v += wB * sampleField(fieldB, smoothB, fx, fy, isForecastUrl(nextUrl));
            }
          }
          // `v` ist ein kontinuierlicher Bandindex (0 = trocken). Einfärbung
          // über die gerundete Stufe — dadurch entstehen keine einzelnen
          // Pixel der Nachbarfarbe innerhalb einer Fläche.
          v = attenuateRadarBand(v, intensityFactor, intensityThresholds);
          if (v < 0.5) continue;
          const bandIdx = Math.min(displayScale.length, Math.max(1, Math.round(v))) - 1;
          const s = displayScale[bandIdx];
          // Phase vom dominanten Feld, bilinear geglättet — keine Mischfarben.
          const pf = phaseField ?? (wA >= wB ? fieldA : fieldB);
          const pb = phaseField && phaseBounds ? phaseBounds : bounds;
          let ph = 0;
          let score = 0;
          if (pf) {
            const fx = ((ll.lng - pb.minLon) / (pb.maxLon - pb.minLon)) * (pf.w - 1);
            const fy = ((pb.maxLat - ll.lat) / (pb.maxLat - pb.minLat)) * (pf.h - 1);
            score = phaseScore(pf, fx, fy);
            if (fzraScore(pf, fx, fy) >= 0.5) ph = 3;
          }
          const mx = Math.floor(lx / PAT);
          const my = Math.floor(ly / PAT);
          let r: number, g: number, b: number;
          if (ph === 3) {
            [r, g, b] = isDropPixel(mx, my, 20) ? DROP_RGB : fzraRgbFor(s.mmh);
          } else {
            const snowRgb = snowColorFor(s.mmh);
            [r, g, b] = blendPhaseRgb(score, s.rgb, sleetRgbFor(s.mmh), [snowRgb[0], snowRgb[1], snowRgb[2]]);
            const core = phaseCore(score);
            if (core === 2 && isFlakePixel(mx, my, 20, 3)) [r, g, b] = FLAKE_RGB;
            else if (core === 1 && isSleetMarkPixel(mx, my, 20)) [r, g, b] = DROP_RGB;
          }
          const alpha = Math.round(s.a * 255);
          if (alpha === 0) continue;
          if (mask && lx % MASK_CELL === 0 && ly % MASK_CELL === 0) {
            const core = ph === 3 ? -1 : phaseCore(score);
            mask.data[(ly / MASK_CELL) * mask.w + lx / MASK_CELL] = maskCode(
              ph === 3 ? PHASE_FZRA : core === 2 ? PHASE_SNOW : core === 1 ? PHASE_SLEET : PHASE_RAIN,
              s.mmh,
            );
            mask.any = true;
          }
          const idx = (ly * lowW + lx) * 4;
          dArr[idx] = r;
          dArr[idx + 1] = g;
          dArr[idx + 2] = b;
          dArr[idx + 3] = alpha;
        }
      }
      offCtx.putImageData(img, 0, 0);
      if (mask) FRAME_MASKS.set(off, mask);
      if (canCache) frameCanvasCacheRef.current.set(cacheKey, off);
      while (frameCanvasCacheRef.current.size > FRAME_CACHE_MAX) {
        const firstKey = frameCanvasCacheRef.current.keys().next().value;
        if (firstKey === undefined) break;
        frameCanvasCacheRef.current.delete(firstKey);
      }
    } else {
      // LRU-Touch.
      frameCanvasCacheRef.current.delete(cacheKey);
      frameCanvasCacheRef.current.set(cacheKey, off);
    }

    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(off, 0, 0, off.width, off.height, 0, 0, size.x, size.y);
    ctx.restore();
    cv.style.opacity = String(Math.max(0, Math.min(1, opacity)));
    maskStore?.publish(maskOwner, FRAME_MASKS.get(off) ?? null);
  };

  useEffect(() => {
    redraw();
  }, [payload, blend, nextUrl, intensityFactor, phaseUrl, bounds.minLat, bounds.maxLat, bounds.minLon, bounds.maxLon]);

  // Opazität separat nachziehen — ohne Neuberechnung des Frame-Canvas.
  useEffect(() => {
    const cv = canvasRef.current;
    if (cv) cv.style.opacity = String(Math.max(0, Math.min(1, opacity)));
  }, [opacity]);

  return null;
}

/**
 * Weicher Übergang zwischen zwei Niederschlagsfeldern in EINER Zeichenfläche.
 * Es werden nicht zwei halbtransparente Ebenen gestapelt (das erzeugt beim
 * Überlappen ein Aufhellen/Abdunkeln und wirkt als Flackern), sondern die
 * Intensitätsfelder werden gewichtet gemischt und danach eingefärbt. Dadurch
 * bleibt die Farbdichte über den gesamten Übergang konstant. Die Geometrie der
 * Flächen wird nie verformt oder verschoben.
 */
function CrossfadePrecipOverlay({
  url,
  nextUrl,
  blend = 0,
  intensityFactor = 1,
  bounds,
  opacity,
  prefetchUrls,
  phaseUrl,
  phaseBounds,
}: {
  url: string;
  nextUrl?: string | null;
  blend?: number;
  intensityFactor?: number;
  bounds: { minLat: number; maxLat: number; minLon: number; maxLon: number };
  opacity: number;
  prefetchUrls?: string[];
  phaseUrl?: string | null;
  phaseBounds?: { minLat: number; maxLat: number; minLon: number; maxLon: number } | null;
}) {
  return (
    <MeasurementCanvasOverlay
      phaseUrl={phaseUrl}
      phaseBounds={phaseBounds}
      url={url}
      nextUrl={nextUrl}
      blend={blend}
      intensityFactor={intensityFactor}
      bounds={bounds}
      opacity={opacity}
      prefetchUrls={prefetchUrls}
    />
  );
}


/**
 * Hagel-Punkt-Overlay für MESS-Frames: leitet aus der Niederschlagsintensität
 * (ICON-CH1 past_minutely_15, im Frame als `values` enthalten) eine
 * Hagel-Wahrscheinlichkeit ab und zeichnet schwarze Punkte im POH-Stil dort,
 * wo Intensität ein gewittertypisches Niveau erreicht. Nur aktiv für
 * frame.source === "radar". Forecast-Frames bleiben unberührt.
 */
function MeasurementHailDotsLayer({
  payload,
  frame,
}: {
  payload: RadarPayload;
  frame: RadarFrame | null;
}) {
  const map = useMap();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const layerRef = useRef<L.Layer | null>(null);

  useEffect(() => {
    const CanvasLayer = L.Layer.extend({
      onAdd(this: L.Layer & { _canvas?: HTMLCanvasElement }) {
        const pane = map.getPanes().overlayPane;
        const cv = L.DomUtil.create("canvas", "radar-hail-canvas") as HTMLCanvasElement;
        cv.style.position = "absolute";
        cv.style.pointerEvents = "none";
        cv.style.willChange = "transform";
        cv.style.zIndex = "470";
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

  const redrawRef = useRef<() => void>(() => {});
  function redraw() {
    redrawRef.current();
  }

  redrawRef.current = () => {
    const cv = canvasRef.current;
    if (!cv || !frame) return;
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
    ctx.clearRect(0, 0, cv.width, cv.height);

    // Nur für Mess-Frames (Radar) — Prognose ist explizit ausgeschlossen.
    if (frame.source !== "radar") return;
    const vals = frame.values;
    if (!vals || vals.length === 0) return;

    const { gridLat, gridLon } = payload;
    const nLat = gridLat.length;
    const nLon = gridLon.length;

    const sampleAt = (arr: number[], fx: number, fy: number) => {
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const x1 = x0 + 1;
      const y1 = y0 + 1;
      const txL = fx - x0;
      const tyL = fy - y0;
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
        v00 * (1 - txL) * (1 - tyL) +
        v01 * txL * (1 - tyL) +
        v10 * (1 - txL) * tyL +
        v11 * txL * tyL
      );
    };

    // Stabiler Seed pro Frame (kein Flackern beim Step).
    const seed = (Date.parse(frame.t) / 60000) | 0;
    const hash = (ix: number, iy: number) => {
      let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
      h = (h ^ (h >>> 13)) * 1274126177;
      h = h ^ (h >>> 16);
      return ((h >>> 0) % 10000) / 10000;
    };

    // Hagel ab ca. 25 mm/h wahrscheinlich (Starkregen → konvektive Zelle),
    // praktisch sicher ab 50 mm/h.
    const HAIL_LOW = 25;
    const HAIL_HIGH = 50;
    const smoothstep = (a: number, b: number, x: number) => {
      const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = "rgba(0,0,0,0.85)";

    // Raster ~6 CSS-Pixel.
    const STEP = 6;
    for (let py = 0; py < size.y; py += STEP) {
      for (let px = 0; px < size.x; px += STEP) {
        const ll = map.containerPointToLatLng([px, py]);
        const fx = ((ll.lng - gridLon[0]) / (gridLon[nLon - 1] - gridLon[0])) * (nLon - 1);
        const fy = ((ll.lat - gridLat[0]) / (gridLat[nLat - 1] - gridLat[0])) * (nLat - 1);
        if (fx < 0 || fx > nLon - 1 || fy < 0 || fy > nLat - 1) continue;
        const v = sampleAt(vals, fx, fy);
        if (v < HAIL_LOW) continue;
        const prob = smoothstep(HAIL_LOW, HAIL_HIGH, v);
        // Deterministisches Stippling → Dichte ~ prob.
        const ix = Math.round(px / STEP);
        const iy = Math.round(py / STEP);
        if (hash(ix, iy) > prob * 0.55) continue;
        ctx.beginPath();
        ctx.arc(px, py, 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  };

  useEffect(() => {
    redrawRef.current();
  }, [frame, payload]);

  return null;
}

/**
 * Blitz-Layer für das Niederschlagsradar.
 *
 * Anders als im Satellitenbild altern Blitze hier nicht über mehrere Frames:
 * Sie glühen im Zeitschritt, in den ihr Zeitstempel fällt, kurz auf und sind
 * beim nächsten Schritt wieder verschwunden.
 */
const FLASH_FRACTION = 0.4; // Aufglühen klingt über die ersten 40 % des Schritts ab





function RadarLightningLayer({
  strikes,
  stepStartMs,
  stepEndMs,
  progress,
}: {
  strikes: LightningStrike[];
  stepStartMs: number;
  stepEndMs: number;
  progress: number;
}) {
  const map = useMap();
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    const pane = map.getPane("radar-lightning") ?? map.createPane("radar-lightning");
    pane.style.zIndex = "655";
    pane.style.pointerEvents = "none";
    const group = L.layerGroup([], { pane: "radar-lightning" });
    group.addTo(map);
    layerRef.current = group;
    return () => {
      group.remove();
      layerRef.current = null;
    };
  }, [map]);

  const [zoom, setZoom] = useState(() => map.getZoom());
  useEffect(() => {
    const onZoom = () => setZoom(map.getZoom());
    map.on("zoomend", onZoom);
    return () => {
      map.off("zoomend", onZoom);
    };
  }, [map]);

  useEffect(() => {
    const group = layerRef.current;
    if (!group) return;
    group.clearLayers();

    const p = Math.max(0, Math.min(1, progress));
    if (p >= FLASH_FRACTION) return;
    // 1 → 0 über die erste Phase des Zeitschritts.
    const k = 1 - p / FLASH_FRACTION;
    const opacity = Math.max(0.08, k);
    // Grösse skaliert leicht mit dem Zoom (bei weitem Rauszoomen kleiner).
    const base = Math.max(14, Math.min(30, 10 + (zoom - 7) * 3));
    const size = Math.round(base * (0.85 + 0.25 * k));

    for (const s of strikes) {
      const t = Date.parse(s.t);
      if (!Number.isFinite(t)) continue;
      if (t < stepStartMs || t >= stepEndMs) continue;

      // Pseudo-Zufall aus der Position → stabile Rotation pro Blitz.
      const { tilt } = boltJitter(s.lat, s.lon);

      L.marker([s.lat, s.lon], {
        pane: "radar-lightning",
        interactive: false,
        keyboard: false,
        icon: L.divIcon({
          className: "radar-lightning-bolt",
          html: boltSvg(size, opacity, false, tilt, BOLT_RADAR, 1.5),
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        }),
      }).addTo(group);
    }
  }, [strikes, stepStartMs, stepEndMs, progress, zoom]);


  return null;
}


function useNowFrameIndex(frames: RadarFrame[]): number {
  return useMemo(() => {
    if (frames.length === 0) return 0;
    const now = Date.now();
    // 1. Letzter echter Radar-Messframe mit t <= now (keine Toleranz —
    //    sonst springt die Anzeige in den Forecast hinein).
    let latestRadarIdx = -1;
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      if (f.source !== "radar") continue;
      if (Date.parse(f.t) <= now) latestRadarIdx = i;
    }
    if (latestRadarIdx >= 0) return latestRadarIdx;
    // 2. Fallback: letzter Radar-Frame überhaupt
    for (let i = frames.length - 1; i >= 0; i--) {
      if (frames[i].source === "radar") return i;
    }
    // 3. Fallback: closest-to-now
    let bestIdx = 0;
    let bestDt = Infinity;
    for (let i = 0; i < frames.length; i++) {
      const dt = Math.abs(Date.parse(frames[i].t) - now);
      if (dt < bestDt) {
        bestDt = dt;
        bestIdx = i;
      }
    }
    return bestIdx;
  }, [frames]);
}


function timelineColorForMs(ms: number): string {
  return ms <= Date.now() ? MEASUREMENT_COLOR : FORECAST_COLOR;
}


// ---------------- MeteoSchweiz-Style Timeline ----------------

const WEEKDAY_LONG = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];

function fmtUpdatedAt(iso: string): string {
  const d = new Date(iso);
  return new Intl.DateTimeFormat("de-CH", {
    timeZone: "Europe/Zurich",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}





/** Diagnosezeile im Zahnrad: welche Prognoseanimation tatsächlich läuft und weshalb. */
function forecastAnimationStatus(
  mode: ForecastAnimationMode, status: AdvectStatus | undefined, variant: "standard" | "local" | undefined,
  d2?: { status: D2Status | undefined; shown: boolean },
): string {
  if (mode === "original") return "Aktiv: unveränderte Modellstunden.";
  if (mode === "d2") {
    if (!d2?.status) return "Aktiv: wird geprüft …";
    if (d2.shown && d2.status.run && d2.status.end) {
      const end = new Date(d2.status.end);
      const wd = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"][end.getDay()];
      return `Aktiv: originale 15-Minuten-Felder, ICON-D2-Lauf ${d2.status.run.slice(11, 13)} UTC, bis ${wd} ${String(end.getHours()).padStart(2, "0")}:${String(end.getMinutes()).padStart(2, "0")} (Quelle DWD), ohne Anschlussmodell. ${NOWCAST_STANDARD_TEXT}.`;
    }
    const why = d2.status.reason ? D2_REASON_TEXT[d2.status.reason] : "ICON-D2 passt nicht an die Übergabe des Nowcasts";
    return `Aktiv: Hybrid (Rückfall) – ${why}.`;
  }
  if (!status) return "Aktiv: wird geprüft …";
  if (!status.active) {
    return `Aktiv: Stundenbilder (Rückfall) – ${status.reason ? ADVECT_REASON_TEXT[status.reason] : "Grund unbekannt"}.`;
  }
  const run = status.run ? `${status.run.slice(11, 13)} UTC` : "unbekannt";
  const missing = mode === "hybrid-local" && variant !== "local" ? " Versuchsbilder fehlen – es läuft die Standardfolge." : "";
  return `Aktiv: 15-Minuten-Zustände, ICON-CH1-Lauf ${run} – ${status.advected} Std. verlagert, ${status.scalar} Std. Menge am Ort.${missing}`;
}

function fmtBubble(d: Date, measured: boolean): string {
  const wd = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"][d.getDay()];
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const kind = measured ? "Messung" : "Prognose";
  return `${kind}: ${wd}, ${hh}:${mm}`;
}


// FilmstripTimeline lebt jetzt in ./filmstrip-timeline und wird von allen
// Karten (Radar, Satellit, Wind) geteilt.








// Schlanker Legenden-Streifen: durchgehender Intensitäts-Farbbalken (mm/h)
// plus kleine Phasen-Chips — Apple-Weather-Stil statt grosser Legendenkachel.
const LEGEND_TICKS: { label: string; pct: number; align: "l" | "m" | "r" }[] = [
  { label: "0,1", pct: 0, align: "l" },
  { label: "2", pct: 37.5, align: "m" },
  { label: "5", pct: 50, align: "m" },
  { label: "15", pct: 62.5, align: "m" },
  { label: "40", pct: 75, align: "m" },
  { label: "80", pct: 100, align: "r" },
];
// Phasen mit den zwei echten Intensitätsstufen der Farbskalen:
// hell = leicht (< 2 mm/h), dunkel = mässig bis stark (≥ 2 mm/h).
const LEGEND_PHASES: { label: string; light: [number, number, number]; strong: [number, number, number] }[] = [
  { label: "Schneeregen", light: SLEET_SCALE[0].rgb, strong: SLEET_SCALE[1].rgb },
  { label: "Gefrierender Regen", light: FZRA_SCALE[0].rgb, strong: FZRA_SCALE[1].rgb },
  { label: "Schnee", light: SNOW_SCALE[0].rgb, strong: SNOW_SCALE[1].rgb },
];

function LegendColumn({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("radar-legend-column", className)}>
      <span className="radar-legend-title">
        {label}
      </span>
      {children}
    </div>
  );
}

function TwoStepBar({ light, strong }: { light: [number, number, number]; strong: [number, number, number] }) {
  return (
    <>
      <div className="radar-legend-bar flex">
        <span className="flex-1" style={{ backgroundColor: `rgb(${light.join(",")})` }} />
        <span className="flex-1" style={{ backgroundColor: `rgb(${strong.join(",")})` }} />
      </div>
      <div className="radar-legend-labels flex justify-between">
        <span>leicht</span>
        <span>stark</span>
      </div>
    </>
  );
}

function RadarLegendStrip({ bare, open, onHeight }: { bare: boolean; open: boolean; onHeight: (height: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => onHeight(element.getBoundingClientRect().height);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [onHeight]);
  const displayScale = useContext(RadarPaletteContext);
  const rainGradientStops = displayScale.map((s, i) => {
    const a = (i * 100) / displayScale.length;
    const b = ((i + 1) * 100) / displayScale.length;
    return bare
      ? `rgb(${s.rgb.join(",")}) ${a.toFixed(2)}% ${b.toFixed(2)}%`
      : `rgb(${s.rgb.join(",")}) ${a.toFixed(2)}%`;
  });
  const short: Record<string, string> = { "Gefrierender Regen": "Glatteis" };
  return (
    <div
      ref={ref}
      data-map-legend
      data-open={open}
      aria-label="Niederschlagslegende"
      aria-hidden={!open}
      inert={!open}
      className={cn(
        "radar-legend absolute inset-x-3 z-[460] mx-auto",
        !bare && "map-legend-glass",
        bare ? "bottom-[4.5rem]" : "bottom-3",
      )}
    >
      <div className="radar-legend-grid">
        <LegendColumn label="Regen" className="radar-legend-rain">
          <span className="radar-legend-unit">mm/h</span>
          <div
            className="radar-legend-bar"
            style={{ backgroundImage: `linear-gradient(to right, ${rainGradientStops.join(", ")})` }}
          />
          <div className="radar-legend-labels relative">
            {LEGEND_TICKS.map((tk) => (
              <span
                key={tk.label}
                className={cn(
                  "absolute top-0 tabular-nums",
                  tk.align === "l" && "left-0",
                  tk.align === "m" && "-translate-x-1/2",
                  tk.align === "r" && "right-0",
                )}
                style={tk.align === "m" ? { left: `${tk.pct}%` } : undefined}
              >
                {tk.label}
              </span>
            ))}
          </div>
        </LegendColumn>
        {LEGEND_PHASES.map((p) => (
          <LegendColumn key={p.label} label={short[p.label] ?? p.label} className={p.label === "Schnee" ? "radar-legend-snow" : p.label === "Gefrierender Regen" ? "radar-legend-ice" : "radar-legend-sleet"}>
            <TwoStepBar light={p.light} strong={p.strong} />
          </LegendColumn>
        ))}
        <LegendColumn label="Hagel" className="radar-legend-hail">
          <div
            className="radar-legend-bar radar-legend-hail-bar"
            title="Hagelwahrscheinlichkeit (POH)"
          />
          {LIGHTNING_ENABLED ? (
            <span
              className="radar-legend-labels inline-flex items-center"
              title="Blitze"
              dangerouslySetInnerHTML={{ __html: boltSvg(8, 1, false, 0, BOLT_RADAR, 1.5) }}
            />
          ) : (
            <span className="radar-legend-labels" />
          )}
        </LegendColumn>
      </div>
    </div>
  );
}

function RadarMapInner({
  bare = false,
  snapshot = false,
  initialFrames,
  liveLocation = false,
  animatedPrecip = false,
  measurementLoop = false,
}: {
  bare?: boolean;
  /** Externe Seitenleiste: nur echte Messungen der letzten zwei Stunden als Loop. */
  measurementLoop?: boolean;
  /** App-Radar: bewegte Flocken und Tropfen statt der festen Zeichen; Vorschau-Ansichten bleiben unverändert. */
  animatedPrecip?: boolean;
  /** App-Radar: Gerätestandort als Punkt samt Standortknopf; Vorschau-Ansichten bleiben ohne. */
  liveLocation?: boolean;
  /** Widget-Modus: nur aktuelle Messung, ohne Zeitsteuerung/Filmstrip. */
  snapshot?: boolean;
  initialFrames?: RadarPayload;
}) {
  const { data, isLoading, error } = useQuery({
    ...radarFramesQuery(),
    initialData: initialFrames,
    initialDataUpdatedAt: initialFrames ? Date.now() : undefined,
  });

  const nativeForecast = !!data && "forecastInfo" in data && data.forecastInfo?.models.some((m) => m.id === "icon-d2" && m.from !== null) === true;
  const [animMode, setAnimMode] = useState<ForecastAnimationMode>(FORECAST_ANIMATION_DEFAULT);
  // Testbildfolge nur laden, wenn die Testvariante im App-Radar gewählt ist.
  const { data: advectData } = useQuery({
    ...advectFramesQuery(animMode === "hybrid-local" ? "local" : "standard"),
    enabled: animatedPrecip && !snapshot && !nativeForecast && (animMode === "advect" || animMode === "hybrid" || animMode === "hybrid-local" || animMode === "d2"),
  });
  // Testvariante «ICON-D2 – Native 15 Minuten»: eigene Bildfolge, nur bei gewählter Variante geladen.
  const { data: d2Data } = useQuery({
    ...d2FramesQuery(),
    enabled: animatedPrecip && !snapshot && !nativeForecast && animMode === "d2",
  });
  // «Advektion»: nur Zwischenbilder mit belegter Verlagerung; «Hybrid»: alle berechneten Zustände.
  const advectFrames = useMemo(
    () => !animatedPrecip || snapshot || !advectData?.frames ? undefined
      : animMode === "hybrid" || animMode === "hybrid-local" || animMode === "d2" ? advectData.frames
      : animMode === "advect" ? advectedOnly(advectData.frames) : undefined,
    [animatedPrecip, snapshot, animMode, advectData],
  );

  // Modellprognose bis +48 h: CH1 primär, CH2 nahtloser Fallback.
  // Client-Cap auf +48 h für ältere Cache-Antworten.
  const frames = useMemo(() => {
    const all = data?.frames ?? [];
    const selected = measurementLoop ? measurementLoopFrames(all) : all;
    // App-Radar: so weit, wie der geprüfte Datensatz reicht (der Server
    // schneidet beim letzten gültigen Modellschritt ab). Einbettungen: 48 h.
    const cutoff = animatedPrecip ? Infinity : Date.now() + 48 * 3600 * 1000;
    const kept = selected.filter((f) => {
      if (Date.parse(f.t) > cutoff) return false;
      // DAUERHAFTE VORGABE: Prognoseframes ohne PNG kommen nicht in die
      // Timeline. Sie würden aus dem groben Sparse-Grid als Rechteckblöcke
      // gerendert. Ihre Werte bleiben für die Niederschlagssummen im Payload.
      if (f.source !== "radar" && !f.precipUrl) return false;
      return true;
    });
    // Widget: nur die letzte Radarmessung — keine Prognose, keine Animation.
    if (snapshot) {
      const meas = kept.filter((f) => f.source === "radar");
      return meas.length > 0 ? meas.slice(-1) : kept.slice(0, 1);
    }
    // Testvarianten «Hybrid» und «Advektion»: nur ICON-CH1-Modellstunden,
    // Messung, Nowcast und ICON-CH2 bleiben unberührt.
    // «ICON-D2 – Native 15 Minuten»: ersetzt nur den Modellteil; fehlt die Bildfolge, gilt Hybrid.
    if (animatedPrecip && animMode === "d2" && d2Data?.status.active && !kept.some((f) => f.source === "icon-d2")) {
      const merged = mergeD2Frames(kept, d2Data.frames);
      // Nowcast bleibt das freigegebene messgestützte Standardverfahren (radar/nowcast/);
      // die Testbilder (radar/nowcast-test*) werden bewusst nicht eingesetzt (Nutzerentscheid 10.12.2026).
      if (merged.some((f) => f.source === "icon-d2")) return merged;
    }
    if (kept.some((f) => f.source === "icon-d2")) return kept;
    return advectFrames && advectFrames.length > 0 ? mergeAdvectFrames(kept, advectFrames) : kept;
  }, [data, snapshot, animatedPrecip, advectFrames, animMode, d2Data, measurementLoop]);

  const nowIdx = useNowFrameIndex(frames);
  const [idx, setIdx] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (measurementLoop) setPlaying(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, [measurementLoop]);
  // App-Radar: fliessende Wiedergabe über die Grafikkarte; ohne sie bleibt die bisherige Darstellung.
  const [fluid, setFluid] = useState(() => animatedPrecip && !snapshot && fluidRenderingSupported());
  const playhead = useMemo(() => createPlayhead(), []);
  const fluidGate = useRef<FluidGate | null>(null);
  const fluidStats = useRef<(() => FluidStats) | null>(null);
  const scrubMsRef = useRef<number | null>(null);
  // Prognoseanimation: Hybrid als Standard, ausdrücklich gewählte Varianten bleiben je Gerät gespeichert.
  const originalRef = useRef(false);
  originalRef.current = animatedPrecip && animMode === "original";
  // Testvariante «Klar»: Modellraster halten, erst am Schrittende kurz wechseln.
  const [holdTransition, setHoldTransition] = useState<number>(HOLD_TRANSITION_DEFAULT);
  const holdOn = animatedPrecip && animMode === "hold";
  // Testvariante «Natürlich» und Vergleichsansicht ohne Phasenfarben (nicht gespeichert).
  const naturalOn = animatedPrecip && animMode === "natural";
  const [intensityOnly, setIntensityOnly] = useState(false);
  // Testvariante «Bildsequenz»: Modellstunden als harte Einzelbilder (nur Modellteil).
  // «Natürlich – Advektion Test» wird wie die Bildsequenz hart geschaltet, mit berechneten Zwischenbildern.
  const advectOn = animatedPrecip && animMode === "advect";
  const sequenceOn = animatedPrecip && (animMode === "sequence" || animMode === "advect");
  const [sequenceStep, setSequenceStep] = useState<number>(SEQUENCE_STEP_DEFAULT);
  // Testvariante «Natürlich – Hybrid»: Nowcast als Einzelbilder, Modell in 15-Minuten-Zuständen.
  const hybridOn = animatedPrecip && (animMode === "hybrid" || animMode === "hybrid-local" || animMode === "d2");
  const [hybridQuarter, setHybridQuarter] = useState<number>(HYBRID_QUARTER_DEFAULT);
  const hourMsRef = useRef(FLUID_HOUR_MS);
  hourMsRef.current = hybridOn ? hybridHourMs(hybridQuarter) : holdOn ? HOLD_HOUR_MS : sequenceOn ? sequenceStep : FLUID_HOUR_MS;
  const quarterMsRef = useRef(FLUID_QUARTER_MS);
  quarterMsRef.current = hybridOn ? hybridQuarter : advectOn ? advectQuarterMs(sequenceStep) : FLUID_QUARTER_MS;
  useEffect(() => {
    if (!animatedPrecip) return;
    setAnimMode(parseForecastAnimation(readRadarPreference(FORECAST_ANIMATION_KEY)));
    setHoldTransition(parseHoldTransition(readRadarPreference(HOLD_TRANSITION_KEY)));
    setSequenceStep(parseSequenceStep(readRadarPreference(SEQUENCE_STEP_KEY)));
    setHybridQuarter(parseHybridQuarter(readRadarPreference(HYBRID_QUARTER_KEY)));
  }, [animatedPrecip]);
  const displayScale = useContext(RadarPaletteContext);
  const [speed, setSpeed] = useState(measurementLoop || fluid ? 1 : 2);
  const [showHail, setShowHail] = useState(true);
  const [legendOpen, setLegendOpen] = useState(false);
  const [legendHeight, setLegendHeight] = useState(0);
  const [lightningPref, setLightningPref] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    return readRadarPreference("radar.lightning") !== "0";
  });
  // Blitze sind global deaktiviert; die Einstellung bleibt gespeichert.
  const showLightning = LIGHTNING_ENABLED && lightningPref;
  const [flakesOn, setFlakesOn] = useState(true);
  const maskStore = useMemo(() => (animatedPrecip ? createMaskStore() : null), [animatedPrecip]);
  // Feste Zeichen im Bild nur ohne bewegte Ebene (gilt vor dem ersten Zeichnen).
  FLAKES_ON = flakesOn && !animatedPrecip;
  const [mapInst, setMapInst] = useState<L.Map | null>(null);
  const live = useLivePosition(liveLocation);
  const [locationTaps, setLocationTaps] = useState(0);
  // Die Karte folgt dem Standort nie von selbst; nur der Knopf führt einmal dorthin.
  const centerPending = useRef(false);
  const centerOn = (fix: NonNullable<typeof live.fix>) => {
    if (!mapInst) return;
    const point = L.latLng(fix.lat, fix.lon);
    if (!toLeafletBounds(maxBoundsExt).contains(point)) { toast.info("Dein Standort liegt ausserhalb dieser Karte."); return; }
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    mapInst.setView(point, Math.max(mapInst.getZoom(), 11), { animate: !calm });
    setLocationTaps((n) => n + 1);
  };
  const goToLocation = () => {
    if (live.fix) { centerOn(live.fix); return; }
    centerPending.current = true;
    if (!requestLivePosition()) { centerPending.current = false; toast.error("Standort auf diesem Gerät nicht verfügbar."); }
  };
  useEffect(() => {
    if (!centerPending.current) return;
    if (live.fix) { centerPending.current = false; centerOn(live.fix); }
    else if (live.denied) { centerPending.current = false; toast.error("Standort nicht freigegeben. Bitte in den Geräteeinstellungen erlauben."); }
  }, [live.fix, live.denied, mapInst]);
  useEffect(() => {
    const v = readRadarPreference("radar.flakes") !== "0";
    FLAKES_ON = v;
    setFlakesOn(v);
  }, []);
  const toggleFlakes = () => {
    const v = !flakesOn;
    FLAKES_ON = v;
    writeRadarPreference("radar.flakes", v ? "1" : "0");
    setFlakesOn(v);
  };
  useEffect(() => {
    if (typeof window === "undefined") return;
    writeRadarPreference("radar.lightning", lightningPref ? "1" : "0");
  }, [lightningPref]);
  const { data: lightningData } = useQuery({
    queryKey: ["lightning"],
    queryFn: () => getLightningStrikes(),
    enabled: showLightning,
    staleTime: 60_000,
    refetchInterval: 120_000,
  });
  const lightningStrikes = useMemo(() => lightningData?.strikes ?? [], [lightningData]);

  // Persistente, kontinuierliche Render-Zeit. `idx` ist nur noch der nächste
  // UI-Anker für Buttons/Labels; diese Zeit steuert den sichtbaren Zustand.
  const [renderMs, setRenderMs] = useState<number | null>(null);
  // Eine einzige kontinuierliche Render-Zeit für Play/Scrub. Der konkrete
  // Anzeigezustand wird zentral aus dieser Zeit abgeleitet.
  const [playVisualMs, setPlayVisualMs] = useState<number | null>(null);
  // Kontinuierliche Scrub-Zeit während aktivem Drag (überschreibt cadence-
  // gesnapptes idx für kontinuierliches Rendering; kein Re-Render der ganzen
  // Map nötig).
  const [scrubVisualMs, setScrubVisualMs] = useState<number | null>(null);
  const isMobile = useIsMobile();



  // Auf "jetzt" springen sobald Daten da sind.
  useEffect(() => {
    if (idx === null && frames.length > 0) {
      const targetMs = animatedPrecip && !snapshot && !measurementLoop
        ? radarNowMs(frames, Date.now())
        : Date.parse(frames[nowIdx]?.t ?? frames[0].t);
      if (targetMs === null || !Number.isFinite(targetMs)) return;
      setIdx(nearestFrameIndexForMs(frames, targetMs));
      setRenderMs(targetMs);
    }
  }, [nowIdx, frames, idx, animatedPrecip, snapshot, measurementLoop]);

  // Hat der Nutzer selbst eine Zeit gewählt? Dann wird nicht nachgezogen.
  const userInteractedRef = useRef(false);

  /** Zeit der jüngsten Radarmessung — Anker für das automatische Nachziehen. */
  const lastMeasMs = useMemo(() => {
    for (let i = frames.length - 1; i >= 0; i--) {
      if (frames[i].source === "radar") return Date.parse(frames[i].t);
    }
    return frames.length > 0 ? Date.parse(frames[frames.length - 1].t) : null;
  }, [frames]);

  // Auch später eintreffende Prognosebilder führen den App-Start zu Jetzt nach.
  // Eine manuell gewählte Zeit bleibt bei jeder Aktualisierung erhalten.
  useEffect(() => {
    if (lastMeasMs === null || frames.length === 0 || idx === null) return;
    if (playing || scrubVisualMs !== null) return;
    if (!snapshot && userInteractedRef.current) return;
    const targetMs = animatedPrecip && !snapshot && !measurementLoop
      ? radarNowMs(frames, Date.now())
      : Date.parse(frames[nowIdx]?.t ?? frames[frames.length - 1].t);
    if (targetMs === null || !Number.isFinite(targetMs)) return;
    setIdx(nearestFrameIndexForMs(frames, targetMs));
    setRenderMs(targetMs);
    setPlayVisualMs(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastMeasMs, frames, nowIdx]);

  useEffect(() => {
    if (renderMs === null || frames.length === 0) return;
    const firstMs = Date.parse(frames[0].t);
    const lastMs = Date.parse(frames[frames.length - 1].t);
    if (renderMs < firstMs) setRenderMs(firstMs);
    else if (renderMs > lastMs) setRenderMs(lastMs);
  }, [frames, renderMs]);

  // Gemischtes Zeitraster: Messung im 5-min-Takt (auf echte Radarframes
  // gesnappt), Prognose exakt auf den vorhandenen Prognose-Frames (deren
  // Kadenz wird aus den Daten abgeleitet — heute 15 min, künftig ggf. 60 min).
  const timelineSteps = useMemo(() => buildTimelineSteps(frames, Date.now()), [frames]);
  // Datenquelle je Schritt; «berechnet» = im Import interpolierter Zwischenzustand.
  const stepInfo = useMemo(
    () => timelineSteps.map((ms) => {
      const f = frames[nearestFrameIndexForMs(frames, ms)];
      return { source: f?.source as string | undefined, computed: !!(f as { computed?: boolean } | undefined)?.computed };
    }),
    [frames, timelineSteps],
  );
  const stepSources = useMemo(() => stepInfo.map((s) => s.source), [stepInfo]);
  // «Hybrid»: eigener Takt der Nowcast-Einzelbilder ab der letzten Messung; die Messung bleibt unberührt.
  const nowcastPaceRef = useRef<{ fromMs: number; fiveMs: number } | null>(null);
  {
    const lastRadar = stepSources.lastIndexOf("radar");
    const fromMs = lastRadar >= 0 ? timelineSteps[lastRadar] : undefined;
    nowcastPaceRef.current = hybridOn && fromMs !== undefined ? { fromMs, fiveMs: hybridNowcastMs(hybridQuarter) } : null;
  }



  const idxRef = useRef<number | null>(null);
  useEffect(() => {
    idxRef.current = idx;
  }, [idx]);
  const renderMsRef = useRef<number | null>(null);
  useEffect(() => {
    renderMsRef.current = renderMs;
  }, [renderMs]);

  // Cursor im 5-min-Raster für eine gegebene Zeit (nächstgelegener Schritt).
  const cursorForMs = (ms: number | null): number => {
    if (timelineSteps.length === 0) return 0;
    // Noch nicht gesetzte Render-Zeit niemals als ältestes Bild interpretieren.
    const targetMs = ms ?? Date.now();
    let best = 0;
    let bestDt = Infinity;
    for (let i = 0; i < timelineSteps.length; i++) {
      const dt = Math.abs(timelineSteps[i] - targetMs);
      if (dt < bestDt) {
        bestDt = dt;
        best = i;
      }
    }
    return best;
  };

  const setTimelineToMs = (targetMs: number | null | undefined, byUser = true) => {
    if (typeof targetMs !== "number" || Number.isNaN(targetMs)) return;
    if (byUser) userInteractedRef.current = true;
    setIdx(nearestFrameIndexForMs(frames, targetMs));
    setRenderMs(targetMs);
    setPlayVisualMs(null);
    setScrubVisualMs(null);
  };


  // Labels stay on a real frame; only the final micro-transition interpolates.
  const playbackBlendRef = useRef(0);
  // Stehende Karte: Die Abspielzeit folgt der gewählten Zeit.
  useEffect(() => {
    if (!fluid || playing || scrubMsRef.current !== null) return;
    playhead.set(scrubVisualMs ?? renderMs);
  }, [fluid, playing, scrubVisualMs, renderMs, playhead]);
  // Fliessende Wiedergabe: Die Zeit läuft stufenlos; die Seite selbst wird nur
  // beim Wechsel des Zeitschritts aktualisiert, Karte und Zeitleiste lesen die Abspielzeit.
  useEffect(() => {
    if (!fluid || !playing || timelineSteps.length < 2 || frames.length === 0) return;
    const first = timelineSteps[0] ?? 0;
    const last = timelineSteps[timelineSteps.length - 1] ?? first;
    const startMs = playhead.get() ?? renderMsRef.current ?? first;
    let state: FluidState = { ms: startMs >= last || startMs < first ? first : startMs, hold: 0 };
    let raf = 0;
    let lastTick = performance.now();
    let shown = -1;
    const publish = () => {
      const { index } = fluidSegment(timelineSteps, state.ms);
      // Original-Modus: Karte und Zeitleiste stehen genau auf dem laufenden Zeitschritt.
      const shownMs = originalRef.current ? timelineSteps[index] ?? state.ms : state.ms;
      playhead.set(shownMs);
      renderMsRef.current = shownMs;
      if (index === shown) return;
      shown = index;
      const stepMs = timelineSteps[index] ?? state.ms;
      const frameIndex = nearestFrameIndexForMs(frames, stepMs);
      idxRef.current = frameIndex;
      setIdx(frameIndex);
      setPlayVisualMs(stepMs);
    };
    setScrubVisualMs(null);
    publish();
    const tick = (now: number) => {
      if (scrubMsRef.current !== null) { lastTick = now; raf = requestAnimationFrame(tick); return; }
      const next = advanceFluid(state, Math.min(100, now - lastTick), timelineSteps, speed, hourMsRef.current, quarterMsRef.current, nowcastPaceRef.current);
      lastTick = now;
      const from = fluidSegment(timelineSteps, state.ms).index;
      const to = fluidSegment(timelineSteps, next.ms).index;
      // Nie in einen Abschnitt laufen, dessen Bilder noch laden: kurz warten statt aufblitzen.
      if (!fluidGate.current || fluidGate.current.ready(to)) state = next;
      else if (to !== from) state = { ms: timelineSteps[to] ?? state.ms, hold: 0 };
      publish();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      setPlayVisualMs(null);
      setRenderMs(renderMsRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fluid, playing, speed, timelineSteps, frames]);
  useEffect(() => {
    if (fluid) return;
    if (!playing || timelineSteps.length < 2 || frames.length === 0) {
      playbackBlendRef.current = 0;
      setPlayVisualMs(null);
      return;
    }
    const nowIndex = cursorForMs(Date.now());
    const selected = cursorForMs(scrubVisualMs ?? renderMsRef.current);
    let position: PlaybackPosition = {
      index: selected === timelineSteps.length - 1 ? 0 : selected,
      elapsed: 0,
    };
    let raf = 0;
    let last = performance.now();
    let lastPublished = -1;
    let lastBlend = -1;
    const publish = () => {
      const sample = playbackSample(position, timelineSteps, nowIndex, speed);
      if (lastPublished === position.index && sample.blend === lastBlend) return;
      lastPublished = position.index;
      lastBlend = sample.blend;
      playbackBlendRef.current = sample.blend;
      renderMsRef.current = sample.renderMs;
      setPlayVisualMs(sample.frameMs);
      setRenderMs(sample.renderMs);
      const frameIndex = nearestFrameIndexForMs(frames, sample.frameMs);
      idxRef.current = frameIndex;
      setIdx(frameIndex);
    };
    setScrubVisualMs(null);
    publish();
    const tick = (now: number) => {
      // Do not race through unseen frames after a background tab resumes.
      position = advancePlayback(position, Math.min(100, now - last), timelineSteps.length, nowIndex, speed);
      last = now;
      publish();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      playbackBlendRef.current = 0;
      setPlayVisualMs(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fluid, playing, speed, timelineSteps, frames]);

  const chooseAnimMode = (mode: ForecastAnimationMode) => {
    writeRadarPreference(FORECAST_ANIMATION_KEY, mode);
    originalRef.current = mode === "original";
    setAnimMode(mode);
    // Beim Wechsel auf «Original» sofort auf einen echten Zeitschritt stellen.
    if (mode === "original" && timelineSteps.length > 0) {
      const at = playhead.get() ?? renderMsRef.current;
      if (at != null) {
        const step = originalStepMs(timelineSteps, at);
        playhead.set(step);
        if (!playing) setTimelineToMs(step, false);
      }
    }
  };

  const fluidSteps = useMemo<FluidStep[]>(() => {
    if (!fluid || !data) return [];
    return timelineSteps.map((ms) => {
      const f = frames[nearestFrameIndexForMs(frames, ms)];
      return {
        ms,
        url: f?.precipUrl ?? null,
        bounds: f?.imageBbox ?? data.imageBbox,
        factor: f?.intensityFactor ?? 1,
        phaseUrl: f?.phaseUrl ?? null,
        phaseBounds: f?.phaseBbox ?? null,
        source: f?.source,
      };
    });
  }, [fluid, data, frames, timelineSteps]);

  // «Hybrid»: Die Uhr nennt nur Datenquelle und Zeitpunkt.
  const hybridBubble = (d: Date): string => {
    const ms = d.getTime();
    const at = timelineSteps.indexOf(ms);
    const seg = at >= 0 ? at : fluidSegment(timelineSteps, ms).index;
    const info = stepInfo[seg];
    const wd = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"][d.getDay()];
    const time = `${wd}, ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    const src = info?.source;
    if (!src || src === "radar") return `Messung: ${time}`;
    if (src === "nowcast") return `Nowcast: ${time}`;
    // Nutzerwunsch: keine Modellnamen in der Uhr, nur «Modellprognose».
    return `Modellprognose: ${time}`;
  };

  const currentFrame = idx !== null ? frames[idx] ?? null : null;
  // Der sichtbare Zustand wird unten über `timelineStateForMs` kontinuierlich
  // zwischen den benachbarten Frames gerendert.


  // Alle Radar-PNG-URLs (Messung + Prognose) für Pre-Decode (Scrub ohne Stocker).
  const radarUrls = useMemo(
    () => frames.filter((f) => !!f.precipUrl).map((f) => f.precipUrl as string),
    [frames],
  );

  const stripMs = scrubVisualMs ?? playVisualMs ?? renderMs;
  const stripIdx = cursorForMs(stripMs);
  const stripNowIdx = useMemo(
    () => cursorForMs(Date.now()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [timelineSteps],
  );

  // Zeitfenster des aktuell gezeigten Schritts (für das Blitz-Aufglühen).
  // Nur im Messteil — für die Prognose gibt es keine Blitzdaten.
  const lightningWindow = (() => {
    if (!showLightning || timelineSteps.length === 0) return null;
    const ms = stripMs ?? timelineSteps[0];
    let i = 0;
    while (i < timelineSteps.length - 1 && timelineSteps[i + 1] <= ms) i++;
    const start = timelineSteps[i];
    const end = timelineSteps[i + 1] ?? start + 5 * 60_000;
    if (start > Date.now()) return null;
    const span = Math.max(60_000, end - start);
    const progress = Math.max(0, Math.min(1, (ms - start) / span));
    return { start, end, progress };
  })();



  // (Backdrop-Layer entfernt — stabile ImageOverlay-Instanz unten aktualisiert
  // ihre URL via Leaflet `setUrl()` ohne Mount/Unmount, kein Leerframe.)


  // Alle Radar-PNGs vorab in den Browser-Cache laden → kein Aufflackern beim
  // Framewechsel, sofortiger Snap beim Scrubben.
  useEffect(() => {
    if (!data) return;
    const imgs: HTMLImageElement[] = [];
    for (const f of measurementLoop ? frames : data.frames) {
      if (f.precipUrl) {
        const i = new Image();
        i.decoding = "async";
        i.src = f.precipUrl;
        imgs.push(i);
      }
      if (f.hailUrl) {
        const i = new Image();
        i.decoding = "async";
        i.src = f.hailUrl;
        imgs.push(i);
      }
    }
    return () => {
      for (const i of imgs) i.src = "";
    };
  }, [data, frames, measurementLoop]);

  

  // Frame "trocken"? Canvas-Frames: max(values) prüfen. PNG-Frames: unbekannt
  // (true=trocken nur bei genau 0 values und keiner URL — wird hier vorsichtig
  // als unbekannt behandelt, damit echte Radar-PNGs nie fälschlich als trocken
  // gemeldet werden).
  const frameMaxMmh = (f: RadarFrame | null): number | null => {
    if (!f) return null;
    if (f.precipUrl) return null; // unbekannt
    if (!f.values || f.values.length === 0) return 0;
    let m = 0;
    for (let i = 0; i < f.values.length; i++) if (f.values[i] > m) m = f.values[i];
    return m;
  };
  void frameMaxMmh;

  return (
    <div data-radar-product={animatedPrecip && !bare || undefined} className={cn("@container", bare ? "relative flex h-full w-full flex-col" : "space-y-3")}>
      <div
        data-desktop-map={!bare || undefined}
        className={cn(
          "map-attrib-compact relative overflow-hidden shadow-lg",
          bare
            ? "h-full w-full min-h-0 flex-1"
            : "-mx-3 h-[560px] w-auto sm:mx-0 sm:h-[600px] sm:w-full sm:rounded-2xl",
        )}
      >
        <MapContainer
          center={measurementLoop ? [47.54, 9.32] : [47.575, 9.35]}
          zoom={measurementLoop ? 11 : 9}
          zoomSnap={0.5}
          zoomDelta={0.5}
          maxBounds={maxBoundsExt}
          maxBoundsViscosity={1.0}
          minZoom={measurementLoop ? 10 : 9}
          maxZoom={15}
          scrollWheelZoom={!measurementLoop}
          dragging={!measurementLoop}
          touchZoom={!measurementLoop}
          doubleClickZoom={!measurementLoop}
          boxZoom={!measurementLoop}
          keyboard={!measurementLoop}
          zoomControl={false}
          attributionControl={false}
          style={{ height: "100%", width: "100%", background: "#ebefeb" }}
        >
          <InvalidateOnResize />
          <RadarPageGradient />
          
          <ForeignReliefLayers />
          <TileLayer
            url="https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.leichte-basiskarte_reliefschattierung/default/current/3857/{z}/{x}/{y}.png"
            maxZoom={18}
            opacity={0.9}
            attribution='Quelle: Oberthurgauer Wetter · © <a href="https://www.swisstopo.admin.ch/">swisstopo</a> · MeteoSchweiz'
          />
          <GeoJSON
            data={OUTSIDE_CH_MASK}
            style={() => ({ className: "radar-outside-ch", stroke: false, fillColor: "#3a4148", fillOpacity: 0.3 })}
            interactive={false}
          />
          <GeoJSON
            data={OUTSIDE_MASK}
            style={() => ({ stroke: false, fillColor: "#5a6670", fillOpacity: 0.18 })}
            interactive={false}
          />
          <GeoJSON
            data={SWITZERLAND}
            style={() => ({ className: "radar-ch-outline", color: "#ffffff", weight: 1.2, opacity: 0.95, fill: false })}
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
            style={() => ({ className: "map-lake", color: "#5ba8c8", weight: 1.2, fillColor: "#d7e9ee", fillOpacity: 1 })}
            interactive={false}
          />
          {/* Ganzer See als eine Fläche: nur in der App sichtbar (styles.css), in Einbettungen unsichtbar. */}
          <GeoJSON data={LAKE_FULL} style={() => ({ className: "map-lake-full", stroke: false, fillOpacity: 0, smoothFactor: 0 })} interactive={false} />
          <GeoJSON
            data={REGION_OUTLINE}
            style={() => ({ color: "#1f4d80", weight: 2, opacity: 0.9, fill: false })}
            interactive={false}
          />
          {data &&
            currentFrame &&
            (() => {
              const rtMs = scrubVisualMs ?? renderMs ?? Date.parse(currentFrame.t);
              const timelineState = timelineStateForMs(frames, rtMs);
              let overlayFrame = timelineState.frame ?? currentFrame;
              let overlayNext = timelineState.nextFrame;
              

              // Prognose: Übergang aus dem angezeigten Zeitraster (Stundenschritt)
              // ableiten statt aus dem Feldabstand der Rohdaten — sonst blendet
              // der vordere Bereich (15-min-Frames) gar nicht über.
              if (rtMs > Date.now() && timelineSteps.length > 1) {
                let bi = -1;
                for (let k = 0; k < timelineSteps.length - 1; k++) {
                  if (rtMs >= timelineSteps[k] && rtMs < timelineSteps[k + 1]) {
                    bi = k;
                    break;
                  }
                }
                if (bi >= 0) {
                  const aMs = timelineSteps[bi];
                  const bMs = timelineSteps[bi + 1];
                  const a = frames[nearestFrameIndexForMs(frames, aMs)];
                  const b = frames[nearestFrameIndexForMs(frames, bMs)];
                  if (a && b) {
                    overlayFrame = a;
                    overlayNext = b;

                  }
                } else {
                  const lastStep = timelineSteps[timelineSteps.length - 1];
                  if (rtMs >= lastStep) {
                    const a = frames[nearestFrameIndexForMs(frames, lastStep)];
                    if (a) {
                      overlayFrame = a;
                      overlayNext = null;

                    }
                  }
                }
              }


              const hasPng = !!overlayFrame?.precipUrl;
              const hasGrid = Array.isArray(overlayFrame?.values) && overlayFrame.values.length > 0;
              const nextHasGrid = Array.isArray(overlayNext?.values) && overlayNext.values.length > 0;
              const ib = overlayFrame?.imageBbox ?? data.imageBbox;
              const opacityVal = 0.8;

              // DAUERHAFTE VORGABE: Die Radar-Prognose wird NIE aus dem
              // Sparse-Grid gerendert (ergibt Rechteckblöcke). Prognoseframes
              // ohne PNG zeigen nichts; der Grid-Pfad bleibt nur für Messframes.
              const isForecastFrame = !!overlayFrame && overlayFrame.source !== "radar";
              const showPng = !!overlayFrame && hasPng && !fluid;
              const showGrid = !!overlayFrame && hasGrid && !hasPng && !isForecastFrame;
              const warmGrid =
                !!overlayFrame && hasPng && !!overlayNext && nextHasGrid && !isForecastFrame;
              const gridFrame = showGrid ? overlayFrame : warmGrid ? overlayNext : null;


              // Only playback blends, for the final 50 ms at default speed.
              // Manual scrubbing is always an exact real image.
              const fadeW = playing && !originalRef.current ? playbackBlendRef.current : 0;

              return (
                <PrecipMaskContext.Provider value={maskStore}>
                  {fluid && (
                    <RadarFluidLayer
                      steps={fluidSteps}
                      playhead={playhead}
                      scale={displayScale}
                      opacity={opacityVal}
                      maskStore={flakesOn ? maskStore : null}
                      gate={fluidGate}
                      onFailure={() => setFluid(false)}
                      original={animMode === "original"}
                      holdMs={holdOn ? holdTransition : null}
                      natural={naturalOn}
                      intensityOnly={intensityOnly}
                      sequence={sequenceOn}
                      hybrid={hybridOn}
                      stats={fluidStats}
                    />
                  )}
                  {gridFrame && (
                    <PrecipOverlay
                      key={flakesOn ? "grid-f1" : "grid-f0"}
                      payload={data}
                      frame={gridFrame}
                      nextFrame={showGrid ? overlayNext : null}
                      progress={showGrid ? fadeW : 0}
                      opacity={showGrid ? opacityVal : 0}
                      prewarmFrames={frames}
                    />
                  )}
                  {showPng && (
                    <CrossfadePrecipOverlay
                      key={flakesOn ? "png-f1" : "png-f0"}
                      url={overlayFrame.precipUrl as string}
                      nextUrl={overlayNext?.precipUrl ?? null}
                      blend={fadeW}
                      intensityFactor={(overlayFrame.intensityFactor ?? 1) * (1 - fadeW) + (overlayNext?.intensityFactor ?? overlayFrame.intensityFactor ?? 1) * fadeW}
                      bounds={ib}
                      phaseUrl={(fadeW >= 0.5 ? overlayNext : overlayFrame)?.phaseUrl ?? null}
                      phaseBounds={(fadeW >= 0.5 ? overlayNext : overlayFrame)?.phaseBbox ?? null}
                      opacity={opacityVal}
                      prefetchUrls={radarUrls}
                    />
                  )}
                </PrecipMaskContext.Provider>
              );
            })()}
          {maskStore && flakesOn && <PrecipParticlesLayer store={maskStore} />}
          {data && currentFrame && showHail && currentFrame.hailUrl && (
            <StableImageOverlay
              url={currentFrame.hailUrl}
              bounds={[
                [data.imageBbox.minLat, data.imageBbox.minLon],
                [data.imageBbox.maxLat, data.imageBbox.maxLon],
              ]}
              opacity={0.8}
              className="hail-blackdots"
            />
          )}
          {data && currentFrame && showHail && currentFrame.source === "radar" && (
            <MeasurementHailDotsLayer payload={data} frame={currentFrame} />
          )}
          {showLightning && lightningWindow && (
            <RadarLightningLayer
              strikes={lightningStrikes}
              stepStartMs={lightningWindow.start}
              stepEndMs={lightningWindow.end}
              progress={lightningWindow.progress}
            />
          )}




          {!measurementLoop && <CityMarkers />}
          {liveLocation && <LiveLocationLayer fix={live.fix} pulse={live.moves + locationTaps} />}
          <MapGrabber onMap={setMapInst} />

        </MapContainer>

        {measurementLoop && (
          <>
            <a
              href="/karten/radar"
              target="_blank"
              rel="noopener noreferrer"
              className="absolute inset-0 z-[400]"
              aria-label="Grosses Niederschlagsradar in neuem Tab öffnen"
            />
            <div className="pointer-events-none absolute left-2 top-2 z-[410] rounded-full bg-black/55 px-2 py-1 text-[9px] font-semibold text-white backdrop-blur-sm">
              {currentFrame ? `Messung ${new Intl.DateTimeFormat("de-CH", { timeZone: "Europe/Zurich", hour: "2-digit", minute: "2-digit" }).format(new Date(currentFrame.t))}` : "Radar"}
            </div>
            <button
              type="button"
              onClick={() => setPlaying((value) => !value)}
              className="absolute bottom-3 left-3 z-[410] flex h-10 w-10 items-center justify-center rounded-full border border-white/70 bg-[#2561a1] text-white shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2"
              aria-label={playing ? "Radarloop pausieren" : "Radarloop abspielen"}
            >
              {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-px" />}
            </button>
            {(isLoading || error || (data && frames.length === 0)) && (
              <p role="status" className="pointer-events-none absolute inset-x-3 top-1/2 z-[410] -translate-y-1/2 rounded-lg bg-white/90 px-2 py-2 text-center text-[10px] font-semibold text-neutral-700 shadow-md">
                {isLoading ? "Radar wird geladen …" : "Radardaten derzeit nicht verfügbar."}
              </p>
            )}
          </>
        )}

        {/* Steuerungs-Dock rechts oben: Zoom, Partikel, Legende */}
        {!measurementLoop && <div className={DOCK_CLASS}>
          <button type="button" aria-label="Hineinzoomen" title="Hineinzoomen" onClick={() => mapInst?.zoomIn()} className={dockBtn(false)}>
            <Plus className="h-4 w-4" />
          </button>
          <button type="button" aria-label="Herauszoomen" title="Herauszoomen" onClick={() => mapInst?.zoomOut()} className={dockBtn(false)}>
            <Minus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={toggleFlakes}
            aria-pressed={flakesOn}
            aria-label={flakesOn ? "Flocken und Tropfen ausblenden" : "Flocken und Tropfen einblenden"}
            title={flakesOn ? "Flocken und Tropfen ausblenden" : "Flocken und Tropfen einblenden"}
            className={dockBtn(flakesOn)}
          >
            <Snowflake className="h-4 w-4" />
          </button>
          {LIGHTNING_ENABLED && (
            <button
              type="button"
              onClick={() => setLightningPref((v) => !v)}
              aria-pressed={showLightning}
              aria-label={showLightning ? "Blitze ausblenden" : "Blitze einblenden"}
              title={showLightning ? "Blitze ausblenden" : "Blitze einblenden"}
              className={dockBtn(showLightning)}
            >
              <Zap className="h-4 w-4" />
            </button>
          )}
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
        </div>}

        {liveLocation && (
          <button
            type="button"
            onClick={goToLocation}
            aria-label="Zu meinem Standort"
            title="Zu meinem Standort"
            className={cn(
              "absolute right-3 z-[450] flex h-9 w-9 items-center justify-center rounded-full bg-white/85 text-[#4285F4] shadow-sm ring-1 ring-black/[0.06] backdrop-blur-md transition-colors hover:bg-white",
              "transition-[bottom] duration-200 motion-reduce:transition-none",
              legendOpen && "radar-location-legend-open",
              bare ? "bottom-[4.5rem]" : "bottom-3",
            )}
            style={legendOpen ? { bottom: legendHeight + (bare ? 72 : 12) + 12 } : undefined}
          >
            <LocateFixed className="h-[18px] w-[18px]" />
          </button>
        )}

        <RadarLegendStrip bare={bare} open={legendOpen} onHeight={setLegendHeight} />

        {/* Widget: Messzeit als kleine Pille im Bild */}
        {snapshot && frames.length > 0 && (
          <div className="pointer-events-none absolute left-3 top-3 z-[400] rounded-full bg-black/40 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur">
            {fmtBubble(new Date(frames[frames.length - 1].t), true)}
          </div>
        )}

      </div>

      {/* Steuerung — bare: schwebendes Overlay; sonst Panel unterhalb der Karte */}
      {!snapshot && !measurementLoop && (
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
              <p className="text-center text-xs text-neutral-500">Lade Radardaten …</p>
            )}
            {error && (
              <p className="text-center text-xs text-red-600">
                Radardaten konnten nicht geladen werden.
              </p>
            )}
            {!isLoading && !error && data && frames.length === 0 && (
              <p className="text-center text-xs text-neutral-600">
                {data.warning ?? "Radardaten sind derzeit nicht verfügbar."}
              </p>
            )}
            {!isLoading && !error && data && frames.length > 0 && data.hasRealRadar &&
              !frames.some((f) => Date.parse(f.t) > Date.now()) && (
                <p className="text-center text-xs text-amber-700">
                  Prognose-Layer wird gerade neu berechnet – bislang nur Messdaten sichtbar.
                </p>
              )}


            {data && frames.length > 0 && idx !== null && (
              <>
                <div className="flex items-center gap-1.5 sm:gap-2">
                  {/* Play/Pause */}
                  <button
                    type="button"
                    onClick={() => {
                      userInteractedRef.current = true;
                      if (playing) setTimelineToMs(fluid ? playhead.get() : timelineSteps[stripIdx]);
                      setPlaying((p) => !p);
                    }}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-white shadow-sm transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 sm:h-7 sm:w-7"
                    style={{ background: BRAND, borderColor: BRAND, ['--tw-ring-color' as never]: BRAND }}
                    aria-label={playing ? "Pause" : "Play"}
                  >
                    {playing ? <Pause className="h-4 w-4 sm:h-3.5 sm:w-3.5" /> : <Play className="h-4 w-4 translate-x-px sm:h-3.5 sm:w-3.5" />}
                  </button>
                  {/* Prev */}
                  <button
                    type="button"
                    onClick={() => {
                      setPlaying(false);
                      setTimelineToMs(timelineSteps[Math.max(0, stripIdx - 1)]);
                    }}
                    className="hidden sm:inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-neutral-200 bg-white text-neutral-700 transition hover:border-neutral-300 hover:bg-neutral-50 sm:h-7 sm:w-7"
                    aria-label="Vorheriger Frame"
                  >
                    <ChevronLeft className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                  </button>

                  {/* Jetzt — zurück auf aktuelle Uhrzeit innerhalb der Bildfolge */}
                  <button
                    type="button"
                    onClick={() => {
                      setPlaying(false);
                      setTimelineToMs(animatedPrecip ? radarNowMs(frames, Date.now()) : timelineSteps[stripNowIdx], false);
                      // "Jetzt" heisst: wieder automatisch mitlaufen.
                      userInteractedRef.current = false;
                    }}
                    disabled={stripIdx === stripNowIdx}
                    className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full border border-neutral-200 bg-white px-2.5 text-[11px] font-semibold text-neutral-700 transition hover:border-neutral-300 hover:bg-neutral-50 disabled:opacity-50 disabled:hover:bg-white sm:h-7 sm:px-2 sm:text-[10px]"
                    aria-label={animatedPrecip ? "Auf Jetzt zurückspringen" : "Auf aktuelle Messzeit zurückspringen"}
                  >
                    <Clock className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                    <span>Jetzt</span>
                  </button>


                  {/* Track */}
                  <div className="min-w-0 flex-1">
                    <FilmstripTimeline
                      frames={timelineSteps.map((ms) => ({ ms }))}
                      idx={stripIdx}
                      isMobile={isMobile}
                      playing={playing}
                      visualMs={stripMs}
                      color={timelineColorForMs(stripMs ?? timelineSteps[stripIdx] ?? Date.now())}
                      bandMode="measurement-forecast"
                      compressAfterMs={Math.max(nextModelHour(Date.now()), ...frames.filter((f) => f.source === "nowcast").map((f) => Date.parse(f.t) + 1))}
                      nowcastEndMs={Math.max(0, ...frames.filter((f) => f.source === "nowcast").map((f) => Date.parse(f.t))) || undefined}
                      ariaLabel="Radar-Zeit"
                      formatBubble={(d) => (hybridOn ? hybridBubble(d) : fmtBubble(d, d.getTime() <= Date.now()))}
                      playhead={fluid ? playhead : undefined}
                      snapLabel={animatedPrecip && animMode === "original"}
                      labelMs={hybridOn ? (ms) => hybridShownMs(timelineSteps, ms, stepSources) : sequenceOn ? (ms) => sequenceShownMs(timelineSteps, ms) : holdOn ? (ms) => holdShownMs(timelineSteps, ms, holdTransition) : naturalOn ? (ms) => naturalShownMs(timelineSteps, ms) : undefined}
                      onScrubMs={(ms) => {
                        if (fluid) {
                          // Stufenlos: Die Karte folgt dem Finger und bleibt an der gewählten Stelle stehen.
                          if (ms !== null) {
                            scrubMsRef.current = ms;
                            userInteractedRef.current = true;
                            // Original-Modus: nur echte Zeitschritte, der nächstgelegene zum Finger.
                            if (originalRef.current) ms = timelineSteps[cursorForMs(ms)] ?? ms;
                            scrubMsRef.current = ms;
                            playhead.set(ms);
                            const step = timelineSteps[fluidSegment(timelineSteps, ms).index] ?? ms;
                            setScrubVisualMs((prev) => (prev === step ? prev : step));
                          } else if (scrubMsRef.current !== null) {
                            const at = scrubMsRef.current;
                            scrubMsRef.current = null;
                            setTimelineToMs(at);
                          }
                          return;
                        }
                        const snapped = ms === null ? null : timelineSteps[cursorForMs(ms)];
                        setScrubVisualMs(snapped);
                        if (snapped != null) setRenderMs(snapped);
                      }}
                      onChange={(i: number) => {
                        // Beim stufenlosen Ziehen bestimmt die Fingerposition die Zeit, nicht der Rasterpunkt.
                        if (!(fluid && scrubMsRef.current !== null)) setTimelineToMs(timelineSteps[i]);
                        setPlaying(false);
                      }}
                    />
                  </div>


                  {/* Next */}
                  <button
                    type="button"
                    onClick={() => {
                      setPlaying(false);
                      setTimelineToMs(
                        timelineSteps[Math.min(timelineSteps.length - 1, stripIdx + 1)],
                      );
                    }}

                    className="hidden sm:inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-neutral-200 bg-white text-neutral-700 transition hover:border-neutral-300 hover:bg-neutral-50 sm:h-7 sm:w-7"
                    aria-label="Nächster Frame"
                  >
                    <ChevronRight className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                  </button>


                  {/* Einstellungen (Speed + Loop) */}
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-neutral-200 bg-white text-neutral-700 transition hover:border-neutral-300 hover:bg-neutral-50 sm:h-7 sm:w-7"
                        aria-label="Wiedergabe-Einstellungen"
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
                      className="z-[1000] w-60 border-neutral-200 bg-white p-3 text-neutral-900 shadow-xl"
                    >
                      {animatedPrecip ? (
                        <div role="radiogroup" aria-label="Prognoseanimation" className="flex flex-col gap-1">
                          {FORECAST_ANIMATION_OPTIONS.filter((option) => !nativeForecast || option.value !== "hybrid").map((option) => (
                            <Button
                              key={option.value}
                              type="button"
                              role="radio"
                              aria-checked={animMode === option.value}
                              variant={animMode === option.value ? "default" : "ghost"}
                              className="w-full justify-start text-xs"
                              onClick={() => chooseAnimMode(option.value)}
                            >
                              {option.label}
                            </Button>
                          ))}
                          <p className="mt-1 text-[11px] leading-snug text-neutral-600" data-testid="forecast-animation-status">
                            {nativeForecast
                              ? `Aktiv: ${animMode === "original" ? "unveränderte Modellstunden" : "originale 15-Minuten-Felder"}, ICON-D2 direkt vom DWD, bis zum verfügbaren Laufende. ${NOWCAST_STANDARD_TEXT}.`
                              : forecastAnimationStatus(animMode, advectData?.status, advectData?.variant, { status: d2Data?.status, shown: frames.some((f) => f.source === "icon-d2") })}
                          </p>
                        </div>
                      ) : (
                      <div className="space-y-3">
                        <div>
                          <p className="mb-1.5 text-[11px] font-semibold text-neutral-600">
                            Geschwindigkeit
                          </p>
                          <div className="inline-flex w-full items-center rounded-full border border-neutral-200 bg-white p-0.5">
                            {(fluid ? FLUID_SPEEDS : [1, 2, 5, 10]).map((s) => {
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
                        {animatedPrecip && (
                          <div role="radiogroup" aria-label="Prognoseanimation">
                            <p className="mb-1.5 text-[11px] font-semibold text-neutral-600">
                              Prognoseanimation
                            </p>
                            <div className="flex flex-col gap-0.5 rounded-xl border border-neutral-200 bg-white p-0.5">
                              {FORECAST_ANIMATION_OPTIONS.map((o) => {
                                const active = animMode === o.value;
                                return (
                                  <button
                                    key={o.value}
                                    type="button"
                                    role="radio"
                                    aria-checked={active}
                                    onClick={() => chooseAnimMode(o.value)}
                                    className={cn(
                                      "rounded-[10px] px-2 py-1 text-left text-[11px] font-semibold transition",
                                      active ? "text-white shadow-sm" : "text-neutral-600 hover:text-neutral-900",
                                    )}
                                    style={active ? { background: BRAND } : undefined}
                                  >
                                    {o.label}
                                  </button>
                                );
                              })}
                            </div>
                            {animMode === "advect" && (
                              <p className="mt-1.5 text-[11px] leading-snug text-neutral-600">
                                {advectFrames && advectFrames.length > 0
                                  ? "Test: Zwischenbilder alle 15 Minuten sind berechnet (Höhenwind), keine Modellwerte. Ohne gesicherte Verlagerung bleibt die Originalstunde stehen."
                                  : "Noch keine Testbilder vorhanden – es läuft die normale Stundenfolge."}
                              </p>
                            )}
                            {animMode === "hybrid" && (
                              <>
                                <p className="mt-1.5 text-[11px] leading-snug text-neutral-600">
                                  Test: Nowcast als Einzelbilder, Modell in 15-Minuten-Schritten. Zwischenzustände sind berechnet («interpoliert»), keine Modellwerte: Verlagerung nur bei belegtem Höhenwind, sonst ändert sich nur die Menge am Ort.
                                  {advectFrames && advectFrames.length > 0 ? "" : " Noch keine Testbilder vorhanden – alle Zwischenzustände entstehen aus der Menge am Ort."}
                                </p>
                                <div role="radiogroup" aria-label="Dauer je Viertelstunde" className="mt-1.5 flex items-center gap-1.5">
                                  <span className="text-[11px] text-neutral-600">Je 15 min</span>
                                  <div className="flex flex-1 rounded-xl border border-neutral-200 bg-white p-0.5">
                                    {HYBRID_QUARTERS.map((ms) => {
                                      const active = hybridQuarter === ms;
                                      return (
                                        <button
                                          key={ms}
                                          type="button"
                                          role="radio"
                                          aria-checked={active}
                                          onClick={() => {
                                            writeRadarPreference(HYBRID_QUARTER_KEY, String(ms));
                                            setHybridQuarter(ms);
                                          }}
                                          className={cn(
                                            "flex-1 rounded-[10px] px-1 py-1 text-[11px] font-semibold transition",
                                            active ? "text-white shadow-sm" : "text-neutral-600 hover:text-neutral-900",
                                          )}
                                          style={active ? { background: BRAND } : undefined}
                                        >
                                          {ms} ms
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                                <FluidStatsLine read={fluidStats} />
                              </>
                            )}
                            {(animMode === "sequence" || animMode === "advect") && (
                              <div role="radiogroup" aria-label="Dauer je Modellstunde" className="mt-1.5 flex items-center gap-1.5">
                                <span className="text-[11px] text-neutral-600">Je Stunde</span>
                                <div className="flex flex-1 rounded-xl border border-neutral-200 bg-white p-0.5">
                                  {SEQUENCE_STEPS.map((ms) => {
                                    const active = sequenceStep === ms;
                                    return (
                                      <button
                                        key={ms}
                                        type="button"
                                        role="radio"
                                        aria-checked={active}
                                        onClick={() => {
                                          writeRadarPreference(SEQUENCE_STEP_KEY, String(ms));
                                          setSequenceStep(ms);
                                        }}
                                        className={cn(
                                          "flex-1 rounded-[10px] px-1 py-1 text-[11px] font-semibold transition",
                                          active ? "text-white shadow-sm" : "text-neutral-600 hover:text-neutral-900",
                                        )}
                                        style={active ? { background: BRAND } : undefined}
                                      >
                                        {ms} ms
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                            {animMode === "hold" && (
                              <div role="radiogroup" aria-label="Übergangsdauer" className="mt-1.5 flex items-center gap-1.5">
                                <span className="text-[11px] text-neutral-600">Übergang</span>
                                <div className="flex flex-1 rounded-xl border border-neutral-200 bg-white p-0.5">
                                  {HOLD_TRANSITIONS.map((ms) => {
                                    const active = holdTransition === ms;
                                    return (
                                      <button
                                        key={ms}
                                        type="button"
                                        role="radio"
                                        aria-checked={active}
                                        onClick={() => {
                                          writeRadarPreference(HOLD_TRANSITION_KEY, String(ms));
                                          setHoldTransition(ms);
                                        }}
                                        className={cn(
                                          "flex-1 rounded-[10px] px-1 py-1 text-[11px] font-semibold transition",
                                          active ? "text-white shadow-sm" : "text-neutral-600 hover:text-neutral-900",
                                        )}
                                        style={active ? { background: BRAND } : undefined}
                                      >
                                        {ms} ms
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                            {fluid && (
                              <button
                                type="button"
                                role="switch"
                                aria-checked={intensityOnly}
                                onClick={() => setIntensityOnly((v) => !v)}
                                className="mt-1.5 flex w-full items-center justify-between gap-2 text-left"
                              >
                                <span className="text-[11px] text-neutral-600">Vergleich: nur Intensität, ohne Phasenfarben</span>
                                <span
                                  className="relative h-4 w-7 shrink-0 rounded-full transition"
                                  style={{ background: intensityOnly ? BRAND : "#d4d4d4" }}
                                >
                                  <span className={cn("absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all", intensityOnly ? "left-3.5" : "left-0.5")} />
                                </span>
                              </button>
                            )}
                          </div>
                        )}
                        <div className="flex items-center justify-between">
                          <div>
                            <p className={cn(
                              "text-[11px] font-semibold",
                              data?.hasHail ? "text-neutral-700" : "text-neutral-400",
                            )}>
                              Hagel (POH)
                            </p>
                            <p className="text-[10px] text-neutral-500">
                              {data?.hasHail ? "POH-Daten & bei Gewitter abgeleitet" : "Aktuell nicht verfügbar"}
                            </p>
                          </div>
                          <Switch
                            checked={showHail && !!data?.hasHail}
                            onCheckedChange={setShowHail}
                            disabled={!data?.hasHail}
                            aria-label="Hagel-Layer"
                          />
                        </div>
                      </div>
                      )}
                    </PopoverContent>
                  </Popover>
                </div>

                {data?.warning && (
                  <p className="mt-1 truncate text-center text-[10px] text-neutral-500">
                    Hinweis: {data.warning}
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      )}



      {/* Footnote unter der Karte */}
      {data && (
        <SourceFooter minimal data={measurementLoop ? "MeteoSchweiz" : nativeForecast ? "MeteoSchweiz, DWD" : frames.some((f) => f.source === "icon-d2") ? "MeteoSchweiz, DWD, Open-Meteo" : "MeteoSchweiz, Open-Meteo"} map className={measurementLoop ? "shrink-0 px-1 text-[7px]" : "px-3 sm:px-0"}>
          {LIGHTNING_ENABLED && (
            <>
              {" · "}
              <a
                href="https://www.blitzortung.org/"
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-2 hover:text-foreground"
              >
                Blitzortung.org
              </a>{" "}
              (Blitze)
            </>
          )}
        </SourceFooter>

      )}
    </div>
  );
}


/** Öffentliche Variante mit Fehler-Auffangbereich (keine weisse Seite). */
function RadarMapWithPalette({ appPalette = false, ...props }: ComponentProps<typeof RadarMapInner> & { appPalette?: boolean }) {
  return (
    <RadarPaletteContext.Provider value={appPalette ? DISPLAY_SCALE : EMBED_DISPLAY_SCALE}>
      <RadarMapInner {...props} />
    </RadarPaletteContext.Provider>
  );
}

export const RadarMap = withErrorBoundary(RadarMapWithPalette, "Das Niederschlagsradar", 520);

