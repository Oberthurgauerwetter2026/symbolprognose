import { withErrorBoundary } from "@/components/app-error-boundary";
import { SourceFooter } from "@/components/source-footer";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { satelliteManifestQuery } from "@/lib/map-queries";
import { MapContainer, GeoJSON, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { FeatureCollection } from "geojson";
import { BOLT_YELLOW, boltJitter, boltSvg, LIGHTNING_ENABLED, type BoltColors } from "./lightning-bolt";
import {
  Pause,
  Play,
  ChevronLeft,
  ChevronRight,
  Settings,
  Maximize2,
  Minimize2,
  Loader2,
  Zap,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { SegmentBar } from "@/components/maps/segment-bar";
import { SatelliteImageStack } from "@/components/maps/satellite-image-stack";
import switzerlandData from "@/data/switzerland.json";
import {
  SATELLITE_REGIONS,
  getRegion,
  getSatelliteManifest,

  type SatelliteRegionId,
  type SatelliteFrame,
} from "@/lib/satellite.functions";
import { getLightningStrikes, type LightningStrike } from "@/lib/lightning.functions";
import { FilmstripTimeline } from "./filmstrip-timeline";
import { SatelliteCities } from "./satellite-cities";
import { SATELLITE_SWISS_BOUNDS, SATELLITE_FIT_PADDING, satelliteFitZoom } from "./satellite-framing";
import { satelliteFrameOpacity, shouldRetainSatelliteFrame } from "./satellite-frame-cache";


const WMS_URL = "https://view.eumetsat.int/geoserver/wms";
const BRAND = "#facc15";

/**
 * Attribution für die Blitzdaten. Blitzortung.org verlangt für die
 * kostenlose, nicht-kommerzielle Nutzung eine sichtbare Quellenangabe
 * mit Link — darum auch im Loop-/Embed-Modus eingeblendet.
 */
const BlitzortungLink = (
  <a
    href="https://www.blitzortung.org/"
    target="_blank"
    rel="noopener noreferrer"
    className="underline underline-offset-2 hover:text-foreground"
  >
    Blitzortung.org
  </a>
);
const SWITZERLAND = switzerlandData as unknown as FeatureCollection;

// Supersampling: fragt beim GeoServer die doppelte Pixelauflösung an und lässt
// Leaflet per CSS auf tileSize skalieren. Nur auf HiDPI-Bildschirmen — auf
// normalen Displays verdoppelt es sonst nur die Datenmenge.
const HiDpiWMS = L.TileLayer.WMS.extend({
  getTileUrl(coords: L.Coords) {
    const url = L.TileLayer.WMS.prototype.getTileUrl.call(this, coords);
    // Im Loop-/Embed-Modus bewusst ohne Supersampling: 18 Zeitschritte in
    // doppelter Auflösung sind auf der Host-Seite reine Dekodier-Last.
    if ((this.options as { noSupersample?: boolean }).noSupersample) return url;
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    if (dpr <= 1) return url;
    const size = (this.options as L.WMSOptions).tileSize as number;
    const hi = Math.round(size * Math.min(dpr, 2));
    return url
      .replace(/([?&])WIDTH=\d+/i, `$1WIDTH=${hi}`)
      .replace(/([?&])HEIGHT=\d+/i, `$1HEIGHT=${hi}`);
  },
});
const hiDpiWms = (url: string, options: L.WMSOptions & { noSupersample?: boolean }) =>
  new (HiDpiWMS as unknown as new (u: string, o: L.WMSOptions) => L.TileLayer.WMS)(url, options);


const WEEKDAY_LONG = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];

const SPEEDS = [
  { label: "0.5×", ms: 1000 },
  { label: "1×", ms: 500 },
  { label: "2×", ms: 250 },
  { label: "4×", ms: 125 },
];

function FlyToRegion({ regionId, loop = false }: { regionId: SatelliteRegionId; loop?: boolean }) {
  const map = useMap();
  useEffect(() => {
    const r = getRegion(regionId);
    const bounds = L.latLngBounds(SATELLITE_SWISS_BOUNDS);
    const padding = L.point(SATELLITE_FIT_PADDING, SATELLITE_FIT_PADDING);
    const apply = () => {
      const container = map.getContainer();
      if (container.clientWidth === 0 || container.clientHeight === 0) return;
      map.stop();
      // Alte feste Limits vor der Berechnung lösen: getBoundsZoom berücksichtigt sie.
      map.setMinZoom(0);
      map.setMaxZoom(9);
      map.invalidateSize({ animate: false, pan: false });
      let zoom = r.zoom;
      let center = L.latLng(r.center);
      if (loop || regionId === "alpen-ch") {
        const raw = map.getBoundsZoom(bounds, false, padding.multiplyBy(2));
        zoom = satelliteFitZoom(raw, r.zoom, loop);
        const halfSize = map.getSize().divideBy(2);
        // Breite Ansichten behalten den bisherigen Mittelpunkt; enge werden
        // nur dann neu zentriert, wenn ein Teil der Schweiz abgeschnitten wäre.
        const centerPoint = map.project(center, zoom);
        const southWest = map.project(bounds.getSouthWest(), zoom);
        const northEast = map.project(bounds.getNorthEast(), zoom);
        const fits = southWest.x >= centerPoint.x - halfSize.x + padding.x
          && northEast.x <= centerPoint.x + halfSize.x - padding.x
          && northEast.y >= centerPoint.y - halfSize.y + padding.y
          && southWest.y <= centerPoint.y + halfSize.y - padding.y;
        if (loop || !fits) center = map.unproject(southWest.add(northEast).divideBy(2), zoom);
      }
      const viewOptions: L.ZoomPanOptions & { reset: boolean } = { animate: false, reset: true };
      map.setView(center, zoom, viewOptions);
      map.setMinZoom(zoom);
      map.setMaxZoom(zoom);
    };
    apply();
    let timer = 0;
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(apply, 150);
    });
    observer.observe(map.getContainer());
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [regionId, map, loop]);
  return null;
}


