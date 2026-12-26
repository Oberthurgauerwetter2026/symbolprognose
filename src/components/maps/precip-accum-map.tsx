import { withErrorBoundary } from "@/components/app-error-boundary";
import { SourceFooter } from "@/components/source-footer";
import { ForeignReliefLayers } from "./foreign-relief-layers";
import { RadarPageGradient } from "./radar-page-gradient";
import { DockZoomControl } from "./map-dock";
import { keyboardInput } from "@/lib/keyboard-nav";
import { useEffect, useMemo, useRef, useState } from "react";
import type { FeatureCollection } from "geojson";
import { MapContainer, TileLayer, GeoJSON, ImageOverlay, Marker, Tooltip, useMapEvents, useMap } from "react-leaflet";
import { SUMS_REGION_BOUNDS } from "./sums-framing";


import L from "leaflet";
import "leaflet/dist/leaflet.css";


import { LAKE, LAKE_FULL, SWITZERLAND, THURGAU, OUTSIDE_MASK, OUTSIDE_CH_MASK, REGION_OUTLINE } from "./radar-base-geo";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { History, ChartNoAxesCombined, MapPin, Snowflake, Droplets, Plus, Minus, Info } from "lucide-react";


// Gleiche Karte wie Radar, aber näher auf den Oberthurgau gezoomt.
const MAP_CENTER: [number, number] = [47.56, 9.32];
const MAP_ZOOM = 9;
const MAP_BOUNDS: [[number, number], [number, number]] = [
  [46.6, 7.4],
  [48.6, 11.6],
];

import { CityMarkers } from "./city-markers";

import { ACCUM_CLASSES, SNOW_CLASSES, classIndexForAccum } from "@/lib/accum-classes";
import { sampleAccumCell } from "./accum-sampling";

