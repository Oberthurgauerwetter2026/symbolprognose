import { withErrorBoundary } from "@/components/app-error-boundary";
import { SourceFooter } from "@/components/source-footer";
import { ForeignReliefLayers } from "@/components/maps/foreign-relief-layers";
import { RadarPageGradient } from "@/components/maps/radar-page-gradient";
import { LAKE_FULL, REGION_HOLES } from "@/components/maps/radar-base-geo";
import { DockZoomControl } from "@/components/maps/map-dock";
import { FilmstripTimeline } from "@/components/maps/filmstrip-timeline";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  MapContainer,
  GeoJSON,
  Marker,
  TileLayer,
  useMap,
  useMapEvents,
} from "react-leaflet";

function ZoomWatcher({ onZoom }: { onZoom: (z: number) => void }) {
  const map = useMapEvents({
    zoomend: () => onZoom(map.getZoom()),
  });
  return null;
}

function BoundsFitter({ bounds }: { bounds: L.LatLngBoundsExpression }) {
  const map = useMap();
  useEffect(() => {
    const fit = () => {
      map.invalidateSize();
      const w = map.getContainer().clientWidth;
      // Padding so randständige Marker-Pills (250×72 px, geo-zentriert) komplett sichtbar bleiben.
      // Auf schmalen Viewports moderat reduziert, damit die Karte nicht zu stark herauszoomt.
      const isNarrow = w < 480;
      const padX = isNarrow ? 70 : 130;
      const padY = isNarrow ? 44 : 48;
      map.fitBounds(bounds, { padding: [padX, padY] });
      if (isNarrow) map.panBy([0, -18], { animate: false });
    };
    fit();
    window.addEventListener("resize", fit);
    window.addEventListener("orientationchange", fit);
    const ro = new ResizeObserver(fit);
    ro.observe(map.getContainer());
    return () => {
      window.removeEventListener("resize", fit);
      window.removeEventListener("orientationchange", fit);
      ro.disconnect();
    };
  }, [map, bounds]);
  return null;
}

import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { renderToStaticMarkup } from "react-dom/server";
import type { Feature, FeatureCollection, Polygon } from "geojson";

import regionData from "@/data/region.json";
import lakeData from "@/data/lake.json";
import thurgauData from "@/data/thurgau.json";
import switzerlandData from "@/data/switzerland.json";
import { useServerFn } from "@tanstack/react-start";
import { regionForecastQuery } from "@/lib/map-queries";
import type { ForecastResponse } from "@/lib/weather";
import { isDayAtIso, searchLocations } from "@/lib/weather";

import { WeatherIcon } from "@/components/weather-icons";
import { Slider } from "@/components/ui/slider";
import { ScrollEdgeShadows } from "@/components/ui/scroll-edge-shadows";
import { cn } from "@/lib/utils";
import { LocationSearch } from "@/components/location-search";

import { SPOTS, type Spot } from "@/data/spots";
import { useActiveWarnings } from "@/hooks/use-warnings";
import { regionIdForPoint, warningsForRegion } from "@/lib/warnings-lookup";
import { getHazard, LEVELS, WP_WARN_URL, type HazardId, type WarnLevel } from "@/lib/warnings-config";
import type { WarningDTO } from "@/lib/warnings.functions";

/** Öffnet die WP-Warnseite: im Embed im übergeordneten Fenster, sonst neuer Tab. */
function openWarnPage() {
  if (typeof window === "undefined") return;
  const embedded = window.self !== window.top;
  // Seiten der App bleiben in der App; nur Einbettungen führen weiter zur bisherigen Webseite.
  if (!embedded && !window.location.pathname.startsWith("/embed")) {
    window.location.assign("/karten/warnungen");
    return;
  }
  if (embedded) {
    try {
      window.top!.location.href = WP_WARN_URL;
      return;
    } catch {
      /* Cross-Origin: Fallback auf neuen Tab */
    }
  }
  window.open(WP_WARN_URL, "_blank", "noopener,noreferrer");
}



const BRAND = "#2561a1";


const REGION = regionData as unknown as FeatureCollection;
const LAKE = lakeData as unknown as FeatureCollection;
const THURGAU = thurgauData as unknown as FeatureCollection;
const SWITZERLAND = switzerlandData as unknown as FeatureCollection;

const OUTSIDE_MASK: FeatureCollection = (() => {
  const holes: number[][][] = [];
  const collect = (fc: FeatureCollection) => {
    for (const f of fc.features) {
      const g = f.geometry;
      if (!g) continue;
      if (g.type === "Polygon") {
        if (g.coordinates[0]) holes.push(g.coordinates[0]);
      } else if (g.type === "MultiPolygon") {
        for (const poly of g.coordinates) {
          if (poly[0]) holes.push(poly[0]);
        }
      }
    }
  };
  holes.push(...REGION_HOLES);
  collect(LAKE);
  const world: number[][] = [
    [-180, -85],
    [180, -85],
    [180, 85],
    [-180, 85],
    [-180, -85],
  ];
  const feat: Feature<Polygon> = {
    type: "Feature",
    properties: {},
    geometry: { type: "Polygon", coordinates: [world, ...holes] },
  };
  return { type: "FeatureCollection", features: [feat] };
})();