function SwissOutline() {
  return (
    <>
      {/* dunkler Halo, damit das Gelb auch über hellen Wolken lesbar bleibt */}
      <GeoJSON
        data={SWITZERLAND}
        style={{
          color: "#1f2937",
          weight: 3.5,
          opacity: 0.55,
          fill: false,
          interactive: false,
        }}
      />
      <GeoJSON
        data={SWITZERLAND}
        style={{
          color: BRAND,
          weight: 1.8,
          opacity: 1,
          fill: false,
          interactive: false,
        }}
      />
    </>
  );
}


/**
 * Blitze frame-genau: Alter wird gegen die Zeit des angezeigten Zeitschritts
 * gerechnet, nicht gegen die Systemzeit. So erscheinen Blitze im passenden
 * Frame, altern über die folgenden Frames farblich und verschwinden nach
 * 15 Minuten Blitz-Alter.
 */
const LIGHTNING_LIFETIME_MIN = 15;
/** Obergrenze gleichzeitig gezeichneter Blitze (neueste zuerst). */
const MAX_BOLTS = 400;

function LightningLayer({
  strikes,
  frameTime,
  frameBucket,
}: {
  strikes: LightningStrike[];
  frameTime?: string;
  /** Frame-Zeit auf Minuten gerundet — nur hier wird neu gezeichnet. */
  frameBucket?: number;
}) {
  const map = useMap();
  const layerRef = useRef<L.LayerGroup | null>(null);
  const frameTimeRef = useRef(frameTime);
  frameTimeRef.current = frameTime;

  useEffect(() => {
    const pane = map.getPane("lightning") ?? map.createPane("lightning");
    pane.style.zIndex = "650";
    pane.style.pointerEvents = "none";
    const group = L.layerGroup([], { pane: "lightning" });
    group.addTo(map);
    layerRef.current = group;
    return () => {
      group.remove();
      layerRef.current = null;
    };
  }, [map]);

  useEffect(() => {
    const group = layerRef.current;
    if (!group) return;

    const ft = frameTimeRef.current;
    const refMs = ft ? Date.parse(ft) : Date.now();
    const ref = Number.isFinite(refMs) ? refMs : Date.now();

    // Erst filtern und auf die neuesten begrenzen, dann zeichnen.
    const visible: { s: LightningStrike; ageMin: number }[] = [];
    for (const s of strikes) {
      const t = Date.parse(s.t);
      if (!Number.isFinite(t)) continue;
      const ageMs = ref - t;
      // Zukünftige Blitze gehören noch nicht in diesen Zeitschritt.
      if (ageMs < 0 || ageMs > LIGHTNING_LIFETIME_MIN * 60_000) continue;
      visible.push({ s, ageMin: ageMs / 60_000 });
    }
    visible.sort((a, b) => a.ageMin - b.ageMin);
    const shown = visible.length > MAX_BOLTS ? visible.slice(0, MAX_BOLTS) : visible;

    group.clearLayers();
    for (const { s, ageMin } of shown) {
      const colors: BoltColors = BOLT_YELLOW;
      let size: number;
      let opacity: number;
      if (ageMin < 2) {
        size = 22;
        opacity = 1;
      } else if (ageMin < 8) {
        size = 18;
        opacity = 0.85 - ((ageMin - 2) / 6) * 0.5; // 0.85 → 0.35
      } else {
        size = 14;
        opacity = 0.35 - ((ageMin - 8) / 7) * 0.25; // 0.35 → 0.10
      }
      opacity = Math.max(0.08, Math.min(1, opacity));

      const { tilt } = boltJitter(s.lat, s.lon);
      L.marker([s.lat, s.lon], {
        pane: "lightning",
        interactive: false,
        keyboard: false,
        icon: L.divIcon({
          className: "satellite-lightning-bolt",
          html: boltSvg(size, opacity, false, tilt, colors),
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        }),
      }).addTo(group);
    }
  }, [strikes, frameBucket]);

  return null;
}




/**
 * Lädt die Zeitschritte in einer Warteschlange: zuerst den aktiven Frame, dann
 * radial nach aussen — höchstens `MAX_IN_FLIGHT` gleichzeitig. Der WMS-Dienst
 * antwortet pro Kachel in 0,15–9 s; alles gleichzeitig anzufragen blockiert die
 * 6 Browser-Verbindungen und liess die Karte lange leer.
 */