// ---------- Heatmap → DataURL (für Leaflet ImageOverlay) ----------
// Monotone Catmull-Rom-Interpolation des mm-Wertes pro Pixel, danach Klassenfarbe.
// → weiche, geschwungene Bandkonturen, aber harte Farbsprünge zwischen Klassen.
function renderHeatmapDataUrl(
  values: number[],
  gridLat: number[],
  gridLon: number[],
  classes: typeof ACCUM_CLASSES,
): { url: string; bounds: [[number, number], [number, number]] } | null {
  const nLat = gridLat.length;
  const nLon = gridLon.length;
  if (!nLat || !nLon || values.length !== nLat * nLon) return null;

  // Rund 2000 Bildpixel: auch beim lokalen Zoom fein aufgelöste Bandkonturen.
  // Mengenklassen und Deckkraft bleiben unverändert; keine Farbmischung.
  const UP = Math.max(1, Math.min(256, Math.round(2000 / Math.max(1, nLon - 1))));
  const w = (nLon - 1) * UP;
  const h = (nLat - 1) * UP;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const img = ctx.createImageData(w, h);
  const data = img.data;

  const latAsc = gridLat[nLat - 1] > gridLat[0];

  for (let py = 0; py < h; py++) {
    // py=0 → oberer Bildrand → größter lat
    const fyTop = py / UP;
    const fyGrid = latAsc ? nLat - 1 - fyTop : fyTop;
    const y0 = Math.max(0, Math.min(nLat - 2, Math.floor(fyGrid)));
    const ty = fyGrid - y0;
    for (let px = 0; px < w; px++) {
      const fx = px / UP;
      const x0 = Math.max(0, Math.min(nLon - 2, Math.floor(fx)));
      const tx = fx - x0;

      // Catmull-Rom (bikubisch) wie im Radar-Ingest: organische Bandkanten,
      // monoton an den Zell-Eckwerten begrenzt — sonst rechnet die
      // bikubische Seitenkeule ringförmige Löcher in flächige 0.3-mm-Gebiete.
      const v = sampleAccumCell(values, nLat, nLon, y0, x0, tx, ty);

      const ci = classIndexForAccum(v, classes);
      if (ci < 0) continue;
      const c = classes[ci];
      const idx = (py * w + px) * 4;
      data[idx] = c.rgb[0];
      data[idx + 1] = c.rgb[1];
      data[idx + 2] = c.rgb[2];
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);

  // Bounds: Gitterpunkt-zu-Gitterpunkt (Pixel liegen direkt auf Gitterpunkten).
  const minLat = Math.min(gridLat[0], gridLat[nLat - 1]);
  const maxLat = Math.max(gridLat[0], gridLat[nLat - 1]);
  const minLon = gridLon[0];
  const maxLon = gridLon[nLon - 1];

  return {
    url: canvas.toDataURL("image/png"),
    bounds: [[minLat, minLon], [maxLat, maxLon]],
  };
}

function valueAt(values: number[], gridLat: number[], gridLon: number[], lat: number, lon: number): number | null {
  const nLat = gridLat.length, nLon = gridLon.length;
  if (nLat < 2 || nLon < 2) return null;
  const fy = ((lat - gridLat[0]) / (gridLat[nLat - 1] - gridLat[0])) * (nLat - 1);
  const fx = ((lon - gridLon[0]) / (gridLon[nLon - 1] - gridLon[0])) * (nLon - 1);
  if (!(fy >= 0 && fy <= nLat - 1 && fx >= 0 && fx <= nLon - 1)) return null;
  const y0 = Math.min(nLat - 2, Math.floor(fy));
  const x0 = Math.min(nLon - 2, Math.floor(fx));
  return sampleAccumCell(values, nLat, nLon, y0, x0, fx - x0, fy - y0);
}

type Hover = { x: number; y: number; v: number } | null;

function RegionalPreviewFraming() {
  const map = useMap();
  useEffect(() => {
    const fit = () => {
      map.invalidateSize({ animate: false });
      map.fitBounds(SUMS_REGION_BOUNDS, { paddingTopLeft: [12, 12], paddingBottomRight: [12, 48], animate: false });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  return null;
}

/** Resizing the app frame must not reset the visitor's chosen map area. */
function AccumMapResize() {
  const map = useMap();
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize({ animate: false, pan: false }));
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  return null;
}

function AccumZoomControl() {
  const map = useMap();
  return <div data-map-controls className="sums-zoom-control" ref={(el) => {
    if (!el) return;
    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.disableScrollPropagation(el);
  }}>
    <Button variant="ghost" size="icon" aria-label="Hineinzoomen" title="Hineinzoomen" onClick={() => map.zoomIn()}><Plus /></Button>
    <Button variant="ghost" size="icon" aria-label="Herauszoomen" title="Herauszoomen" onClick={() => map.zoomOut()}><Minus /></Button>
  </div>;
}

function HoverProbe({ values, gridLat, gridLon, onHover }: { values: number[]; gridLat: number[]; gridLon: number[]; onHover: (h: Hover) => void }) {
  const update = (e: L.LeafletMouseEvent) => {
    const v = valueAt(values, gridLat, gridLon, e.latlng.lat, e.latlng.lng);
    if (v == null || !Number.isFinite(v)) return onHover(null);
    onHover({ x: e.containerPoint.x, y: e.containerPoint.y, v });
  };
  const map = useMapEvents({ mousemove: update, click: update, mouseout: () => onHover(null), dragstart: () => onHover(null) });
  // Tastatur: ist die Karte per Tab fokussiert, zeigt die Anzeige den Wert in der Kartenmitte und folgt den Pfeiltasten.
  useEffect(() => {
    const el = map.getContainer();
    const probe = () => {
      if (document.activeElement !== el || !keyboardInput()) return;
      const c = map.getCenter(), size = map.getSize(), v = valueAt(values, gridLat, gridLon, c.lat, c.lng);
      onHover(v == null || !Number.isFinite(v) ? null : { x: size.x / 2, y: size.y / 2, v });
    };
    const off = () => onHover(null);
    el.addEventListener("focus", probe);
    el.addEventListener("blur", off);
    map.on("move", probe);
    return () => { el.removeEventListener("focus", probe); el.removeEventListener("blur", off); map.off("move", probe); };
  }, [map, values, gridLat, gridLon, onHover]);
  return null;
}

interface Props {
  values: number[];
  gridLat: number[];
  gridLon: number[];
  mode: "rain" | "snow";
  hours: number;
  sourceLabel: string;
  dataLabel?: string;
  forecast?: boolean;
  clean?: boolean;
  compactInfo?: boolean;
  updatedLabel?: string;
  endLabel?: string;
  stations?: AccumStation[];
}

type AccumStation = {
  id: string;
  name: string;
  lat: number;
  lon: number;
  value: number | null;
  own?: boolean;
  currentSnowDepth?: number | null;
  currentSnowDepthAt?: string | null;
};

function formatPeriodValue(value: number | null, unit: string) {
  if (value === null) return "keine Daten";
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${unit}`;
}

function snowDepthTime(value?: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return "";
  const time = new Date(value).toLocaleTimeString("de-CH", { timeZone: "Europe/Zurich", hour: "2-digit", minute: "2-digit" });
  return ` · Stand ${time}`;
}

function stationIcon(station: AccumStation, unit: string) {
  const bg = "#0f172a";
  const v = station.value === null ? "–" : station.value >= 10 ? station.value.toFixed(0) : station.value.toFixed(1);
  const depth = unit === "cm" ? station.currentSnowDepth : null;
  const snow = depth === null || depth === undefined ? "" : `<div data-testid="station-current-snow-${station.id}" style="margin-top:2px;padding-top:2px;border-top:1px solid rgba(15,23,42,.14);color:#2561a1">Schnee ${Math.round(depth)} cm</div>`;
  return L.divIcon({
    className: "",
    iconSize: [0, 0],
    html: `<div style="transform:translate(-50%,-100%);display:flex;flex-direction:column;align-items:center;pointer-events:auto">
      <div title="${station.name}" style="background:#fff;color:${bg};font:600 11px/1.2 system-ui,sans-serif;padding:2px 6px;border-radius:6px;white-space:nowrap;border:1px solid rgba(15,23,42,.15);box-shadow:0 1px 3px rgba(0,0,0,.25);text-align:center"><div>${v}&nbsp;${unit}</div>${snow}</div>
      <div style="width:6px;height:6px;border-radius:50%;background:${bg};border:1.5px solid #fff;margin-top:2px"></div>
    </div>`,
  });
}

function PrecipAccumMapInner({ values, gridLat, gridLon, mode, hours, sourceLabel, updatedLabel, endLabel, dataLabel = "eigene Stationen, MeteoSchweiz", forecast = false, clean = false, compactInfo = false, stations = [] }: Props) {
  const classes = mode === "snow" ? SNOW_CLASSES : ACCUM_CLASSES;
  const unit = mode === "snow" ? "cm" : "mm";
  const accum = useMemo(() => {
    let maxMm = 0;
    for (const v of values) if (v > maxMm) maxMm = v;
    return { values, maxMm, hasData: values.some(v => Number.isFinite(v) && v >= 0), incomplete: values.some(v => !Number.isFinite(v) || v < 0) };
  }, [values]);

  const [showStations, setShowStations] = useState(false);
  const [hover, setHover] = useState<Hover>(null);
  const [overlay, setOverlay] = useState<{
    url: string;
    bounds: [[number, number], [number, number]];
  } | null>(null);

  useEffect(() => {
    setHover(null);
    setOverlay(renderHeatmapDataUrl(accum.values, gridLat, gridLon, classes));
  }, [accum, gridLat, gridLon, classes]);

  let pxOver1 = 0;
  for (let i = 0; i < accum.values.length; i++) if (accum.values[i] >= (mode === "snow" ? 0.5 : 1)) pxOver1++;
  const pctWet = ((pxOver1 / accum.values.length) * 100).toFixed(0);
  const hasCurrentSnow = mode === "snow" && stations.some((s) => s.currentSnowDepth !== null && s.currentSnowDepth !== undefined);
  const footerNote = [
    !clean && !compactInfo && sourceLabel ? sourceLabel : "",
    !clean && !compactInfo && hasCurrentSnow ? "Stationen: aktuelle Schneehöhe (cm)" : "",
  ].filter(Boolean).join(" · ");

  const mapKeyRef = useRef(`map-${Math.random()}`);
  const cardRef = useRef<HTMLDivElement>(null);

  return (
    <Card ref={cardRef} data-sums-map className="overflow-hidden border-border shadow-sm bg-card">
      {!clean && !compactInfo && <div data-sums-summary className={`flex items-center justify-between gap-3 flex-wrap px-4 py-3 border-b border-border/60 ${forecast ? "sums-model-header" : "bg-card"}`}>
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-accent px-2.5 py-1 text-xs font-semibold text-accent-foreground tabular-nums shadow-sm">
            {forecast ? <ChartNoAxesCombined className="size-3.5" /> : <History className="size-3.5" />}
            {forecast ? `+${hours} h Modell` : `${hours} h Rückblick`}
          </span>
          <h2 className="text-base font-semibold tracking-tight text-card-foreground">
            {forecast ? (mode === "snow" ? "Erwarteter Neuschnee" : "Erwarteter Niederschlag") : mode === "snow" ? "Gefallener Neuschnee" : "Gefallener Niederschlag"}
          </h2>
          {forecast && endLabel && <span className="text-xs font-medium text-muted-foreground">{endLabel}</span>}
        </div>
        <p className="text-xs text-muted-foreground tabular-nums">
          {accum.hasData ? <>Max <span className="font-semibold text-card-foreground/90">{accum.maxMm.toFixed(1)} {unit}</span> · {pctWet}% der Fläche ≥ {mode === "snow" ? "0.5 cm" : "1 mm"}</> : "Mengen derzeit nicht verfügbar"}
        </p>
      </div>}
      {!clean && !compactInfo && mode === "snow" && (
        <div data-sums-note className="flex items-center gap-2 px-4 py-2 text-xs text-muted-foreground border-b border-border/60">
          <Snowflake className="size-3.5 shrink-0 text-accent" />
          {!accum.hasData ? "Neuschneedaten derzeit nicht verfügbar" : accum.incomplete ? "Modellierter Neuschnee · Daten teilweise unvollständig" : accum.maxMm === 0 ? "Kein modellierter Neuschnee im dargestellten Gebiet" : forecast ? "Neuschnee aus Modellberechnung · schneefreie Orte: 0.0 cm" : "Fläche: Modellberechnung ICON-CH1/CH2 · Stationen: gemessene Schneehöhen-Zunahme (MeteoSchweiz)"}
        </div>
      )}
      {!clean && compactInfo && (!accum.hasData || accum.incomplete) && <p className="mb-1 text-xs text-muted-foreground" role="status">
        {accum.hasData ? "Daten teilweise unvollständig" : "Mengen derzeit nicht verfügbar"}
      </p>}
      <CardContent className="p-0">
        <div data-sums-map-frame className="map-attrib-compact relative h-[clamp(380px,60vh,620px)] w-full">
          <style>{`
            .leaflet-tooltip.city-label {
              background: rgba(255,255,255,0.85);
              border: none;
              box-shadow: 0 1px 2px rgba(0,0,0,0.15);
              color: #0f172a;
              font-size: 11px;
              font-weight: 600;
              padding: 1px 5px;
              border-radius: 4px;
              white-space: nowrap;
            }
            .leaflet-tooltip.city-label::before { display: none; }
          `}</style>


          <MapContainer
            key={mapKeyRef.current}
            center={MAP_CENTER}
            zoom={MAP_ZOOM}
            zoomSnap={0.5}
            zoomDelta={0.5}
            minZoom={clean ? 6 : 9}
            maxZoom={15}
            maxBounds={MAP_BOUNDS}
            maxBoundsViscosity={1.0}
            scrollWheelZoom
            zoomControl={false}
            attributionControl={false}
            style={{ height: "100%", width: "100%", background: "#ebefeb" }}
            className="mch-precip-sums"
          >
            <RadarPageGradient />
            <ForeignReliefLayers />
            {!clean && <AccumMapResize />}
            {clean && <RegionalPreviewFraming />}
            <TileLayer
              url="https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.leichte-basiskarte_reliefschattierung/default/current/3857/{z}/{x}/{y}.png"
              maxZoom={18}
              opacity={0.9}
              crossOrigin="anonymous"
              attribution='Quelle: Oberthurgauer Wetter · © <a href="https://www.swisstopo.admin.ch/">swisstopo</a> · MeteoSchweiz'
            />
            <GeoJSON
              data={OUTSIDE_CH_MASK}
              style={() => ({ className: "map-outside-ch", stroke: false, fillColor: "#3a4148", fillOpacity: 0.3 })}
              interactive={false}
            />
            <GeoJSON
              data={OUTSIDE_MASK}
              style={() => ({ className: "map-outside-region", stroke: false, fillColor: "#5a6670", fillOpacity: 0.18 })}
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
            {overlay && (
              <ImageOverlay
                key={`accum-${mode}-${hours}-${overlay.url.length}`}
                url={overlay.url}
                bounds={overlay.bounds}
                opacity={0.8}
                zIndex={460}
                className="precip-accum-overlay"
              />
            )}
            <CityMarkers />
            {showStations && stations.map((s) => (
              <Marker key={`${s.id}-${mode}-${hours}`} position={[s.lat, s.lon]} icon={stationIcon(s, unit)} zIndexOffset={1000}>
                <Tooltip direction="top" offset={[0, -24]}>
                  <div>
                    <div>{`${s.name} (${s.own ? "eigene Station" : "Station MeteoSchweiz"})`}</div>
                    <div>{`${mode === "snow" ? "Neuschnee" : "Regen"} · ${hours} h: ${formatPeriodValue(s.value, unit)}`}</div>
                    {mode === "snow" && s.currentSnowDepth !== null && s.currentSnowDepth !== undefined && (
                      <div>{`Aktuelle Schneehöhe: ${Math.round(s.currentSnowDepth)} cm${snowDepthTime(s.currentSnowDepthAt)}`}</div>
                    )}
                  </div>
                </Tooltip>
              </Marker>
            ))}
            {!clean && <HoverProbe values={accum.values} gridLat={gridLat} gridLon={gridLon} onHover={setHover} />}
            {!clean && <><div className="sums-default-zoom"><DockZoomControl /></div><AccumZoomControl /></>}
          </MapContainer>

          {hover && (() => {
            const c = classes[classIndexForAccum(hover.v, classes)];
            const txt = hover.v >= 10 ? hover.v.toFixed(0) : hover.v.toFixed(1);
            return (
              <div
                role="status"
                className="pointer-events-none absolute z-[600] flex items-center gap-1.5 whitespace-nowrap rounded-md bg-card/95 px-2.5 py-1 text-xs font-semibold tabular-nums text-card-foreground shadow-md ring-1 ring-border backdrop-blur-md"
                style={{ left: Math.max(48, Math.min((cardRef.current?.clientWidth ?? 320) - 48, hover.x)), top: Math.max(40, hover.y), transform: "translate(-50%, calc(-100% - 12px))" }}
              >
                <span className="h-2.5 w-2.5 rounded-full bg-muted" style={c ? { background: `rgb(${c.rgb.join(",")})` } : undefined} />
                {txt} {unit}
              </div>
            );
          })()}

          {!clean && stations.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowStations((v) => !v)}
              aria-pressed={showStations}
              data-sums-stations
              className={`absolute left-3 top-3 z-[500] rounded-md px-3 text-xs font-semibold shadow-sm ring-1 ring-border backdrop-blur-md transition-colors ${
                showStations ? "bg-accent text-accent-foreground hover:bg-accent/90" : "bg-card/90 text-foreground hover:bg-card"
              }`}
            >
              <MapPin />Stationen
            </Button>
          )}

          {!clean && compactInfo && <Popover>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="icon" className="sums-info-control" data-stations={stations.length > 0} aria-label="Karteninformationen" title="Karteninformationen"><Info className="size-5" /></Button>
            </PopoverTrigger>
            <PopoverContent side="right" align="start" className="sums-info-popover space-y-2 text-xs" aria-label="Karteninformationen">
              <p className="font-semibold">{forecast ? "Prognose" : "Rückblick"} · {hours} h · {mode === "snow" ? "Neuschnee" : "Regen"}</p>
              {forecast && endLabel && <p>{endLabel}</p>}
              {accum.hasData && <p>Max {accum.maxMm.toFixed(1)} {unit} · {pctWet}% der Fläche ≥ {mode === "snow" ? "0.5 cm" : "1 mm"}</p>}
              {updatedLabel && <p>Aktualisiert {updatedLabel}</p>}
              <p>Daten: {dataLabel}</p>
              {sourceLabel && <p>{sourceLabel}</p>}
              {hasCurrentSnow && <p>Schnee am Ort: aktuelle Gesamthöhe in cm, zusätzlich zum {hours}-h-Wert.</p>}
            </PopoverContent>
          </Popover>}

          {/* Schlanker Legenden-Streifen (Radar-Stil) */}
          <div data-map-legend aria-label={mode === "snow" ? "Neuschneelegende" : "Regensummenlegende"} className="sums-legend map-legend-glass pointer-events-none absolute bottom-3 left-1/2 z-[500] -translate-x-1/2">
            <span className="sums-legend-title">
              {mode === "snow" ? <Snowflake aria-hidden="true" /> : <Droplets aria-hidden="true" />}
              <span>{mode === "snow" ? "Neuschnee" : "Regen"} ({unit})</span>
            </span>
            <div className="sums-legend-scale">
              <div
                className="map-legend-colour-bar"
                style={{ backgroundImage: `linear-gradient(to right, ${classes.map((c, i) => `rgb(${c.rgb.join(",")}) ${(i * 100) / (classes.length - 1)}%`).join(", ")})` }}
              />
              <div className="sums-legend-labels">
                {classes.map((c) => (
                  <span
                    key={c.min}
                    className="tabular-nums"
                  >
                    {c.label}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
        <SourceFooter {...(!compactInfo && updatedLabel ? { updated: updatedLabel } : {})} map data={compactInfo ? (dataLabel.includes("eigene") ? "eigene Stationen, MeteoSchweiz" : "MeteoSchweiz") : dataLabel}>
          {footerNote ? ` · ${footerNote}` : null}
        </SourceFooter>
      </CardContent>
    </Card>
  );
}


/** Öffentliche Variante mit Fehler-Auffangbereich (keine weisse Seite). */
export const PrecipAccumMap = withErrorBoundary(PrecipAccumMapInner, "Die Niederschlagssumme", 360);