const OUTSIDE_CH_MASK: FeatureCollection = (() => {
  const holes: number[][][] = [];
  const collect = (fc: FeatureCollection) => {
    for (const f of fc.features) {
      const g = f.geometry;
      if (!g) continue;
      if (g.type === "Polygon") {
        if (g.coordinates[0]) holes.push(g.coordinates[0]);
      } else if (g.type === "MultiPolygon") {
        for (const poly of g.coordinates) {
          if (poly[0]) holes.push(poly[0]);
        }
      }
    }
  };
  collect(SWITZERLAND);
  collect(LAKE);
  const world: number[][] = [
    [-180, -85],
    [180, -85],
    [180, 85],
    [-180, 85],
    [-180, -85],
  ];
  const feat: Feature<Polygon> = {
    type: "Feature",
    properties: {},
    geometry: { type: "Polygon", coordinates: [world, ...holes] },
  };
  return { type: "FeatureCollection", features: [feat] };
})();

function formatDayLabel(d: Date, offset: number): { top: string; sub: string } {
  if (offset === 0) return { top: "Heute", sub: dateSub(d) };
  if (offset === 1) return { top: "Morgen", sub: dateSub(d) };
  const wd = new Intl.DateTimeFormat("de-CH", { weekday: "short" }).format(d);
  return { top: wd.replace(".", ""), sub: dateSub(d) };
}

function dateSub(d: Date) {
  return `${d.getDate()}.${d.getMonth() + 1}.`;
}

const MARKER_PILL_CLASS = "region-map-pill";