const MAX_IN_FLIGHT = 3;
/** Hängt ein Zeitschritt länger, gilt er als fehlgeschlagen (Dienst-Timeout). */
const FRAME_TIMEOUT_MS = 15_000;
/** So viele Fehlschläge ohne einen Erfolg ⇒ Dienststörung. */
const OUTAGE_FAIL_STREAK = 4;
/** Neuversuche pro Zeitschritt bei sporadischen Dienst-Aussetzern. */
const MAX_RETRIES = 3;
/** Kachel-Ebenen vor dem aktiven Zeitschritt (Rückwärtsscrubben). */
const WINDOW_BACK = 3;
/** Kachel-Ebenen in Abspielrichtung (Vorladen für flüssige Animation). */
const WINDOW_AHEAD = 6;
/** Handy: weniger Ebenen in einfacher Auflösung — sonst stockt der Zeitraffer und der Browser beendet die Seite. */
const LOW_MEMORY_WINDOW_BACK = 1;
const LOW_MEMORY_WINDOW_AHEAD = 3;

function FrameStack({
  provider,
  layer,
  fallbackLayer,
  tileMatrixSet,
  frames,
  activeIndex,
  initialIndex,
  onProgress,
  onOutage,
  noSupersample = false,
  lowMemory = false,
  retainLoaded = false,
  mountedLoadedRef,
}: {
  provider: "eumetsat-wms" | "gibs-wmts";
  layer: string;
  fallbackLayer?: string;
  tileMatrixSet?: string;
  frames: SatelliteFrame[];
  activeIndex: number;
  initialIndex: number;
  onProgress: (loadedIndices: number[], total: number) => void;
  onOutage?: (outage: boolean) => void;
  noSupersample?: boolean;
  lowMemory?: boolean;
  /** Einmal geladene Zeitschritte montiert lassen (App-Seite). */
  retainLoaded?: boolean;
  /** Aktuell montierte + geladene Zeitschritte (für Autoplay-Sprünge). */
  mountedLoadedRef?: React.MutableRefObject<Set<number>>;
}) {
  const map = useMap();
  const layersRef = useRef<(L.TileLayer | null)[]>([]);
  const fallbackLoadedRef = useRef<Set<number>>(new Set());
  const loadedRef = mountedLoadedRef ?? fallbackLoadedRef;
  /** Einmal geladene Zeitschritte (bleiben im HTTP-Cache) — für Filmstrip/Autoplay. */
  const everLoadedRef = useRef<Set<number>>(new Set());

  const [effectiveLayer, setEffectiveLayer] = useState(layer);
  const triedFallbackRef = useRef(false);
  const clampedActiveIndex = frames.length > 0 ? Math.min(Math.max(activeIndex, 0), frames.length - 1) : 0;
  const clampedInitialIndex = frames.length > 0 ? Math.min(Math.max(initialIndex, 0), frames.length - 1) : 0;
  // Der Manifest-Refresh liefert jede Minute ein neues Array-Objekt mit
  // identischen Zeitpunkten. Nur die Zeit-Signatur darf einen Neuaufbau
  // aller Kachel-Ebenen auslösen — sonst ruckelt es im Minutentakt.
  const framesKey = frames.map((f) => f.time).join(",");
  const framesRef = useRef(frames);
  framesRef.current = frames;
  /** Nachschub-Funktion des aktiven Effekts (Fenster nachziehen). */
  const ensureRef = useRef<((center: number) => void) | null>(null);
  /** Sichtbarkeit auf den aktiven Zeitschritt anwenden (nur wenn geladen). */
  const applyVisibilityRef = useRef<(() => void) | null>(null);
  const lastCenterRef = useRef(clampedInitialIndex);


  useEffect(() => {
    setEffectiveLayer(layer);
    triedFallbackRef.current = false;
  }, [layer]);

  useEffect(() => {
    const frames = framesRef.current;
    loadedRef.current = new Set();
    everLoadedRef.current = new Set();
    layersRef.current = new Array(frames.length).fill(null);

    const wmsOpts: L.WMSOptions & { keepBuffer?: number; updateWhenZooming?: boolean; format_options?: string } = {
      layers: effectiveLayer,
      format: "image/jpeg",
      transparent: false,
      version: "1.3.0",
      crs: L.CRS.EPSG3857,
      tileSize: 512,
      keepBuffer: 0,
      updateWhenZooming: false,
      format_options: "antialias:full;interpolation:bicubic",
      attribution:
        'Oberthurgauer Wetter · © <a href="https://www.eumetsat.int/" target="_blank" rel="noopener">EUMETSAT</a>',
    };

    const gibsOpts: L.TileLayerOptions = {
      tileSize: 256,
      minZoom: 1,
      maxZoom: 9,
      attribution:
        'Oberthurgauer Wetter · © <a href="https://earthdata.nasa.gov/" target="_blank" rel="noopener">NASA GIBS</a> · VIIRS NOAA-20',
    };

    let cancelled = false;
    let inFlight = 0;
    let failStreak = 0;
    let anySuccess = false;
    // Bis das erste Bild beantwortet ist, läuft nur diese eine Anfrage.
    let firstSettled = false;
    let queue: number[] = [];
    const retries = new Map<number, number>();
    const timers = new Set<number>();

    /** Nächste Plätze der Warteschlange füllen. */
    const pump = () => {
      if (cancelled) return;
      while (inFlight < (firstSettled ? MAX_IN_FLIGHT : 1) && queue.length > 0) {
        const next = queue.shift()!;
        mountFrame(next);
      }
    };

    /**
     * Nur einblenden, wenn der Ziel-Zeitschritt wirklich als geladene Ebene in
     * der Karte hängt. Sonst bleibt das bisherige Bild stehen — vorher blitzte
     * beim Loop-Ende der leere Hintergrund durch.
     */
    const applyVisibility = () => {
      if (cancelled) return;
      const c = lastCenterRef.current;
      const tl = layersRef.current[c];
      if (!tl || !loadedRef.current.has(c)) return;
      layersRef.current.forEach((l, i) => l?.setOpacity(
        satelliteFrameOpacity(i === c, loadedRef.current.has(i)),
      ));
    };
    applyVisibilityRef.current = applyVisibility;

    const settle = (i: number, loaded: boolean) => {
      if (cancelled) return;
      inFlight = Math.max(0, inFlight - 1);
      firstSettled = true;
      if (loaded) {
        anySuccess = true;
        failStreak = 0;
        loadedRef.current.add(i);
        if (!everLoadedRef.current.has(i)) {
          everLoadedRef.current.add(i);
          onProgress([...everLoadedRef.current], frames.length);
        }
        onOutage?.(false);
        if (i === lastCenterRef.current) applyVisibility();
      } else {

        failStreak += 1;
        // Einzelner Aussetzer des Dienstes: Zeitschritt später neu anfragen,
        // statt ihn dauerhaft als Lücke stehen zu lassen.
        const n = (retries.get(i) ?? 0) + 1;
        retries.set(i, n);
        if (anySuccess && n <= MAX_RETRIES) {
          const t = window.setTimeout(() => {
            timers.delete(t);
            if (cancelled) return;
            unmountFrame(i);
            if (!queue.includes(i)) queue.unshift(i);
            pump();
          }, 1500 * n);
          timers.add(t);
        }
        // Komplettausfall der Quelle: Laden abbrechen statt endlos anfragen.
        if (!anySuccess && failStreak >= OUTAGE_FAIL_STREAK) {
          cancelled = true;
          queue.length = 0;
          timers.forEach((t) => window.clearTimeout(t));
          timers.clear();
          onOutage?.(true);
          return;
        }
      }
      pump();
    };

    const mountFrame = (i: number) => {
      if (i < 0 || i >= frames.length || layersRef.current[i]) return;
      const f = frames[i];
      inFlight += 1;
      let done = false;
      let timer = 0;
      const finish = (loaded: boolean) => {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        timers.delete(timer);
        settle(i, loaded);
      };
      let tl: L.TileLayer;
      if (provider === "gibs-wmts") {
        const tms = tileMatrixSet ?? "GoogleMapsCompatible_Level9";
        const url =
          `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${effectiveLayer}` +
          `/default/${f.time}/${tms}/{z}/{y}/{x}.jpg`;
        tl = L.tileLayer(url, { ...gibsOpts, opacity: 0 });
      } else {
        const wl = hiDpiWms(WMS_URL, {
          ...wmsOpts,
          // Auch der aktive Zeitschritt bleibt bis zum load-Ereignis deckend
          // unsichtbar; sonst liegt eine leere Ebene über dem bisherigen Bild.
          opacity: 0,
          noSupersample,
        });

        wl.setParams({ time: f.time } as unknown as L.WMSParams, false);
        tl = wl;
      }
      // Zeitgrenze: hängende Anfragen dürfen den Ladeplatz nicht blockieren.
      timer = window.setTimeout(() => finish(false), FRAME_TIMEOUT_MS);
      timers.add(timer);
      tl.on("load", () => finish(true));
      tl.on("tileerror", () => {
        finish(false);
        if (triedFallbackRef.current) return;
        // Reserve-Layer nur, wenn der Dienst grundsätzlich antwortet.
        if (!anySuccess) return;
        if (provider === "eumetsat-wms" && fallbackLayer && fallbackLayer !== effectiveLayer) {
          triedFallbackRef.current = true;
          setEffectiveLayer(fallbackLayer);
        } else if (provider === "gibs-wmts" && effectiveLayer !== "MODIS_Terra_CorrectedReflectance_TrueColor") {
          triedFallbackRef.current = true;
          setEffectiveLayer("MODIS_Terra_CorrectedReflectance_TrueColor");
        }
      });
      tl.addTo(map);
      layersRef.current[i] = tl;
    };

    /** Ebene freigeben — Kacheln bleiben im HTTP-Cache des Browsers. */
    const unmountFrame = (i: number) => {
      const tl = layersRef.current[i];
      if (!tl) return;
      // remove muss Leaflets eigene Map-Listener lösen, bevor off sie löscht.
      tl.remove();
      tl.off();
      layersRef.current[i] = null;
      loadedRef.current.delete(i);
    };

    /**
     * Speicherbremse für Desktop und Einbettungen: nur ein Fenster um den
     * aktiven Zeitschritt bleibt montiert. In der Handy-App bleiben einmal
     * geladene, nicht hochaufgelöste Bilder zusätzlich bestehen, damit ein
     * Hin- und Herziehen sie nicht erneut laden und leer überblenden muss.
     */
    const ensureWindow = (center: number) => {
      if (cancelled || frames.length === 0) return;
      const n = frames.length;
      const c = Math.min(Math.max(center, 0), n - 1);
      // Ringförmig: am Ende der Zeitachse sind die ersten Zeitschritte schon
      // vorgeladen, damit der Loop-Wrap kein leeres Bild zeigt.
      const wrap = (i: number) => ((i % n) + n) % n;
      const back = lowMemory ? LOW_MEMORY_WINDOW_BACK : WINDOW_BACK;
      const ahead = lowMemory ? LOW_MEMORY_WINDOW_AHEAD : WINDOW_AHEAD;
      const keep = new Set<number>();
      for (let d = -back; d <= ahead; d++) keep.add(wrap(c + d));
      for (let i = 0; i < n; i++) {
        if (!shouldRetainSatelliteFrame(keep.has(i), everLoadedRef.current.has(i), retainLoaded)) {
          unmountFrame(i);
        }
      }
      // Reihenfolge: aktiver Frame, dann in Abspielrichtung, dann zurück.
      queue = [];
      const order = [c];
      for (let d = 1; d <= Math.max(ahead, back); d++) {
        if (d <= ahead) order.push(wrap(c + d));
        if (d <= back) order.push(wrap(c - d));
      }
      for (const i of order) {
        if (layersRef.current[i]) continue;
        if (i === c) mountFrame(i);
        else if (!queue.includes(i)) queue.push(i);
      }
      pump();
    };

    ensureRef.current = ensureWindow;
    onProgress([], frames.length);
    onOutage?.(false);
    lastCenterRef.current = clampedInitialIndex;
    ensureWindow(clampedInitialIndex);

    return () => {
      cancelled = true;
      ensureRef.current = null;
      applyVisibilityRef.current = null;
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
      layersRef.current.forEach((tl) => {
        tl?.remove();
        tl?.off();
      });
      layersRef.current = [];
      loadedRef.current = new Set();
      everLoadedRef.current = new Set();
    };

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, provider, effectiveLayer, tileMatrixSet, framesKey, clampedInitialIndex, noSupersample, lowMemory, retainLoaded]);

  // Fenster mitziehen; Sichtbarkeit erst wenn der Ziel-Frame geladen ist.
  useEffect(() => {
    lastCenterRef.current = clampedActiveIndex;
    ensureRef.current?.(clampedActiveIndex);
    applyVisibilityRef.current?.();

  }, [clampedActiveIndex]);

  return null;
}