function MarkerPill({
  name,
  mode,
  tMin,
  tMax,
  tNow,
  code,
  mchCode,
  isDay,
  precip,
  precipProb,
  precipHours,
  thunderHours,
  isSnow,
  sunshineRatio,
  cloudLow,
  cloudMid,
  cloudHigh,
  warnings,
  compact,
}: {
  name: string;
  mode: "hourly" | "daily";
  tMin: number;
  tMax: number;
  tNow: number;
  code: number;
  mchCode?: number;
  isDay: boolean;
  precip?: number;
  precipProb?: number;
  precipHours?: number;
  thunderHours?: number;
  isSnow?: boolean;
  sunshineRatio?: number;
  cloudLow?: number;
  cloudMid?: number;
  cloudHigh?: number;
  warnings?: WarningDTO[];
  compact: boolean;
}) {
  const topWarning = warnings && warnings.length > 0 ? warnings[0] : null;
  const warnLevel = topWarning ? LEVELS[(Math.max(1, Math.min(3, topWarning.level)) as WarnLevel)] : null;
  return (
    <div
      className={MARKER_PILL_CLASS}
      style={{
        position: "relative",
        display: "inline-flex",
        alignItems: "center",
        padding: compact ? "6px 12px 6px 22px" : "8px 16px 8px 28px",
        borderRadius: 999,
        background: BRAND,
        border: warnLevel ? `2px solid ${warnLevel.color}` : "1px solid rgba(255,255,255,0.25)",
        boxShadow: "0 2px 8px rgba(0,0,0,0.18), 0 1px 2px rgba(0,0,0,0.10)",
        fontFamily: '"Figtree", system-ui, sans-serif',
        color: "#fff",
        lineHeight: 1.15,
        cursor: "default",
        transition: "transform 120ms ease, box-shadow 150ms ease",
        whiteSpace: "nowrap",
      }}
    >
      {warnings && warnings.length > 0 && (
        <span
          style={{
            position: "absolute",
            top: -10,
            right: -8,
            display: "inline-flex",
            alignItems: "center",
          }}
        >
          {warnings.map((w, i) => {
            const def = LEVELS[Math.max(1, Math.min(3, w.level)) as WarnLevel];
            const Icon = getHazard(w.hazard as HazardId).icon;
            const advisoryBg = `repeating-linear-gradient(45deg, ${def.color} 0 3px, rgba(255,255,255,0.92) 3px 7px)`;
            return (
              <span
                key={w.id ?? `${w.hazard}-${w.level}`}
                title={w.hazard}
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 999,
                  background: def.color,
                  backgroundImage: w.advisory ? advisoryBg : undefined,
                  color: w.advisory ? def.color : def.textOnColor,
                  border: "1.5px solid rgba(255,255,255,0.9)",
                  boxShadow: "0 1px 4px rgba(0,0,0,0.35)",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  marginLeft: i === 0 ? 0 : -6,
                  zIndex: warnings.length - i,
                  position: "relative",
                }}
              >
                <Icon width={15} height={15} strokeWidth={2.4} />
              </span>
            );
          })}
        </span>
      )}

      <span
        style={{
          position: "absolute",
          left: compact ? -34 : -44,
          top: "50%",
          transform: "translateY(-50%)",
          pointerEvents: "none",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: compact ? 56 : 71,
          height: compact ? 56 : 71,
        }}
      >
        <span style={{ display: "inline-flex", filter: "drop-shadow(0 3px 5px rgba(0,0,0,0.45)) drop-shadow(0 1px 2px rgba(0,0,0,0.35))" }}>
          <WeatherIcon
            code={code}
            mchCode={mchCode}
            isDay={isDay}
            size={compact ? 56 : 71}
            scope={mode}
            precip={precip}
            precipProb={precipProb}
            precipHours={precipHours}
            thunderHours={thunderHours}
            isSnow={isSnow}
            sunshineRatio={sunshineRatio}
            cloudLow={cloudLow}
            cloudMid={cloudMid}
            cloudHigh={cloudHigh}
            temp={mode === "hourly" ? tNow : tMax}
          />
        </span>
      </span>



      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <span
          style={{
            fontSize: compact ? 10 : 12,
            fontWeight: 600,
            color: "rgba(255,255,255,0.85)",
            letterSpacing: "0.04em",
            lineHeight: 1,
            textTransform: "uppercase",
          }}
        >
          {name}
        </span>
        <div style={{ display: "flex", gap: 4, alignItems: "baseline" }}>
          {mode === "daily" ? (
            <>
              <span style={{ fontSize: compact ? 12 : 14, fontWeight: 600, color: "rgba(255,255,255,0.75)" }}>
                {Number.isFinite(tMin) ? `${Math.round(tMin)}°` : "–"}
              </span>
              <span style={{ fontSize: compact ? 10 : 12, color: "rgba(255,255,255,0.45)" }}>/</span>
              <span style={{ fontSize: compact ? 14 : 16, fontWeight: 700, color: "#fff" }}>
                {Number.isFinite(tMax) ? `${Math.round(tMax)}°` : "–"}
              </span>
            </>
          ) : (
            <span style={{ fontSize: compact ? 14 : 16, fontWeight: 700, color: "#fff" }}>
              {Number.isFinite(tNow) ? `${Math.round(tNow)}°` : "–"}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}


function computeIsDayFromSun(
  absoluteHour: number,
  dayIdx: number,
  daily: ForecastResponse["daily"] | undefined,
): boolean {
  const base = new Date();
  base.setHours(0, 0, 0, 0);
  const t = new Date(base.getTime() + absoluteHour * 3600_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  const iso = `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}T${pad(t.getHours())}:${pad(t.getMinutes())}`;
  const sr = daily?.sunrise?.[dayIdx];
  const ss = daily?.sunset?.[dayIdx];
  const dayKey = iso.slice(0, 10);
  const localDaily =
    sr && ss && sr.slice(0, 10) === dayKey
      ? { time: [dayKey], sunrise: [sr], sunset: [ss] }
      : daily;
  return isDayAtIso(iso, localDaily);
}


function SpotMarker({
  spot,
  mode,
  dayIdx,
  absoluteHour,
  data,
  warnings,
  compact,
}: {
  spot: Spot;
  mode: "hourly" | "daily";
  dayIdx: number;
  absoluteHour: number;
  data: ForecastResponse | undefined;
  warnings?: WarningDTO[];
  compact: boolean;
}) {



  const icon = useMemo(() => {
    const ICON_W = compact ? 205 : 250;
    const ICON_H = compact ? 62 : 72;
    const hasAnyWarning = !!warnings && warnings.length > 0;
    const cursor = hasAnyWarning ? "pointer" : "default";
    const wrap = (inner: string) =>
      `<div style="width:${ICON_W}px;height:${ICON_H}px;display:flex;align-items:center;justify-content:center;cursor:${cursor};">${inner}</div>`;

    if (!data) {
      return L.divIcon({
        html: wrap(
          renderToStaticMarkup(
            <div
              style={{
                padding: "6px 14px",
                borderRadius: 999,
                background: BRAND,
                border: "1px solid rgba(255,255,255,0.25)",
                boxShadow: "0 2px 8px rgba(0,0,0,0.18)",
                color: "rgba(255,255,255,0.85)",
                fontFamily: '"Figtree", system-ui, sans-serif',
                fontSize: 12,
                fontWeight: 600,
                textTransform: "uppercase",
                letterSpacing: "0.04em",
                cursor: "default",
                whiteSpace: "nowrap",
              }}
            >
              {spot.name}
            </div>,
          ),
        ),
        className: "region-map-marker",
        iconSize: [ICON_W, ICON_H],
        iconAnchor: [ICON_W / 2, ICON_H / 2],
      });
    }
    const code =
      mode === "daily"
        ? data.daily.weathercode[dayIdx] ?? 0
        : data.hourly.weathercode[absoluteHour] ??
          data.daily.weathercode[dayIdx] ??
          0;
    const mchCode =
      mode === "hourly" ? data.hourly.weathercode_mch?.[absoluteHour] : undefined;
    const tMin = data.daily.temperature_2m_min[dayIdx] ?? NaN;
    const tMax = data.daily.temperature_2m_max[dayIdx] ?? NaN;
    const tNow = data.hourly.temperature_2m[absoluteHour] ?? tMax;
    const effectiveIsDay =
      mode === "daily" ? true : computeIsDayFromSun(absoluteHour, dayIdx, data.daily);
    const precip =
      mode === "daily"
        ? data.daily.precipitation_sum?.[dayIdx]
        : data.hourly.precipitation?.[absoluteHour];
    const precipProb =
      mode === "daily"
        ? data.daily.precipitation_probability_max?.[dayIdx]
        : data.hourly.precipitation_probability?.[absoluteHour];
    const precipHours =
      mode === "daily" ? data.daily.precipitation_hours?.[dayIdx] : undefined;
    const thunderHours =
      mode === "daily" ? data.daily.thunderstorm_hours?.[dayIdx] : undefined;
    const isSnow =
      mode === "daily"
        ? (data.daily.snowfall_sum?.[dayIdx] ?? 0) > 0.1
        : (data.hourly.snowfall?.[absoluteHour] ?? 0) > 0.05;
    const sunshineRatio =
      mode === "daily"
        ? (data.daily.sunshine_duration?.[dayIdx] ?? 0) / (15 * 3600)
        : (data.hourly.sunshine_duration?.[absoluteHour] ?? 0) / 3600;
    const cloudLow =
      mode === "daily"
        ? data.daily.cloud_cover_low_mean?.[dayIdx]
        : data.hourly.cloud_cover_low?.[absoluteHour];
    const cloudMid =
      mode === "daily"
        ? data.daily.cloud_cover_mid_mean?.[dayIdx]
        : data.hourly.cloud_cover_mid?.[absoluteHour];
    const cloudHigh =
      mode === "daily"
        ? data.daily.cloud_cover_high_mean?.[dayIdx]
        : data.hourly.cloud_cover_high?.[absoluteHour];
    const html = wrap(
      renderToStaticMarkup(
        <MarkerPill
          name={spot.name}
          mode={mode}
          tMin={tMin}
          tMax={tMax}
          tNow={tNow}
          code={code}
          mchCode={mchCode}
          isDay={effectiveIsDay}
          precip={precip}
          precipProb={precipProb}
          precipHours={precipHours}
          thunderHours={thunderHours}
          isSnow={isSnow}
          sunshineRatio={sunshineRatio}
          cloudLow={cloudLow}
          cloudMid={cloudMid}
          cloudHigh={cloudHigh}
          warnings={warnings}
          compact={compact}
        />,
      ),
    );


    return L.divIcon({
      html,
      className: "region-map-marker",
      iconSize: [ICON_W, ICON_H],
      iconAnchor: [ICON_W / 2, ICON_H / 2],
    });
  }, [data, mode, dayIdx, absoluteHour, spot, warnings, compact]);



  const hasWarning = !!warnings && warnings.length > 0;
  return (
    <Marker
      position={(() => {
        const mobileOffsets: Partial<Record<string, [number, number]>> = {
          muensterlingen: [0.004, -0.008],
          romanshorn: [0.004, 0.008],
          amriswil: [-0.005, 0],
          bischofszell: [-0.005, -0.01],
          horn: [-0.004, 0.01],
        };
        const mobile = compact ? mobileOffsets[spot.id] : undefined;
        return [
          spot.lat + (spot.markerLatOffset ?? 0) + (mobile?.[0] ?? 0),
          spot.lon + (spot.markerLonOffset ?? 0) + (mobile?.[1] ?? 0),
        ];
      })()}
      icon={icon}
      interactive={hasWarning}
      {...(hasWarning
        ? {
            eventHandlers: { click: () => openWarnPage() },
            keyboard: false,
            title: "Warnungen anzeigen",
          }
        : {})}
    />
  );
}


// (Bodensee-Label entfernt)

function currentBaseHour(): number {
  // aktuelle volle Stunde (zuletzt abgelaufene Stunde)
  return new Date().getHours();
}

const MAX_STEPS = 24; // 24 × 1-h-Schritte (rollierendes 24-h-Fenster)
const HOUR_TICKS = [0, 3, 6, 9, 12, 15, 18, 21, 24];

function longWeekday(d: Date): string {
  const wd = new Intl.DateTimeFormat("de-CH", { weekday: "long" }).format(d);
  return wd.charAt(0).toUpperCase() + wd.slice(1);
}

function DayTabs({
  days,
  viewMode,
  selectedDayIdx,
  onSelectHourly,
  onSelectDay,
}: {
  days: Date[];
  viewMode: "hourly" | "daily";
  selectedDayIdx: number;
  onSelectHourly: () => void;
  onSelectDay: (i: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [indicator, setIndicator] = useState<{ left: number; width: number } | null>(null);

  const activeIndex = viewMode === "hourly" ? 0 : selectedDayIdx + 1;

  useLayoutEffect(() => {
    const measure = () => {
      const btn = btnRefs.current[activeIndex];
      const container = containerRef.current;
      if (!btn || !container) return;
      setIndicator({ left: btn.offsetLeft, width: btn.offsetWidth });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [activeIndex, days.length]);

  return (
    <div data-weather-day-tabs className="relative w-full overflow-hidden rounded-full">
      <div
        ref={containerRef}
        className="no-scrollbar relative flex w-full gap-1 overflow-x-auto rounded-full bg-muted p-1"
      >
        {indicator && (
          <div
            aria-hidden
            className="pointer-events-none absolute top-1 bottom-1 rounded-full shadow"
            style={{
              left: indicator.left,
              width: indicator.width,
              background: BRAND,
              transition:
                "left 260ms cubic-bezier(0.22, 1, 0.36, 1), width 260ms cubic-bezier(0.22, 1, 0.36, 1)",
            }}
          />
        )}
        <button
        ref={(el) => {
          btnRefs.current[0] = el;
        }}
        type="button"
        onClick={onSelectHourly}
        className={cn(
          "relative z-10 flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold transition-colors duration-200 sm:px-4 sm:text-sm",
          viewMode === "hourly" ? "text-white" : "text-foreground hover:bg-foreground/5",
        )}
        aria-label="Stündliche Ansicht"
        title="Stündliche Ansicht"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9" />
          <polyline points="12 7 12 12 15 14" />
        </svg>
        <span className="hidden leading-tight sm:inline">Stündlich</span>
        </button>
        {days.map((d, i) => {
        const { top, sub } = formatDayLabel(d, i);
        const active = viewMode === "daily" && i === selectedDayIdx;
        return (
          <button
            key={i}
            ref={(el) => {
              btnRefs.current[i + 1] = el;
            }}
            type="button"
            onClick={() => onSelectDay(i)}
            className={cn(
              "relative z-10 flex shrink-0 flex-1 flex-col items-center justify-center rounded-full px-2 py-2 text-xs font-medium transition-colors duration-200 sm:px-3 sm:text-sm",
              active ? "text-white" : "text-foreground hover:bg-foreground/5",
            )}
          >
            <span className="font-semibold leading-tight">{top}</span>
            <span
              className={cn(
                "text-[10px] leading-tight transition-colors duration-200 sm:text-xs",
                active ? "text-white/80" : "text-muted-foreground",
              )}
            >
              {sub}
            </span>
          </button>
        );
        })}
      </div>
      <ScrollEdgeShadows scrollRef={containerRef} className="rounded-full" />
    </div>
  );
}

function RegionMapInner({
  bare = false,
  fill = false,
  onSelectSpot,
  search = false,
  filmstrip = false,
  showWarnBanner = true,
  tightTop = false,
  timeControls = true,
}: {
  /** Tageswahl und Zeitstreifen unter der Karte; aus = feste Tagesübersicht von heute (Post-Seite). */
  timeControls?: boolean;
  /** Ohne Warnung keinen leeren Streifen über der Karte reservieren (Post-Seite). */
  tightTop?: boolean;
  /** App-Seiten blenden den Balken aus: dort zeigt der Warnknopf in der Kopfzeile aktive Warnungen; Einbettungen behalten ihn. */
  showWarnBanner?: boolean;
  /** Zeitwahl als schmaler Filmstreifen wie beim Radar (App-Seiten); Embeds behalten den bisherigen Regler. */
  filmstrip?: boolean;
  bare?: boolean;
  fill?: boolean;
  /** Ortssuche (Ort oder PLZ) als Band oben in der Karte; öffnet die Lokalprognose. */
  search?: boolean;
  /** Embed-Modus: Ortsauswahl wird nach oben gemeldet statt navigiert. */
  onSelectSpot?: (spot: { name: string; lat: number; lon: number }) => void;
} = {}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  

  // baseHour = absolute Stunde "jetzt" (gerundet auf 3-h-Slot), gemessen ab heute 00:00.
  const [baseHour, setBaseHour] = useState(() => currentBaseHour());
  const [stepOffset, setStepOffset] = useState(0);
  // Vor jedem frühen return, damit die Hook-Reihenfolge stabil bleibt.
  const stripFrames = useMemo(() => {
    const start = new Date();
    start.setHours(baseHour, 0, 0, 0);
    return Array.from({ length: MAX_STEPS + 1 }, (_, i) => ({ ms: start.getTime() + i * 3600_000 }));
  }, [baseHour]);
  const [viewMode, setViewMode] = useState<"hourly" | "daily">("daily");
  const [selectedDayIdx, setSelectedDayIdx] = useState(0);
  const [zoom, setZoom] = useState(11);
  const mapFrameRef = useRef<HTMLDivElement>(null);
  const [compactMarkers, setCompactMarkers] = useState(false);

  useLayoutEffect(() => {
    const frame = mapFrameRef.current;
    if (!frame) return;
    const update = () => setCompactMarkers(frame.clientWidth < 480);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [mounted]);

  // Nachrücken: jede Minute prüfen, ob eine neue Stunde begonnen hat.
  useEffect(() => {
    const tick = () => {
      const next = currentBaseHour();
      if (next !== baseHour) {
        const absolute = baseHour + stepOffset;
        const newOffset = absolute - next;
        setBaseHour(next);
        setStepOffset(newOffset >= 0 && newOffset <= MAX_STEPS ? newOffset : 0);
      }
    };
    const id = window.setInterval(tick, 60_000);
    return () => window.clearInterval(id);
  }, [baseHour, stepOffset]);

  const absoluteHour = baseHour + stepOffset;
  const hourlyDayIndex = Math.floor(absoluteHour / 24);
  const dayIndex = viewMode === "daily" ? selectedDayIdx : hourlyDayIndex;


  // Eine einzige Server-Anfrage für alle Spots (Batch + Edge-Cache).
  // Query-Definition zentral, damit der Route-Loader denselben Eintrag füllt.
  const { data: forecasts, dataUpdatedAt } = useQuery(regionForecastQuery());

  // Aktive Warnungen je Spot (Gemeinde per Punkt-in-Polygon).
  const allWarnings = useActiveWarnings();

  // Minutentakt, damit ablaufende/beginnende Warnungen ohne Neuladen wechseln.
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  // Warnungen ab Ausgabe sichtbar (auch vor Gültigkeitsbeginn, in jedem
  // Zeitschritt davor); erst nach Ablauf für den betrachteten Zeitraum ausgeblendet.
  const activeWarnings = useMemo(() => {
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    const dayStart = midnight.getTime();

    let winStart: number;
    let winEnd: number;
    if (viewMode === "hourly") {
      winStart = dayStart + absoluteHour * 3600_000;
      winEnd = winStart + 3600_000;
    } else {
      winStart = dayStart + selectedDayIdx * 24 * 3600_000;
      winEnd = winStart + 24 * 3600_000;
    }
    // Vergangenes im aktuellen Fenster nicht mehr berücksichtigen.
    winStart = Math.max(winStart, nowMs);
    if (winEnd <= winStart) return [];

    return allWarnings.filter((w) => {
      const to = new Date(w.validTo).getTime();
      if (Number.isNaN(to)) return false;
      return to > winStart;
    });
  }, [allWarnings, nowMs, viewMode, absoluteHour, selectedDayIdx]);

  const spotWarnings = useMemo(() => {
    const out: Record<string, WarningDTO[]> = {};
    for (const s of SPOTS) {
      const list = warningsForRegion(activeWarnings, regionIdForPoint(s.lat, s.lon));
      // Pro Gefahr nur die höchste Stufe zeigen (keine Duplikat-Badges).
      const byHazard = new Map<string, WarningDTO>();
      for (const w of list) {
        const cur = byHazard.get(w.hazard);
        if (!cur || w.level > cur.level) byHazard.set(w.hazard, w);
      }
      out[s.id] = [...byHazard.values()].sort((a, b) => b.level - a.level);
    }
    return out;
  }, [activeWarnings]);

  // Höchste Stufe in der Region – getrennt für echte Warnungen und Vorinformationen.
  const { maxWarnLevel, maxAdvisoryLevel } = useMemo(() => {
    let warn = 0;
    let adv = 0;
    // Banner: ab Erstellung sichtbar (auch vor Gültigkeitsbeginn), bis Ablauf.
    const notExpired = allWarnings.filter((w) => {
      const to = new Date(w.validTo).getTime();
      return !Number.isNaN(to) && to > nowMs;
    });
    for (const id of new Set(SPOTS.map((s) => regionIdForPoint(s.lat, s.lon)))) {
      for (const w of warningsForRegion(notExpired, id)) {
        const lvl = Math.min(3, Math.max(1, w.level));
        if (w.advisory) adv = Math.max(adv, lvl);
        else warn = Math.max(warn, lvl);
      }
    }
    return {
      maxWarnLevel: warn as 0 | WarnLevel,
      maxAdvisoryLevel: adv as 0 | WarnLevel,
    };
  }, [allWarnings, nowMs]);





  const days = useMemo(() => {
    const base = new Date();
    base.setHours(0, 0, 0, 0);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(base);
      d.setDate(d.getDate() + i);
      return d;
    });
  }, []);

  const { center, maxBounds, regionBounds } = useMemo(() => {
    const layer = L.geoJSON(REGION);
    const b = layer.getBounds();
    const sw = b.getSouthWest();
    const ne = b.getNorthEast();
    const extended = L.latLngBounds(
      [sw.lat - 0.001, sw.lng - 0.001],
      [ne.lat + 0.001, ne.lng + 0.001],
    );
    const c = b.getCenter();
    // Etwas Puffer, damit Marker-Pills komplett ins Bild passen
    const fit = L.latLngBounds(
      [sw.lat - 0.002, sw.lng - 0.002],
      [ne.lat + 0.002, ne.lng + 0.002],
    );
    return {
      center: [c.lat, c.lng] as [number, number],
      maxBounds: extended.pad(0.3),
      regionBounds: fit,
    };
  }, []);


  if (!mounted) {
    return (
      <div className="flex h-[440px] w-full items-center justify-center rounded-2xl bg-muted/30 text-sm text-muted-foreground shadow-lg sm:h-[600px]">
        Karte wird geladen …
      </div>
    );
  }

  const hourLabel = `${String(absoluteHour % 24).padStart(2, "0")}:00`;
  const activeDayLabel = formatDayLabel(
    days[Math.min(dayIndex, days.length - 1)],
    dayIndex,
  );

  // Datum/Zeit am aktuellen Slider-Punkt
  const sliderDate = (() => {
    const d = new Date();
    d.setMinutes(0, 0, 0);
    d.setHours(baseHour + stepOffset);
    return d;
  })();
  const sliderWeekday = new Intl.DateTimeFormat("de-CH", { weekday: "long" }).format(sliderDate);
  const sliderWeekdayCap = sliderWeekday.charAt(0).toUpperCase() + sliderWeekday.slice(1);
  const sliderDateStr = new Intl.DateTimeFormat("de-CH", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(sliderDate);
  const sliderTimeStr = `${String(sliderDate.getHours()).padStart(2, "0")}:00`;
  const thumbPct = MAX_STEPS > 0 ? (stepOffset / MAX_STEPS) * 100 : 0;
  const HOUR_LABELS = Array.from({ length: 25 }, (_, i) => i);


  const warnBanner =
    showWarnBanner && (maxWarnLevel > 0 || maxAdvisoryLevel > 0)
      ? (() => {
          const isAdvisory = maxWarnLevel === 0;
          const def = LEVELS[isAdvisory ? maxAdvisoryLevel : maxWarnLevel];
          const rgba = (hex: string, a: number) => {
            const h = hex.replace("#", "");
            const f = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
            const n = parseInt(f, 16);
            return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
          };
          const inner = (
            <>
              <span
                className="grid h-4 w-4 shrink-0 place-items-center rounded-full text-[11px] font-black leading-none"
                style={
                  isAdvisory
                    ? { background: def.color, color: def.textOnColor }
                    : { background: def.textOnColor, color: def.color }
                }
                aria-hidden="true"
              >
                !
              </span>
              <span>{isAdvisory ? "Vorinformation" : "Warnungen aktiv"}</span>
            </>
          );
          const cls = cn(
            "flex h-full shrink-0 items-center gap-2 px-3 text-xs font-semibold tracking-wide sm:text-sm",
            fill ? "w-full" : "rounded-lg sm:rounded-xl",
          );
          const style = isAdvisory
            ? {
                // Dezente Schraffur nur als schmaler Streifen links, Text liegt auf ruhigem Grund.
                backgroundColor: rgba(def.color, 0.14),
                backgroundImage: `repeating-linear-gradient(45deg, ${rgba(def.color, 0.55)} 0 3px, transparent 3px 7px)`,
                backgroundRepeat: "no-repeat",
                backgroundSize: "34px 100%",
                backgroundPosition: "left center",
                color: "var(--foreground)",
                boxShadow: `inset 4px 0 0 ${def.color}`,
              }
            : { background: def.color, color: def.textOnColor };

          return (
            <a
              href={WP_WARN_URL}
              target={bare || fill ? "_top" : "_blank"}
              rel="noopener noreferrer"
              className={cls}
              style={style}
            >
              {inner}
            </a>
          );
        })()
      : null;


  return (
    <div className={cn("@container", fill ? "flex h-full w-full flex-col" : "space-y-4")}>
      {/* Fester Slot: verhindert Layout-Sprung beim Ein-/Ausblenden des Banners */}
      {/* Startseite (search): ohne Warnung kein leerer Streifen über der randlosen Karte. */}
      <div className={cn("h-7 shrink-0 sm:h-8", (search || tightTop || !showWarnBanner) && !warnBanner && "hidden")} aria-hidden={warnBanner ? undefined : true}>
        {warnBanner}
      </div>
      {/* Karte */}

      <div
        className={cn(
          "relative isolate overflow-hidden shadow-lg", // isolate: Suchfeld und Kartenebenen bleiben unter der fixierten Kopfzeile
          fill
            ? "h-full w-full min-h-0 flex-1"
            : bare
              ? "w-full rounded-lg @[420px]:rounded-xl @[640px]:rounded-2xl aspect-[5/4] @[420px]:aspect-[4/3] @[640px]:aspect-[16/10] @[820px]:aspect-[16/9] min-h-[180px] max-h-[420px]"
              : "-mx-3 h-[440px] w-auto sm:mx-0 sm:h-[600px] sm:w-full sm:rounded-2xl",
        )}
        ref={mapFrameRef}
      >
        {search && (
          <div className="absolute left-3 top-3 z-[900] w-[min(22rem,calc(100%-5rem))] rounded-lg">
            <LocationSearch variant="glass" placeholder="Ort oder PLZ suchen" />
          </div>
        )}
        <MapContainer
          center={center}
          zoom={11}
          zoomSnap={0.25}
          maxBounds={maxBounds}
          maxBoundsViscosity={1.0}
          minZoom={8}
          maxZoom={17}
          scrollWheelZoom
          zoomControl={false}
          attributionControl={false}
          style={{ height: "100%", width: "100%", background: "#ebefeb" }}
        >
          <BoundsFitter bounds={regionBounds} />
          <RadarPageGradient />
          <ForeignReliefLayers />
          {/* Swisstopo Relief-Basiskarte (nur Reliefschattierung, keine Labels/Strassen) */}
          <TileLayer
            url="https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.leichte-basiskarte_reliefschattierung/default/current/3857/{z}/{x}/{y}.png"
            maxZoom={18}
            opacity={0.55}
            attribution='Quelle: Oberthurgauer Wetter · © <a href="https://www.swisstopo.admin.ch/">swisstopo</a>'
          />
          {/* Aussen-CH-Maske: deutlich dunkler, gilt nur ausserhalb der Schweizer Landesgrenze */}
          <GeoJSON
            data={OUTSIDE_CH_MASK}
            style={() => ({
              className: "map-outside-ch",
              stroke: false,
              fillColor: "#3a4148",
              fillOpacity: 0.3,
            })}
            interactive={false}
          />
          {/* Feine weisse Linie an der CH-Landesgrenze */}
          <GeoJSON
            data={SWITZERLAND}
            style={() => ({
              className: "region-ch-outline",
              color: "#ffffff",
              weight: 1.2,
              opacity: 0.95,
              fill: false,
            })}
            interactive={false}
          />
          {/* Aussen-Maske: mittleres Grau (See + Region ausgestanzt) — wirkt innerhalb CH ausserhalb Oberthurgau */}
          <GeoJSON
            data={OUTSIDE_MASK}
            style={() => ({
              className: "map-outside-region",
              stroke: false,
              fillColor: "#5a6670",
              fillOpacity: 0.18,
            })}
            interactive={false}
          />
          {/* Kanton Thurgau: deutliche Outline ohne Füllung */}
          <GeoJSON
            data={THURGAU}
            style={() => ({
              color: "#1f4d80",
              weight: 2,
              opacity: 0.85,
              fill: false,
            })}
            interactive={false}
          />
          {/* See unter der Region zeichnen */}
          <GeoJSON
            data={LAKE}
            style={() => ({
              className: "map-lake",
              color: "#5ba8c8",
              weight: 1.2,
              fillColor: "#d7e9ee",
              fillOpacity: 1,
            })}
            interactive={false}
          />
          {/* Ganzer See als eine Fläche: nur in der App sichtbar (styles.css), in Einbettungen unsichtbar. */}
          <GeoJSON data={LAKE_FULL} style={() => ({ className: "map-lake-full", stroke: false, fillOpacity: 0, smoothFactor: 0 })} interactive={false} />
          {/* Region innen: rein visuell, kein Klick (Klick geschieht über Marker) */}
          <GeoJSON
            data={REGION}
            style={() => ({
              color: BRAND,
              weight: 2,
              opacity: 0.9,
              fillColor: "#c4cdd4",
              fillOpacity: 0.35,
            })}
            interactive={false}
          />
          <ZoomWatcher onZoom={setZoom} />
          {SPOTS.filter((s) => !s.minZoom || zoom >= s.minZoom).map((s) => (
            <SpotMarker
              key={s.id}
              spot={s}
              mode={viewMode}
              dayIdx={dayIndex}
              absoluteHour={absoluteHour}
              
              data={forecasts?.[s.id]}
              warnings={spotWarnings[s.id]}
              compact={compactMarkers}

            />
          ))}
          <DockZoomControl />
        </MapContainer>
      </div>

      {!bare && timeControls && (
        <>
          {/* Stündlich-Toggle + Wochentage */}
          <DayTabs
            days={days}
            viewMode={viewMode}
            selectedDayIdx={selectedDayIdx}
            onSelectHourly={() => {
              setStepOffset(0);
              setViewMode("hourly");
            }}
            onSelectDay={(i) => {
              setSelectedDayIdx(i);
              setViewMode("daily");
            }}
          />

          {filmstrip ? (
            <div
              data-weather-controls
              className="flex items-end gap-2 rounded-xl border border-neutral-200 bg-white px-2 pb-2 pt-1 shadow-md"
              onPointerDownCapture={() => { if (viewMode === "daily") setViewMode("hourly"); }}
            >
              <button
                type="button"
                onClick={() => { setViewMode("hourly"); setStepOffset(0); }}
                className="h-[42px] shrink-0 rounded-lg border border-neutral-200 bg-white px-3 text-xs font-semibold text-neutral-700 transition hover:bg-neutral-50"
              >
                Jetzt
              </button>
              <div className={cn("min-w-0 flex-1", viewMode === "daily" && "[&_[role=slider]]:opacity-50")}>
                <FilmstripTimeline
                  frames={stripFrames}
                  idx={stepOffset}
                  isMobile={compactMarkers}
                  color={BRAND}
                  bandMode="forecast-only"
                  ariaLabel="Prognosezeit"
                  compressAfterMs={stripFrames[0]?.ms ?? 0}
                  compressedPxPerHour={compactMarkers ? 40 : 52}
                  formatBubble={(d) => viewMode === "daily"
                    ? "Tagesübersicht"
                    : `${["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"][d.getDay()]}, ${String(d.getHours()).padStart(2, "0")}:00`}
                  onChange={(i: number) => { setViewMode("hourly"); setStepOffset(i); }}
                />
              </div>
            </div>
          ) : (
          <div className="rounded-xl border border-neutral-200 bg-white p-2 shadow-md sm:p-3">
            <div
              className={cn(
                "region-slider-slim relative select-none",
                viewMode === "daily" && "opacity-40",
              )}
            >
              {/* Stundenlabels (HH) über dem Track */}
              <div className="pointer-events-none relative mb-1 h-4">
                {HOUR_LABELS.map((h) => {
                  const realHour = (baseHour + h) % 24;
                  const showOnMobile = h % 3 === 0;
                  return (
                    <span
                      key={`hl-${h}`}
                      className={cn(
                        "absolute top-0 -translate-x-1/2 text-[9px] font-medium tabular-nums text-neutral-500",
                        !showOnMobile && "hidden sm:inline",
                      )}
                      style={{ left: `${(h / MAX_STEPS) * 100}%` }}
                    >
                      {String(realHour).padStart(2, "0")}
                    </span>
                  );
                })}
              </div>

              {/* Track + Time-Bubble */}
              <div className="relative px-1">
                {/* Time-Bubble über dem Thumb */}
                {viewMode === "hourly" && (
                  <div
                    className="pointer-events-none absolute -top-7 z-10 flex flex-col items-center"
                    style={{
                      left: `calc(${thumbPct}% + 4px)`,
                      transform: "translateX(-50%)",
                    }}
                  >
                    <span
                      className="whitespace-nowrap rounded px-2 py-0.5 text-[10px] font-semibold text-white shadow-sm"
                      style={{ background: BRAND }}
                    >
                      {sliderTimeStr}
                    </span>
                    <span
                      className="h-0 w-0"
                      style={{
                        borderLeft: "4px solid transparent",
                        borderRight: "4px solid transparent",
                        borderTop: `4px solid ${BRAND}`,
                      }}
                    />
                  </div>
                )}

                {/* Day-Break-Vertikallinien bei 00:00 */}
                {HOUR_LABELS.filter((h) => (baseHour + h) % 24 === 0).map((h) => (
                  <span
                    key={`db-${h}`}
                    className="pointer-events-none absolute -top-1 -bottom-1 w-px bg-neutral-300"
                    style={{ left: `calc(${(h / MAX_STEPS) * 100}% + 4px)` }}
                  />
                ))}

                {/* "Jetzt"-Marker bei step=0 */}
                <span
                  className="pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 h-2 w-2 rounded-full bg-neutral-900 ring-2 ring-white"
                  style={{ left: `calc(0% + 4px)` }}
                />

                <Slider
                  size="touch"
                  aria-label="Prognosezeit"
                  min={0}
                  max={MAX_STEPS}
                  step={1}
                  value={[stepOffset]}
                  onValueChange={(v) => {
                    if (viewMode === "daily") setViewMode("hourly");
                    setStepOffset(v[0] ?? 0);
                  }}
                />
              </div>

              {/* Tages-Label unter dem Track */}
              <div className="mt-1.5 text-[10px] font-medium text-neutral-600">
                {sliderWeekdayCap}, {sliderDateStr}
              </div>
            </div>

            {/* Sekundär-Toolbar */}
            <div className="mt-2 flex items-center gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  if (viewMode !== "hourly") setViewMode("hourly");
                  setStepOffset(0);
                }}
                className="rounded-full border border-neutral-200 bg-white px-2.5 py-1 font-semibold text-neutral-700 transition hover:border-neutral-300 hover:bg-neutral-50"
              >
                Jetzt
              </button>
              {viewMode === "daily" && (
                <span className="ml-auto rounded-full border border-neutral-200 bg-neutral-50 px-2.5 py-1 font-semibold text-neutral-500">
                  Tagesübersicht
                </span>
              )}
            </div>


          </div>
          )}
        </>
      )}
      <SourceFooter data="MeteoSchweiz, DWD, Open-Meteo" map updated={dataUpdatedAt > 0 ? new Intl.DateTimeFormat("de-CH", { timeZone: "Europe/Zurich", hour: "2-digit", minute: "2-digit" }).format(new Date(dataUpdatedAt)) : undefined} />
    </div>
  );
}


/** Öffentliche Variante mit Fehler-Auffangbereich (keine weisse Seite). */
export const RegionMap = withErrorBoundary(RegionMapInner, "Die Regionskarte", 480);