// ---------- Timeline ----------
// SatelliteTimeline wurde durch die geteilte FilmstripTimeline ersetzt.

function fmtBubble(d: Date): string {
  const wd = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"][d.getDay()];
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${wd}, ${hh}:${mm}`;
}


function SatelliteMapInner({
  bare = false,
  loop = false,
  tabs = false,
  lightningInitiallyActive,
}: {
  bare?: boolean;
  loop?: boolean;
  /** App-Seite: Ausschnittwahl als Leiste über der Karte. */
  tabs?: boolean;
  lightningInitiallyActive?: boolean;
} = {}) {
  const [regionId, setRegionId] = useState<SatelliteRegionId>("alpen-ch");
  const region = useMemo(() => getRegion(regionId), [regionId]);
  const isMobile = useIsMobile();
  // Nur App-Seite; einmal beim Start bestimmt, damit die Bildebenen nicht nachträglich neu aufgebaut werden.
  const [lowMemory] = useState(
    () => tabs && typeof window !== "undefined" && (window.innerWidth < 768 || window.matchMedia("(pointer: coarse)").matches),
  );

  const wrapperRef = useRef<HTMLDivElement>(null);
  // Nur arbeiten, wenn das Widget wirklich sichtbar ist: im Embed auf einer
  // fremden Seite liefen Animation und Refresh sonst dauerhaft im Hintergrund
  // und liessen die Host-Seite stocken.
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const el = wrapperRef.current;
    let onScreen = true;
    const update = () => setVisible(onScreen && document.visibilityState !== "hidden");
    const onVis = () => update();
    document.addEventListener("visibilitychange", onVis);
    let io: IntersectionObserver | null = null;
    if (el && "IntersectionObserver" in window) {
      io = new IntersectionObserver(
        (entries) => {
          onScreen = entries.some((e) => e.isIntersecting);
          update();
        },
        { rootMargin: "100px" },
      );
      io.observe(el);
    }
    update();
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      io?.disconnect();
    };
  }, []);

  const { data, isLoading } = useQuery({
    ...satelliteManifestQuery(regionId),
    refetchInterval: visible ? 60_000 : false,
  });

  const [lightningPref, setLightningPref] = useState<boolean>(() => {
    if (lightningInitiallyActive !== undefined) return lightningInitiallyActive;
    if (typeof window === "undefined") return true;
    return window.localStorage.getItem("sat.lightning") !== "0";
  });
  // Blitze sind global deaktiviert; die Einstellung bleibt gespeichert.
  const showLightning = LIGHTNING_ENABLED && lightningPref;
  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem("sat.lightning", lightningPref ? "1" : "0");
  }, [lightningPref]);
  const { data: lightningData } = useQuery({
    queryKey: ["lightning"],
    queryFn: () => getLightningStrikes(),
    enabled: showLightning && visible,
    staleTime: 20_000,
    refetchInterval: visible ? 30_000 : false,
  });
  const lightningStrikes = useMemo(() => lightningData?.strikes ?? [], [lightningData]);



  const frames = useMemo(() => data?.frames ?? [], [data]);
  // Vorgeladene Bilder nutzen; lässt sich keines laden, Live-Kacheln nehmen.
  const newestImage = frames[frames.length - 1]?.images?.wide ?? null;
  const [brokenImage, setBrokenImage] = useState<string | null>(null);
  const imageBounds =
    newestImage && newestImage !== brokenImage && frames.every((f) => f.images) ? data?.imageBounds : undefined;
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speedMs, setSpeedMs] = useState(500);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [loadedIdx, setLoadedIdx] = useState<number[]>([]);
  const [outage, setOutage] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);



  const total = frames.length;
  const loaded = loadedIdx.length;
  const loadedSet = useMemo(() => new Set(loadedIdx), [loadedIdx]);
  // Erst abspielen, wenn genügend Zeitschritte da sind — sonst blitzen leere
  // Bilder durch.
  // Das Handy lädt live nur ein kleines Fenster: nie mehr verlangen, als darin Platz hat.
  const frameWindow = lowMemory ? LOW_MEMORY_WINDOW_BACK + LOW_MEMORY_WINDOW_AHEAD + 1 : total;
  const ready = total > 0 && loaded >= Math.max(2, Math.min(frameWindow, Math.ceil(total / 3)));


  const lastTimeRef = useRef<string | null>(null);
  /** Vom FrameStack gepflegt: aktuell montierte + geladene Zeitschritte. */
  const mountedLoadedRef = useRef<Set<number>>(new Set());
  const initialIndexRef = useRef<number>(0);
  const safeIndex = total > 0 ? Math.min(Math.max(index, 0), total - 1) : 0;
  const safeInitialIndex = total > 0 ? Math.min(Math.max(initialIndexRef.current, 0), total - 1) : 0;
  // Blitz-Alterung nur minütlich neu zeichnen, nicht bei jedem 500-ms-Frame.
  const frameBucket = useMemo(() => {
    const t = frames[safeIndex]?.time;
    const ms = t ? Date.parse(t) : NaN;
    return Number.isFinite(ms) ? Math.floor(ms / 60_000) : 0;
  }, [frames, safeIndex]);

  useEffect(() => {
    if (frames.length === 0) return;
    if (lastTimeRef.current === null) {
      const last = frames.length - 1;
      setIndex(last);
      initialIndexRef.current = last;
      lastTimeRef.current = frames[last].time;
      return;
    }
    const idx = frames.findIndex((f) => f.time === lastTimeRef.current);
    if (idx >= 0) {
      setIndex(idx);
      initialIndexRef.current = idx;
    } else {
      const last = frames.length - 1;
      setIndex(last);
      initialIndexRef.current = last;
      lastTimeRef.current = frames[last].time;
    }
  }, [frames]);

  useEffect(() => {
    if (total === 0 || index === safeIndex) return;
    setIndex(safeIndex);
    lastTimeRef.current = frames[safeIndex]?.time ?? null;
    initialIndexRef.current = safeIndex;
  }, [frames, index, safeIndex, total]);

  useEffect(() => {
    setLoadedIdx([]);
    setPlaying(false);
    setOutage(false);
  }, [regionId]);

  // Nach einer erkannten Dienststörung einmal automatisch neu versuchen.
  useEffect(() => {
    if (!outage) return;
    const t = window.setTimeout(() => {
      setOutage(false);
      setLoadedIdx([]);
      setReloadKey((k) => k + 1);
    }, 60_000);
    return () => window.clearTimeout(t);
  }, [outage]);

  const retryLoad = () => {
    setOutage(false);
    setLoadedIdx([]);
    setReloadKey((k) => k + 1);
  };


  useEffect(() => {
    if (ready && !playing && total >= 2) setPlaying(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  useEffect(() => {
    if (!playing || total < 2 || !ready || !visible) return;
    const t = window.setInterval(() => {
      setIndex((i) => {
        // Nur auf montierte und geladene Zeitschritte springen — sonst würde
        // beim Wechsel kurz der leere Hintergrund erscheinen.
        const mounted = mountedLoadedRef.current;
        let next = i;
        // Handy: nur vorwärts im geladenen Fenster suchen, sonst spränge das Bild zurück.
        const reach = lowMemory ? Math.min(total, LOW_MEMORY_WINDOW_AHEAD) : total;
        for (let step = 1; step <= reach; step++) {
          const cand = (i + step) % total;
          if (mounted.has(cand)) {
            next = cand;
            break;
          }
        }
        lastTimeRef.current = frames[next]?.time ?? null;
        return next;
      });
    }, speedMs);
    return () => window.clearInterval(t);
  }, [playing, speedMs, total, ready, frames, visible, lowMemory]);




  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === "Space") {
        e.preventDefault();
        setPlaying((p) => !p);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = wrapperRef.current;
    if (!el) return;
    if (!document.fullscreenElement) void el.requestFullscreen?.();
    else void document.exitFullscreen?.();
  }, []);

  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const layer = data?.layer ?? region.layer;
  const source = (data?.provider ?? region.provider ?? "eumetsat-wms") === "gibs-wmts" ? "NASA GIBS, NOAA" : "EUMETSAT";
  const handleTimelineChange = useCallback(
    (n: number) => {
      setPlaying(false);
      setIndex(n);
      lastTimeRef.current = frames[n]?.time ?? null;
    },
    [frames],
  );

  const showSwiss = regionId === "alpen-ch" || regionId === "europa-geocolour";

  return (
    <>
    {tabs && !loop && (
      <SegmentBar
        label="Ausschnitt"
        className="mb-3"
        value={regionId}
        options={SATELLITE_REGIONS.map((r) => ({ value: r.id, label: r.shortLabel }))}
        onChange={setRegionId}
      />
    )}
    <div
      ref={wrapperRef}
      data-satellite-frame
      className={cn(
        "relative overflow-hidden rounded-lg border bg-card shadow-sm",
        bare && "h-full rounded-none border-0 shadow-none",
      )}
    >
      {/* Top bar */}
      {!loop && (
      <div className="pointer-events-none absolute left-3 right-3 top-3 z-[500] flex items-start justify-between gap-2">

        <div className="pointer-events-auto flex min-w-0 items-center gap-2">
          {!tabs && <div className="flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full border border-neutral-200/80 bg-white/90 p-0.5 shadow-sm backdrop-blur">
            {SATELLITE_REGIONS.map((r) => {
              const active = r.id === regionId;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setRegionId(r.id)}
                  className={cn(
                    "whitespace-nowrap rounded-full px-3 h-8 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2",
                    active
                      ? "text-neutral-900 shadow-sm"
                      : "text-neutral-700 hover:bg-neutral-100",
                  )}
                  style={
                    active
                      ? { background: BRAND, ['--tw-ring-color' as never]: BRAND }
                      : { ['--tw-ring-color' as never]: BRAND }
                  }
                  aria-pressed={active}
                >
                  {r.shortLabel}
                </button>
              );
            })}
          </div>}
          {!ready && total > 0 && (
            <div className="hidden sm:inline-flex items-center rounded-full border border-neutral-200/80 bg-white/90 px-3 h-8 text-xs font-medium shadow-sm backdrop-blur">
              <Loader2 className="mr-1.5 h-3 w-3 animate-spin" />
              {loaded}/{total}
            </div>
          )}
        </div>
        <div className="pointer-events-auto flex items-center gap-1.5">
          {LIGHTNING_ENABLED && (
            <button
              type="button"
              onClick={() => setLightningPref((v) => !v)}
              className={cn(
                "inline-flex h-8 w-8 items-center justify-center rounded-full border shadow-sm backdrop-blur transition focus-visible:outline-none focus-visible:ring-2",
                showLightning
                  ? "border-amber-300 bg-amber-400 text-white hover:bg-amber-500"
                  : "border-neutral-200/80 bg-white/90 text-neutral-700 hover:bg-neutral-100",
              )}
              style={{ ['--tw-ring-color' as never]: BRAND }}
              title={showLightning ? "Blitze ausblenden" : "Blitze einblenden"}
              aria-label={showLightning ? "Blitze ausblenden" : "Blitze einblenden"}
              aria-pressed={showLightning}
            >
              <Zap className="h-4 w-4" />
            </button>
          )}

          <button
            type="button"
            onClick={toggleFullscreen}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-neutral-200/80 bg-white/90 text-neutral-700 shadow-sm backdrop-blur transition hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2"
            style={{ ['--tw-ring-color' as never]: BRAND }}
            title={isFullscreen ? "Vollbild verlassen" : "Vollbild"}
            aria-label={isFullscreen ? "Vollbild verlassen" : "Vollbild"}
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
        </div>

      </div>
      )}

      {/* Map */}

      <div data-desktop-map={!bare || undefined} className={cn("relative", bare ? "h-full min-h-[400px]" : tabs ? "h-[clamp(220px,calc(100svh-300px),480px)] sm:h-[620px]" : "h-[620px]")}>
        <MapContainer
          center={region.center}
          zoom={region.zoom}
          minZoom={region.zoom}
          maxZoom={region.zoom}
          zoomSnap={loop ? 1 : 0.25}
          zoomAnimation={false}
          fadeAnimation={!tabs}
          zoomControl={false}
          attributionControl={false}
          scrollWheelZoom={false}
          doubleClickZoom={false}
          touchZoom={false}
          boxZoom={false}
          keyboard={false}
          dragging={false}
          worldCopyJump
          className="absolute inset-0 z-0 bg-black"
        >
          <FlyToRegion regionId={regionId} loop={loop} />
          {imageBounds ? (
            <SatelliteImageStack
              key={`${regionId}-${reloadKey}`}
              frames={frames}
              imageBounds={imageBounds}
              activeIndex={safeIndex}
              onProgress={setLoadedIdx}
              onBroken={() => {
                setBrokenImage(newestImage);
                setLoadedIdx([]);
              }}
              mountedLoadedRef={mountedLoadedRef}
            />
          ) : frames.length > 0 && (
            <FrameStack
              key={`${regionId}-${layer}-${reloadKey}`}
              provider={data?.provider ?? region.provider ?? "eumetsat-wms"}
              layer={layer}
              fallbackLayer={data?.fallbackLayer ?? region.fallbackLayer}
              tileMatrixSet={data?.tileMatrixSet ?? region.tileMatrixSet}
              frames={frames}
              activeIndex={safeIndex}
              initialIndex={safeInitialIndex}
              onProgress={(indices) => setLoadedIdx(indices)}
              onOutage={setOutage}
              noSupersample={loop || tabs}
              lowMemory={lowMemory}
              retainLoaded={tabs}
              mountedLoadedRef={mountedLoadedRef}
            />
          )}
          {showSwiss && <SwissOutline />}
          {regionId === "alpen-ch" && <SatelliteCities europe={false} />}
          {showLightning && (
            <LightningLayer
              strikes={lightningStrikes}
              frameTime={frames[safeIndex]?.time}
              frameBucket={frameBucket}
            />
          )}

        </MapContainer>
        {loop && frames.length > 0 && frames[safeIndex]?.time && (
          <div className="pointer-events-none absolute right-3 top-3 z-[450]">
            <div className="flex items-center gap-2 rounded-full border border-white/15 bg-black/40 px-3 py-1.5 shadow-lg backdrop-blur-md">
              <div
                className="h-1.5 w-1.5 rounded-full shadow-[0_0_8px_rgba(250,204,21,0.6)]"
                style={{ background: BRAND }}
                aria-hidden="true"
              />
              <span className="text-xs font-medium tracking-wide text-white/95">
                <span className="opacity-70">
                  {new Intl.DateTimeFormat("de-CH", {
                    timeZone: "Europe/Zurich",
                    day: "2-digit",
                    month: "2-digit",
                  }).format(new Date(frames[safeIndex].time))}
                </span>
                <span className="mx-1 text-[10px] opacity-40" aria-hidden="true">|</span>
                <span className="tabular-nums">
                  {new Intl.DateTimeFormat("de-CH", {
                    timeZone: "Europe/Zurich",
                    hour: "2-digit",
                    minute: "2-digit",
                  }).format(new Date(frames[safeIndex].time))}
                </span>
              </span>
            </div>
          </div>
        )}


        {isLoading && total === 0 && (
          <div className="absolute inset-0 z-[400] flex items-center justify-center bg-background/60 backdrop-blur-sm">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        )}

        {!isLoading && total === 0 && (
          <div className="absolute inset-0 z-[400] flex items-center justify-center bg-background/80">
            <div className="rounded-md border bg-card px-4 py-3 text-sm text-muted-foreground shadow-sm">
              Satellitenbilder vorübergehend nicht verfügbar.
            </div>
          </div>
        )}

        {outage && total > 0 && (
          <div className="absolute inset-x-0 top-3 z-[460] flex justify-center px-3">
            <div className="flex items-center gap-3 rounded-full border border-white/15 bg-black/50 px-4 py-2 shadow-lg backdrop-blur-md">
              <span className="text-xs font-medium text-white/95">
                Satellitenbilder derzeit nicht verfügbar (Störung bei EUMETSAT)
              </span>
              <button
                type="button"
                onClick={retryLoad}
                className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-white/25"
              >
                Erneut versuchen
              </button>
            </div>
          </div>
        )}

      </div>

      {/* Steuerpanel — bare: schwebend über der Karte; sonst Panel unter der Karte (analog Radar) */}
      {!loop && total > 0 && (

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
              <div className="flex items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={() => setPlaying((p) => !p)}
                  disabled={!ready}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-neutral-900 shadow-sm transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 disabled:opacity-50 sm:h-7 sm:w-7"
                  style={{ background: BRAND, borderColor: BRAND, ['--tw-ring-color' as never]: BRAND }}
                  aria-label={playing ? "Pause" : "Play"}
                >
                  {playing ? <Pause className="h-4 w-4 sm:h-3.5 sm:w-3.5" /> : <Play className="h-4 w-4 translate-x-px sm:h-3.5 sm:w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => handleTimelineChange(Math.max(safeIndex - 1, 0))}
                  className="hidden sm:inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-neutral-200 bg-white text-neutral-700 transition hover:border-neutral-300 hover:bg-neutral-50 sm:h-7 sm:w-7"
                  aria-label="Vorheriger Frame"
                >
                  <ChevronLeft className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                </button>

                <div className="min-w-0 flex-1">
                  <FilmstripTimeline
                    frames={frames.map((f) => ({ ms: Date.parse(f.time) }))}
                    idx={safeIndex}
                    onChange={handleTimelineChange}
                    isMobile={isMobile}
                    playing={playing}
                    color={tabs ? "var(--brand-blue)" : BRAND}
                    bandMode="measurement-only"
                    ariaLabel="Satellit-Zeit"
                    formatBubble={fmtBubble}
                  />
                </div>


                <button
                  type="button"
                  onClick={() => handleTimelineChange(Math.min(safeIndex + 1, total - 1))}
                  className="hidden sm:inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-neutral-200 bg-white text-neutral-700 transition hover:border-neutral-300 hover:bg-neutral-50 sm:h-7 sm:w-7"
                  aria-label="Nächster Frame"
                >
                  <ChevronRight className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                </button>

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
                    className="z-[1000] w-56 border-neutral-200 bg-white p-3 text-neutral-900 shadow-xl"
                  >
                    <p className="mb-1.5 text-[11px] font-semibold text-neutral-600">
                      Geschwindigkeit
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {SPEEDS.map((s) => {
                        const active = s.ms === speedMs;
                        return (
                          <button
                            key={s.ms}
                            type="button"
                            onClick={() => setSpeedMs(s.ms)}
                            className={cn(
                              "rounded-full px-3 h-7 text-xs font-medium transition",
                              active
                                ? "text-neutral-900"
                                : "border border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50",
                            )}
                            style={active ? { background: BRAND } : undefined}
                          >
                            {s.label}
                          </button>
                        );
                      })}
                    </div>
                  </PopoverContent>
                </Popover>
              </div>
            </div>
          </div>
      )}

      {/* Quellenangabe — statisch unterhalb von Karte und Steuerpanel */}
      <SourceFooter data={source} className="px-3 pb-2 shrink-0" updated={data?.updatedAt ? new Intl.DateTimeFormat("de-CH", { timeZone: "Europe/Zurich", hour: "2-digit", minute: "2-digit" }).format(new Date(data.updatedAt)) : undefined}>
        {showLightning ? <> · Blitze: {BlitzortungLink}</> : null}
      </SourceFooter>
    </div>
    </>
  );
}



/** Öffentliche Variante mit Fehler-Auffangbereich (keine weisse Seite). */
export const SatelliteMap = withErrorBoundary(SatelliteMapInner, "Das Satellitenbild", 520);
