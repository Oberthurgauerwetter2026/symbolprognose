import { withErrorBoundary } from "@/components/app-error-boundary";
import { SourceFooter } from "@/components/source-footer";
import { ForeignReliefLayers } from "./foreign-relief-layers";
import { RadarPageGradient } from "./radar-page-gradient";
import { LAKE_FULL, REGION_HOLES } from "./radar-base-geo";
import { DockZoomControl } from "./map-dock";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { MapContainer, GeoJSON, TileLayer, Marker, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Feature, FeatureCollection, Polygon } from "geojson";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, BellRing, Loader2, Info, Share2, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import regionData from "@/data/region.json";
import lakeData from "@/data/lake.json";
import switzerlandData from "@/data/switzerland.json";
import thurgauData from "@/data/thurgau.json";
import {
  HAZARDS,
  LEVELS,
  getHazard,
  regionName,
  slugifyRegion,
  formatRange,
  WP_WARN_URL,
  type HazardId,
} from "@/lib/warnings-config";
import { type WarningDTO } from "@/lib/warnings.functions";
import { warningsQuery } from "@/lib/map-queries";
import { chronologicalWarnings } from "./warning-order";
import { WarningSubscriptionPanel } from "@/components/warnings/warning-subscription-panel";
import { Button } from "@/components/ui/button";
import { PushOptIn } from "@/components/warnings/push-opt-in";
import { useShowTestWarnings, useWarningsRealtime } from "@/hooks/use-warnings";

const REGION_FC = regionData as unknown as FeatureCollection;
const LAKE = lakeData as unknown as FeatureCollection;
const THURGAU = thurgauData as unknown as FeatureCollection;
const SWITZERLAND = switzerlandData as unknown as FeatureCollection;

/** Only separates existing quantity text; never adds a value or changes stored wording. */
function WarningDescription({ warning, compact = false }: { warning: WarningDTO; compact?: boolean }) {
  const text = warning.advisory
    ? (warning.description ?? "").replace(/^Vorinformation\s*[:–-]?\s*/i, "").trim()
    : (warning.description ?? "").trim();
  if (!text) return null;
  const parts = ["wind", "regen", "schnee", "frost"].includes(warning.hazard)
    ? text.split(/\s*(?=Erwartete (?:Böenspitzen|Mengen|Tiefstwerte)\b|Erwarteter Neuschnee\b)/).filter(Boolean)
    : [text];
  return (
    <div className={compact ? "space-y-2" : "space-y-3"}>
      {parts.map((part, index) => (
        <p key={index} className={compact ? "text-[13px] leading-snug text-foreground" : "text-base leading-relaxed text-foreground"}>
          {part}
        </p>
      ))}
    </div>
  );
}

/* --------------------------- Geometrie-Hilfen -------------------------- */

function ringsOf(f: Feature): number[][][] {
  const g = f.geometry;
  if (!g) return [];
  if (g.type === "Polygon") return [g.coordinates[0]];
  if (g.type === "MultiPolygon") return g.coordinates.map((p) => p[0]);
  return [];
}

function pointInRing(x: number, y: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Kürzeste Distanz eines Punktes zum Polygonrand. */
function distToRing(x: number, y: number, ring: number[][]): number {
  let min = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const ax = ring[j][0];
    const ay = ring[j][1];
    const bx = ring[i][0];
    const by = ring[i][1];
    const dx = bx - ax;
    const dy = by - ay;
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
    const px = ax + t * dx;
    const py = ay + t * dy;
    min = Math.min(min, Math.hypot(x - px, y - py));
  }
  return min;
}

/**
 * Punkt maximaler Randdistanz („Pole of Inaccessibility“) im grössten Ring –
 * liegt im Gegensatz zum Schwerpunkt immer sichtbar innerhalb der Fläche.
 */
function labelPoint(f: Feature): [number, number] {
  const rings = ringsOf(f);
  let best: number[][] = [];
  let bestArea = -1;
  for (const r of rings) {
    let a = 0;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      a += r[j][0] * r[i][1] - r[i][0] * r[j][1];
    }
    a = Math.abs(a / 2);
    if (a > bestArea) {
      bestArea = a;
      best = r;
    }
  }
  if (!best.length) return [47.55, 9.3];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of best) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  let bx = (minX + maxX) / 2;
  let by = (minY + maxY) / 2;
  let bestScore = -Infinity;
  let stepX = (maxX - minX) / 24;
  let stepY = (maxY - minY) / 24;
  let x0 = minX;
  let y0 = minY;
  let x1 = maxX;
  let y1 = maxY;

  for (let pass = 0; pass < 3; pass++) {
    for (let x = x0; x <= x1; x += stepX) {
      for (let y = y0; y <= y1; y += stepY) {
        if (!pointInRing(x, y, best)) continue;
        const d = distToRing(x, y, best);
        if (d > bestScore) {
          bestScore = d;
          bx = x;
          by = y;
        }
      }
    }
    x0 = bx - stepX;
    x1 = bx + stepX;
    y0 = by - stepY;
    y1 = by + stepY;
    stepX /= 8;
    stepY /= 8;
  }
  return [by, bx];
}


const REGION_META = REGION_FC.features.map((f) => {
  const name = String((f.properties as { name?: string } | null)?.name ?? "");
  return { id: slugifyRegion(name), name, feature: f, center: labelPoint(f) };
});

function maskOf(sources: FeatureCollection[], extraHoles: number[][][] = []): FeatureCollection {
  const holes: number[][][] = [...extraHoles];
  for (const fc of sources) {
    for (const f of fc.features) {
      const g = f.geometry;
      if (!g) continue;
      if (g.type === "Polygon" && g.coordinates[0]) holes.push(g.coordinates[0]);
      else if (g.type === "MultiPolygon")
        for (const p of g.coordinates) if (p[0]) holes.push(p[0]);
    }
  }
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
}

const OUTSIDE_MASK: FeatureCollection = maskOf([LAKE], REGION_HOLES);
const OUTSIDE_CH_MASK: FeatureCollection = maskOf([SWITZERLAND, LAKE]);

const REGION_OUTLINE: FeatureCollection = {
  type: "FeatureCollection",
  features: REGION_FC.features.map((f) => ({
    type: "Feature" as const,
    properties: {},
    geometry: f.geometry,
  })),
};


const REGION_BOUNDS: L.LatLngBoundsExpression = (() => {
  const b = L.geoJSON(REGION_FC).getBounds();
  return [
    [b.getSouth(), b.getWest()],
    [b.getNorth(), b.getEast()],
  ];
})();

/* ------------------------------ Karte ---------------------------------- */

function FitRegion() {
  const map = useMap();
  useEffect(() => {
    const fit = () => {
      map.invalidateSize();
      map.fitBounds(REGION_BOUNDS, { padding: [16, 16], animate: false });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(map.getContainer());
    window.addEventListener("resize", fit);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [map]);
  return null;
}

function labelIcon(name: string, level: number): L.DivIcon {
  const color = level > 0 ? "#14181f" : "#2a3540";
  const weight = level > 0 ? 800 : 600;
  const size = level > 0 ? 10 : 9;
  return L.divIcon({
    className: "warn-label",
    html: `<div style="pointer-events:none;position:absolute;left:0;top:0;transform:translate(-50%,-50%);width:max-content;font:${weight} ${size}px/1.1 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:${color};text-shadow:0 0 1px #fff,0 0 2px #fff,0 0 3px #fff,0 1px 1px #fff;white-space:nowrap;text-align:center;letter-spacing:0.01em">${name}</div>`,

    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}


/**
 * Handy-Pop-Fenster: gewählte Gemeinde in den frei bleibenden Kartenteil schieben
 * und beim Schliessen den vorherigen Ausschnitt wiederherstellen.
 */
function SheetFocus({ center, sheetRef }: { center: [number, number] | null; sheetRef: React.RefObject<HTMLDivElement | null> }) {
  const map = useMap();
  const home = useRef<L.LatLng | null>(null);
  const lat = center?.[0] ?? null;
  const lng = center?.[1] ?? null;
  useEffect(() => {
    if (lat === null || lng === null) {
      if (home.current) map.panTo(home.current, { animate: true });
      home.current = null;
      return;
    }
    if (!home.current) home.current = map.getCenter();
    const rect = map.getContainer().getBoundingClientRect();
    const sheetTop = sheetRef.current ? window.innerHeight - sheetRef.current.offsetHeight : rect.bottom;
    const visible = Math.min(rect.bottom, sheetTop) - rect.top;
    if (visible < 60) return;
    const pt = map.latLngToContainerPoint([lat, lng]);
    map.panBy([pt.x - rect.width / 2, pt.y - visible / 2], { animate: true });
  }, [map, lat, lng, sheetRef]);
  return null;
}

/** Handy-Pop-Fenster: Tippen auf freie Kartenfläche schliesst es (Gemeinden stoppen den Klick selbst). */
function MapTapClose({ enabled, onClose }: { enabled: boolean; onClose: () => void }) {
  useMapEvents({
    click: () => {
      if (enabled) onClose();
    },
  });
  return null;
}

export interface WarnMapProps {
  /** Kompakter Modus für Embeds (kein Push-Bereich, schmalere Paddings). */
  bare?: boolean;
  /** Widget-Modus: nur Karte und aktive Warnungen, ohne Filter und Push. */
  snapshot?: boolean;
  /** Warnseite der App auf dem Desktop: Karte nutzt die Bildschirmhöhe, der Warntext wächst mit statt innen zu scrollen. */
  tall?: boolean;
  /** App-Warnseite auf dem Handy: Details als Pop-Fenster über der Karte statt als Liste darunter. */
  mobileSheet?: boolean;
  /** Direktlink aus einer Warn-Push-Meldung. */
  initialRegionId?: string | null;
  focusWarningId?: string | null;
  className?: string;
}

const PHONE_QUERY = "(max-width: 639px)";
function subscribePhone(onChange: () => void) {
  const media = window.matchMedia(PHONE_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}
function usePhone(): boolean {
  return useSyncExternalStore(subscribePhone, () => window.matchMedia(PHONE_QUERY).matches, () => false);
}

const TALL_MAP = "@lg:h-[clamp(600px,calc(100svh_-_250px),880px)]";
const TALL_PANEL = "@lg:min-h-[clamp(600px,calc(100svh_-_250px),880px)]";

function WarnMapInner({ bare = false, snapshot = false, tall = false, mobileSheet = false, initialRegionId = null, focusWarningId = null, className }: WarnMapProps) {
  /** Widget-Modus: nur Karte, jeder Klick führt auf die App-Warnkarte. */
  const widgetMode = snapshot;
  /** Kompaktes Embed-Layout ohne Banner/Push, aber mit Region-Klick und Panel. */
  const embedMode = bare || snapshot;
  /** Only the preview widget links out; the warning map itself never links to itself. */
  const wpLinkProps = widgetMode
    ? { href: WP_WARN_URL, target: "_top" as const, rel: "noopener" }
    : undefined;

  const [hazard, setHazard] = useState<HazardId | "alle">("alle");
  const [selected, setSelected] = useState<string | null>(null);
  const handledDeepLink = useRef<string | null>(null);
  const deepLinkRegion = initialRegionId && REGION_META.some((region) => region.id === initialRegionId)
    ? initialRegionId
    : null;
  const deepLinkKey = initialRegionId || focusWarningId ? `${initialRegionId ?? ""}|${focusWarningId ?? ""}` : null;
  const [legendOpen, setLegendOpen] = useState(false);
  const [subscribeOpen, setSubscribeOpen] = useState(false);
  const [subscriptionRevision, setSubscriptionRevision] = useState(0);
  const refreshSubscription = () => setSubscriptionRevision(revision => revision + 1);
  /** Seitenpanel: Gemeinde, die über «Warnungen für … abonnieren» vorgewählt wurde. */
  const [subscribeTarget, setSubscribeTarget] = useState<string | null>(null);
  const subscribeBoxRef = useRef<HTMLDivElement | null>(null);
  /** Abonnieren-Knöpfe nur auf den eigenen Seiten, nie in Einbettung, Widget oder Redaktion. */
  const subscribeCta = !bare && !snapshot;
  const showSubscribeBox = (regionId: string | null) => {
    setSubscribeTarget(regionId);
    setSubscribeOpen(true);
    requestAnimationFrame(() => subscribeBoxRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  };
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const phone = usePhone();
  /** Handy-App: Karte füllt den Bildschirm, Details erscheinen im Pop-Fenster. */
  const sheetMode = mobileSheet && phone && !bare && !snapshot;
  const sheetOpen = sheetMode && (selected !== null || subscribeOpen);
  /**
   * Handy-App: die Karte rückt beim Öffnen des Pop-Fensters. Der Standard-Zeichenrand (10 %) liess dabei
   * am Rand kurz die ungetönte helle Karte aufblitzen – darum ein Zeichenrand von einer ganzen Kartengrösse.
   */
  const wideRenderer = useMemo(
    () => (mobileSheet && !bare && !snapshot && window.matchMedia(PHONE_QUERY).matches ? L.svg({ padding: 1 }) : null),
    [mobileSheet, bare, snapshot],
  );
  const closeSheet = () => {
    setSelected(null);
    setSubscribeOpen(false);
  };
  useEffect(() => {
    if (!sheetOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeSheet();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sheetOpen]);
  const geoRef = useRef<L.GeoJSON | null>(null);
  /** Immer aktuelle Stilfunktion für die Leaflet-Handler (sonst veralteter Closure-Stand). */
  const styleRef = useRef<(f: Feature) => L.PathOptions>(() => ({}));
  const hoverRef = useRef<(f: Feature) => L.PathOptions>(() => ({}));


  const includeTest = useShowTestWarnings();
  const query = useQuery({
    ...warningsQuery(includeTest),
    refetchInterval: 60 * 1000,
    refetchOnWindowFocus: true,
  });

  /** Live-Aktualisierung: Änderungen an Warnungen sofort übernehmen. */
  useWarningsRealtime();


  const warnings = useMemo(() => chronologicalWarnings(query.data?.warnings ?? []), [query.data?.warnings]);

  /** Zeitpunkt des letzten erfolgreichen Datenabrufs (Europe/Zurich). */
  const updatedLabel = useMemo(() => {
    const iso = query.data?.updatedAt;
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    return new Intl.DateTimeFormat("de-CH", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: "Europe/Zurich",
    }).format(d);
  }, [query.data?.updatedAt]);


  /** Höchste Stufe je Gemeinde für die aktuelle Auswahl (echte Warnungen). */
  const levelByRegion = useMemo(() => {
    const map = new Map<string, number>();
    for (const w of warnings) {
      if (hazard !== "alle" && w.hazard !== hazard) continue;
      if (w.advisory) continue;
      for (const r of w.regionIds) map.set(r, Math.max(map.get(r) ?? 0, w.level));
    }
    return map;
  }, [warnings, hazard]);

  /** Höchste Stufe je Gemeinde aus Vorinformationen (schraffiert). */
  const advisoryByRegion = useMemo(() => {
    const map = new Map<string, number>();
    for (const w of warnings) {
      if (hazard !== "alle" && w.hazard !== hazard) continue;
      if (!w.advisory) continue;
      for (const r of w.regionIds) map.set(r, Math.max(map.get(r) ?? 0, w.level));
    }
    return map;
  }, [warnings, hazard]);


  /** Höchste Stufe je Gefahrenart (nur echte Warnungen, für die Chips). */
  const levelByHazard = useMemo(() => {
    const map = new Map<string, number>();
    for (const w of warnings) {
      if (w.advisory) continue;
      map.set(w.hazard, Math.max(map.get(w.hazard) ?? 0, w.level));
    }
    return map;
  }, [warnings]);

  /** Höchste Stufe je Gefahrenart aus Vorinformationen. */
  const advisoryByHazard = useMemo(() => {
    const map = new Map<string, number>();
    for (const w of warnings) {
      if (!w.advisory) continue;
      map.set(w.hazard, Math.max(map.get(w.hazard) ?? 0, w.level));
    }
    return map;
  }, [warnings]);

  const maxLevel = useMemo(
    () => Math.max(0, ...Array.from(levelByRegion.values())),
    [levelByRegion],
  );

  const selectedWarnings = useMemo(() => {
    // Ohne Auswahl zeigt das Panel die Legende statt einer Warnliste.
    if (!selected) return [];
    return warnings.filter(
      (w) => w.regionIds.includes(selected) && (hazard === "alle" || w.hazard === hazard),
    );
  }, [warnings, selected, hazard]);

  /** Ein Push-Direktlink wird genau einmal angewendet; Schliessen oder eine andere Wahl bleibt möglich. */
  useEffect(() => {
    if (!deepLinkKey || handledDeepLink.current === deepLinkKey) return;
    if (deepLinkRegion) {
      setSelected(deepLinkRegion);
      setSubscribeOpen(false);
      setSubscribeTarget(null);
      handledDeepLink.current = deepLinkKey;
      return;
    }
    if (!focusWarningId || warnings.length === 0) return;
    const target = warnings.find((warning) => warning.id === focusWarningId);
    const regionId = target?.regionIds.find((id) => REGION_META.some((region) => region.id === id));
    if (regionId) setSelected(regionId);
    handledDeepLink.current = deepLinkKey;
  }, [deepLinkKey, deepLinkRegion, focusWarningId, warnings]);

  const targetWarningId = focusWarningId && selectedWarnings.some((warning) => warning.id === focusWarningId)
    ? focusWarningId
    : null;

  useEffect(() => {
    if (!targetWarningId) return;
    const frame = requestAnimationFrame(() => {
      document.getElementById(`warnung-${targetWarningId}`)?.scrollIntoView({ block: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
  }, [targetWarningId, sheetMode]);


  useEffect(() => {
    const layer = geoRef.current;
    if (!layer) return;
    layer.setStyle((feature) => styleFor(feature as Feature));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [levelByRegion, advisoryByRegion, selected]);

  function styleFor(feature: Feature): L.PathOptions {
    const id = slugifyRegion(String((feature.properties as { name?: string } | null)?.name ?? ""));
    const lvl = levelByRegion.get(id) ?? 0;
    const adv = lvl > 0 ? 0 : (advisoryByRegion.get(id) ?? 0);
    const def = LEVELS[(lvl as 0 | 1 | 2 | 3) ?? 0];
    const isSel = selected === id;
    if (adv > 0) {
      // Vorinformation: schraffiert in der Stufenfarbe.
      return {
        color: isSel ? "#2561a1" : "#4b5563",
        weight: isSel ? 3 : 1,
        opacity: isSel ? 1 : 0.75,
        fillColor: `url(#warn-hatch-${adv})`,
        fillOpacity: 1,
      };
    }
    return {
      color: isSel ? "#2561a1" : "#4b5563",
      weight: isSel ? 3 : 1,
      opacity: isSel ? 1 : 0.75,
      fillColor: def.color,
      fillOpacity: isSel ? Math.min(0.85, def.fillOpacity + 0.08) : def.fillOpacity,
    };

  }


  /** Farbe leicht Richtung Schwarz mischen. */
  function darken(hex: string, amount = 0.18): string {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
    if (!m) return hex;
    const n = parseInt(m[1], 16);
    const r = Math.round(((n >> 16) & 255) * (1 - amount));
    const g = Math.round(((n >> 8) & 255) * (1 - amount));
    const b = Math.round((n & 255) * (1 - amount));
    return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
  }

  /** Leichte Abdunklung beim Überfahren/Antippen – Warnfarbe bleibt erhalten. */
  function hoverStyleFor(feature: Feature): L.PathOptions {
    const b = styleFor(feature);
    return {
      ...b,
      color: b.color ?? "#1f2937",
      weight: Math.max(2, Number(b.weight ?? 1)),
      opacity: 1,
      fillColor: darken(String(b.fillColor ?? "#94a3b8"), 0.1),
      fillOpacity: Math.min(0.9, (b.fillOpacity ?? 0.3) + 0.1),
    };

  }



  /** Gewählte Gemeinde teilen: natives Teilen des Handys, sonst Text und Link in die Zwischenablage. */
  const shareSelected = async () => {
    if (!selected) return;
    const name = regionName(selected);
    const url = `${window.location.origin}/karten/warnungen`;
    const lines = selectedWarnings.map((w) => {
      const h = getHazard(w.hazard as HazardId);
      return `${h.label}, Stufe ${w.level}${w.advisory ? " (Vorinformation)" : ""}: ${formatRange(w.validFrom, w.validTo)}`;
    });
    const text = lines.length
      ? `Wetterwarnung für ${name}\n${lines.join("\n")}`
      : `${name}: zurzeit keine Wetterwarnungen.`;
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: `Warnungen ${name} · Oberthurgauer Wetter`, text, url });
        return;
      }
      await navigator.clipboard.writeText(`${text}\n${url}`);
      toast.success("Link kopiert");
    } catch (error) {
      // Abbrechen des Teilen-Dialogs ist kein Fehler.
      if (error instanceof DOMException && error.name === "AbortError") return;
      toast.error("Teilen ist auf diesem Gerät nicht möglich.");
    }
  };

  styleRef.current = styleFor;
  hoverRef.current = hoverStyleFor;

  /** Warnungen der gewählten Gemeinde – im Seitenpanel und im Handy-Pop-Fenster identisch. */
  const selectedBody = selectedWarnings.length === 0 ? (
                <p className="mt-3 text-base leading-relaxed text-foreground">
                  Zurzeit keine Warnungen für diese Gemeinde. Es besteht keine besondere Gefahr.
                </p>
              ) : (
                <ul className="mt-4 space-y-4">
                  {selectedWarnings.map((w) => {
                    const h = getHazard(w.hazard as HazardId);
                    const Icon = h.icon;
                    const def = LEVELS[w.level as 1 | 2 | 3];
                    const impactRaw = w.impact ?? "";
                    const cut = impactRaw.indexOf("Empfohlenes Verhalten:");
                    const impactText = cut >= 0 ? impactRaw.slice(0, cut).trim() : impactRaw.trim();
                    const adviceText =
                      cut >= 0 ? impactRaw.slice(cut + "Empfohlenes Verhalten:".length).trim() : "";
                    return (
                      <li
                        key={w.id}
                        id={`warnung-${w.id}`}
                        data-warning-id={w.id}
                        className={cn(
                          "overflow-hidden rounded-lg border border-border",
                          targetWarningId === w.id && "ring-2 ring-accent",
                        )}
                      >
                        {wpLinkProps ? (
                          <a
                            {...wpLinkProps}
                            className="flex items-start gap-2 px-3 py-2 text-base font-semibold hover:underline"
                            style={
                              w.advisory
                                ? {
                                    background: `color-mix(in srgb, ${def.color} 22%, transparent)`,
                                    color: "inherit",
                                    boxShadow: `inset 4px 0 0 ${def.color}`,
                                  }
                                : { background: def.color, color: def.textOnColor }
                            }
                          >
                            <Icon className="h-6 w-6 shrink-0" />
                            {(() => {
                              const fallback = `${h.label} (Stufe ${w.level})`;
                              const raw = (w.title || fallback).trim();
                              const stripped = w.advisory
                                ? raw.replace(/^vorinformation\s*[:–-]?\s*/i, "").trim()
                                : raw;
                              const titleText = stripped || fallback;
                              return (
                                <div className="min-w-0 flex-1">
                                  {w.advisory && (
                                    <span className="mb-1 block w-fit rounded border border-current px-1.5 py-0.5 text-[11px] font-semibold">
                                      Vorinformation
                                    </span>
                                  )}
                                  {w.test && (
                                    <span className="mb-1 block w-fit rounded border border-current px-1.5 py-0.5 text-[11px] font-semibold">
                                      Test
                                    </span>
                                  )}
                                  <span className="block truncate">{titleText}</span>
                                </div>
                              );
                            })()}
                          </a>
                        ) : (
                          <div
                            className="flex items-start gap-2 px-3 py-2 text-base font-semibold"
                            style={
                              w.advisory
                                ? {
                                    background: `color-mix(in srgb, ${def.color} 22%, transparent)`,
                                    color: "inherit",
                                    boxShadow: `inset 4px 0 0 ${def.color}`,
                                  }
                                : { background: def.color, color: def.textOnColor }
                            }
                          >
                            <Icon className="h-6 w-6 shrink-0" />
                            {(() => {
                              const fallback = `${h.label} (Stufe ${w.level})`;
                              const raw = (w.title || fallback).trim();
                              const stripped = w.advisory
                                ? raw.replace(/^vorinformation\s*[:–-]?\s*/i, "").trim()
                                : raw;
                              const titleText = stripped || fallback;
                              return (
                                <div className="min-w-0 flex-1">
                                  {w.advisory && (
                                    <span className="mb-1 block w-fit rounded border border-current px-1.5 py-0.5 text-[11px] font-semibold">
                                      Vorinformation
                                    </span>
                                  )}
                                  {w.test && (
                                    <span className="mb-1 block w-fit rounded border border-current px-1.5 py-0.5 text-[11px] font-semibold">
                                      Test
                                    </span>
                                  )}
                                  <span className="block truncate">{titleText}</span>
                                </div>
                              );
                            })()}
                          </div>
                        )}

                        <div className="space-y-3 p-3">
                          <p className="text-base font-medium text-muted-foreground">
                            {formatRange(w.validFrom, w.validTo)}
                          </p>

                          <WarningDescription warning={w} />

                          {w.peakPhase && (
                            <p className="text-base leading-relaxed text-foreground">
                              <span className="font-semibold">Stärkste Phase: </span>
                              {w.peakPhase}
                            </p>
                          )}

                          {impactText && (
                            <p className="text-base leading-relaxed text-foreground">
                              <span className="font-semibold">Mögliche Auswirkungen: </span>
                              {impactText}
                            </p>
                          )}
                          {adviceText && (
                            <p className="text-base leading-relaxed text-foreground">
                              <span className="font-semibold">Empfohlenes Verhalten: </span>
                              {adviceText}
                            </p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
  );

  /** Schlanke, flache Fassung fürs Handy-Pop-Fenster: ein Warn-Chip statt Farbblock, keine Kästen im Kasten. */
  const sheetBody = selectedWarnings.length === 0 ? (
    <p className="py-1 text-[13px] leading-snug text-muted-foreground">
      Zurzeit keine Warnungen für diese Gemeinde.
    </p>
  ) : (
    <ul className="divide-y divide-border">
      {selectedWarnings.map((w) => {
        const h = getHazard(w.hazard as HazardId);
        const Icon = h.icon;
        const def = LEVELS[w.level as 1 | 2 | 3];
        const impactRaw = w.impact ?? "";
        const cut = impactRaw.indexOf("Empfohlenes Verhalten:");
        const impactText = cut >= 0 ? impactRaw.slice(0, cut).trim() : impactRaw.trim();
        const adviceText = cut >= 0 ? impactRaw.slice(cut + "Empfohlenes Verhalten:".length).trim() : "";
        const fallback = `${h.label} (Stufe ${w.level})`;
        const raw = (w.title || fallback).trim();
        const titleText =
          (w.advisory ? raw.replace(/^vorinformation\s*[:–-]?\s*/i, "").trim() : raw)
            .replace(/\s*\(Stufe \d\)\s*$/i, "")
            .trim() || h.label;
        return (
          <li
            key={w.id}
            id={`warnung-${w.id}`}
            data-warning-id={w.id}
            data-warn-sheet-item
            className={cn(
              "space-y-1 py-2 first:pt-0 last:pb-0",
              targetWarningId === w.id && "rounded-md ring-1 ring-accent",
            )}
          >
            <div className="flex items-center gap-2">
              <span
                className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold leading-none"
                style={
                  w.advisory
                    ? {
                        background: `repeating-linear-gradient(45deg, color-mix(in srgb, ${def.color} 55%, transparent) 0 4px, transparent 4px 8px)`,
                        boxShadow: `inset 0 0 0 1px ${def.color}`,
                      }
                    : { background: def.color, color: def.textOnColor }
                }
              >
                <Icon className="h-3.5 w-3.5" />
                Stufe {w.level}
              </span>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{titleText}</span>
            </div>
            <p className="text-xs text-muted-foreground">
              {w.advisory ? "Vorinformation · " : ""}
              {w.test ? "Test · " : ""}
              {formatRange(w.validFrom, w.validTo)}
            </p>
            <WarningDescription warning={w} compact />
            {w.peakPhase && (
              <p className="text-[13px] leading-snug text-foreground">
                <span className="font-semibold">Stärkste Phase: </span>
                {w.peakPhase}
              </p>
            )}
            {impactText && (
              <p className="text-[13px] leading-snug text-foreground">
                <span className="font-semibold">Auswirkungen: </span>
                {impactText}
              </p>
            )}
            {adviceText && (
              <p className="text-[13px] leading-snug text-foreground">
                <span className="font-semibold">Verhalten: </span>
                {adviceText}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );



  return (
    <div className={cn("@container space-y-3", className)}>
      {/* Banner mit Gefahrenarten */}
      {!embedMode && (

      <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto rounded-xl border border-border bg-card p-1.5 shadow-sm sm:flex-wrap sm:overflow-visible">
        <button
          type="button"
          onClick={() => {
            setHazard("alle");
            setSelected(null);
          }}
          className={cn(
            "shrink-0 rounded-lg px-3 py-1.5 text-[13px] font-semibold transition",
            hazard === "alle" ? "bg-foreground text-background" : "bg-muted text-muted-foreground hover:bg-muted/70",
          )}
        >
          Alle
        </button>
        {HAZARDS.map((h) => {
          const lvl = levelByHazard.get(h.id) ?? 0;
          const adv = advisoryByHazard.get(h.id) ?? 0;
          const shown = Math.max(lvl, adv) as 0 | 1 | 2 | 3;
          const isAdvisory = lvl === 0 && adv > 0;
          const Icon = h.icon;
          const on = hazard === h.id;
          return (
            <button
              key={h.id}
              type="button"
              onClick={() => {
                setHazard(h.id);
                setSelected(null);
              }}
              title={isAdvisory ? `${h.label} – Vorinformation` : h.label}
              className={cn(
                "flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[13px] font-medium transition",
                on ? "border-foreground" : "border-transparent hover:bg-muted/60",
              )}
              style={
                shown > 0
                  ? {
                      background: isAdvisory
                        ? `repeating-linear-gradient(45deg, rgba(255,255,255,0.28) 0 3px, transparent 3px 6px), ${LEVELS[shown as 1 | 2 | 3].color}`
                        : LEVELS[shown as 1 | 2 | 3].color,
                      color: LEVELS[shown as 1 | 2 | 3].textOnColor,
                    }
                  : undefined
              }
            >
              <Icon className="h-5 w-5 @sm:h-6 @sm:w-6" />
              <span className="hidden @sm:inline">{h.label}</span>
              {shown > 0 && <span className="rounded bg-black/15 px-1.5 text-xs font-bold">{shown}</span>}
            </button>
          );
        })}
        <div className="ml-auto flex shrink-0 items-center gap-2 pr-1 text-[13px] text-muted-foreground">
          {query.isFetching && <Loader2 className="h-4 w-4 animate-spin" />}
          {maxLevel === 0 ? (
            <span className="flex items-center gap-1.5 font-semibold text-foreground">
              <span className="inline-block h-3 w-3 rounded-full" style={{ background: LEVELS[0].color }} />
              Keine Warnungen aktiv
            </span>
          ) : (
            <span className="flex items-center gap-1.5 font-semibold text-foreground">
              <AlertTriangle className="h-4 w-4" />
              Höchste Stufe {maxLevel}
            </span>
          )}
        </div>
      </div>
      )}


      <div
        className={cn(
          "grid gap-3",
          widgetMode
            ? "grid-cols-1"
            : "@lg:grid-cols-[minmax(0,1fr)_minmax(260px,320px)]",
        )}
      >

        <div data-desktop-map={!bare || undefined}
          className={cn(
            "map-attrib-compact relative w-full overflow-hidden rounded-2xl shadow-lg",
            widgetMode
              ? // Widget: skaliert mit der Spaltenbreite (4:3), begrenzt nach oben/unten
                "aspect-[4/3] h-auto min-h-[240px] max-h-[520px]"
              : bare
                ? "h-[340px] @md:h-[600px] @lg:h-[600px]"
                : cn("h-[340px] sm:h-[600px]", tall ? TALL_MAP : "@lg:h-[600px]"),
          )}
        >
          {/* Schraffur-Muster für Vorinformationen (referenziert via fill="url(#…)") */}
          <svg width="0" height="0" aria-hidden="true" className="absolute">
            <defs>
              {[1, 2, 3].map((l) => (
                <pattern
                  key={l}
                  id={`warn-hatch-${l}`}
                  width="8"
                  height="8"
                  patternTransform="rotate(45)"
                  patternUnits="userSpaceOnUse"
                >
                  <rect width="8" height="8" fill={LEVELS[l as 1 | 2 | 3].color} opacity="0.18" />
                  <line
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="8"
                    stroke={LEVELS[l as 1 | 2 | 3].color}
                    strokeWidth="4"
                    opacity="0.95"
                  />
                </pattern>
              ))}
            </defs>
          </svg>


          <MapContainer
            center={[47.555, 9.3]}
            zoom={11}
            zoomSnap={0.25}
            zoomDelta={0.5}
            minZoom={9}
            maxZoom={15}
            scrollWheelZoom={!widgetMode}
            dragging={!widgetMode}
            doubleClickZoom={!widgetMode}
            touchZoom={!widgetMode}
            keyboard={!widgetMode}

            zoomControl={false}
            attributionControl={false}
            {...(wideRenderer ? { renderer: wideRenderer } : {})}
            style={{ height: "100%", width: "100%", background: "#ebefeb" }}
          >
            <FitRegion />
            <MapTapClose enabled={sheetOpen} onClose={closeSheet} />
            <SheetFocus
              center={sheetMode && selected ? (REGION_META.find((r) => r.id === selected)?.center ?? null) : null}
              sheetRef={sheetRef}
            />
            <RadarPageGradient />
            <ForeignReliefLayers />
            <TileLayer
              url="https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.leichte-basiskarte_reliefschattierung/default/current/3857/{z}/{x}/{y}.png"
              maxZoom={18}
              opacity={0.55}
              attribution='Quelle: Oberthurgauer Wetter · © <a href="https://www.swisstopo.admin.ch/">swisstopo</a>'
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
            {/* See deckend über den Grenzen: keine Grenzlinien im Wasser */}
            <GeoJSON
              data={LAKE}
              style={() => ({ className: "map-lake", color: "#5ba8c8", weight: 1.2, fillColor: "#d7e9ee", fillOpacity: 1 })}
              interactive={false}
            />
            <GeoJSON
              ref={(r) => {
                geoRef.current = r;
              }}
              data={REGION_FC}
              interactive={!widgetMode}
              style={(f) => styleFor(f as Feature)}
              onEachFeature={(feature, layer) => {
                if (widgetMode) return;
                const name = String((feature.properties as { name?: string } | null)?.name ?? "");
                const id = slugifyRegion(name);
                const path = layer as L.Path;
                const enter = () => path.setStyle(hoverRef.current(feature as Feature));
                const leave = () => path.setStyle(styleRef.current(feature as Feature));
                const toggle = () => {
                  setSubscribeOpen(false);
                  setSubscribeTarget(null);
                  setSelected((cur) => (cur === id ? null : id));
                };
                layer.on("click", (e) => {
                  // Nicht an die Karte weiterreichen: deren Klick schliesst das Handy-Pop-Fenster.
                  L.DomEvent.stopPropagation(e);
                  toggle();
                });
                // Tastatur: jede Gemeinde ist per Tab erreichbar, Enter oder Leertaste öffnet ihre Warnungen.
                layer.on("add", () => {
                  const el = path.getElement();
                  if (!el || el.hasAttribute("tabindex")) return;
                  el.setAttribute("tabindex", "0");
                  el.setAttribute("role", "button");
                  el.setAttribute("aria-label", `${name}: Warnungen anzeigen`);
                  el.addEventListener("keydown", (ev) => {
                    const key = (ev as KeyboardEvent).key;
                    if (key !== "Enter" && key !== " ") return;
                    ev.preventDefault();
                    ev.stopPropagation();
                    toggle();
                  });
                  el.addEventListener("focus", enter);
                  el.addEventListener("blur", leave);
                });
                layer.on("mouseover", enter);
                layer.on("mouseout", leave);
                layer.on("touchstart" as any, enter);
                layer.on("touchend" as any, leave);
              }}

            />
            {/* Ganzer See als eine Fläche über den Gemeindeflächen (deren Farbe sonst am Hafen ins Wasser ragt): nur in der App sichtbar (styles.css), in Einbettungen unsichtbar. */}
            <GeoJSON data={LAKE_FULL} style={() => ({ className: "map-lake-full", stroke: false, fillOpacity: 0, smoothFactor: 0 })} interactive={false} />
            <GeoJSON
              data={REGION_OUTLINE}
              style={() => ({ color: "#1f4d80", weight: 2, opacity: 0.9, fill: false })}
              interactive={false}
            />
            {REGION_META.map((r) => (
              <Marker
                key={r.id}
                position={r.center}
                icon={labelIcon(r.name, levelByRegion.get(r.id) ?? 0)}
                interactive={false}
                keyboard={false}
              />
            ))}
            {!widgetMode && <DockZoomControl />}
          </MapContainer>

          {/* Widget: gesamte Karte verlinkt auf die App-Warnkarte */}
          {widgetMode && wpLinkProps && (
            <a
              {...wpLinkProps}
              aria-label="Alle Warnungen auf oberthurgauerwetter.ch ansehen"
              title="Warnungen ansehen"
              className="absolute inset-0 z-[800] block cursor-pointer"
            />
          )}


          {/* Legende – nur auf Klick */}
          {legendOpen ? (
            <div className="absolute bottom-3 left-3 z-[900] w-[210px] rounded-lg bg-card/95 p-3 text-xs shadow-lg">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="font-semibold text-foreground">Legende</span>
                <button
                  type="button"
                  aria-label="Legende schliessen"
                  onClick={() => setLegendOpen(false)}
                  className="rounded p-1 text-muted-foreground hover:bg-muted"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex flex-col gap-1.5">
                {[0].map((l) => (
                  <div key={l} className="flex items-center gap-2">
                    <span
                      className="inline-block h-3 w-5 shrink-0 rounded-sm"
                      style={{ background: LEVELS[l as 0].color }}
                    />
                    <span className="text-muted-foreground">
                      {LEVELS[l as 0].label}
                    </span>
                  </div>
                ))}
                <div className="flex items-center gap-2">
                  <span
                    className="inline-block h-3 w-5 shrink-0 rounded-sm"
                    style={{
                      background: `repeating-linear-gradient(45deg, ${LEVELS[1].color} 0 3px, transparent 3px 6px)`,
                    }}
                  />
                  <span className="text-muted-foreground">Vorinformation</span>
                </div>
                {[1, 2, 3].map((l) => (
                  <div key={l} className="flex items-center gap-2">
                    <span
                      className="inline-block h-3 w-5 shrink-0 rounded-sm"
                      style={{ background: LEVELS[l as 1 | 2 | 3].color }}
                    />
                    <span className="text-muted-foreground">
                      {LEVELS[l as 1 | 2 | 3].label}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setLegendOpen(true)}
              aria-label="Legende anzeigen"
              title="Legende"
              className="absolute bottom-3 left-3 z-[900] flex h-8 w-8 items-center justify-center rounded-full bg-card/50 text-foreground/70 shadow-md transition hover:bg-card hover:text-foreground"
            >
              <Info className="h-4 w-4" />
            </button>
          )}
          {subscribeCta && !legendOpen && (
            <Button variant="ghost" size="icon"
              type="button"
              data-warn-subscribe
              onClick={() => {
                if (sheetMode) {
                  setSelected(null);
                  showSubscribeBox(null);
                } else {
                  showSubscribeBox(null);
                }
              }}
              aria-label="Warnungen abonnieren"
              title="Warnungen abonnieren"
              className="absolute bottom-3 left-14 z-[900] flex size-8 items-center justify-center rounded-full bg-card/50 p-0 text-foreground/70 shadow-md transition hover:bg-card hover:text-foreground"
            >
              <BellRing className="h-4 w-4 shrink-0" />
            </Button>
          )}
          {sheetMode && !sheetOpen && warnings.length > 0 && (
            <p className="pointer-events-none absolute left-1/2 top-2 z-[900] -translate-x-1/2 whitespace-nowrap rounded-full bg-card/85 px-3 py-1 text-xs font-medium text-foreground shadow-md">
              Gemeinde antippen für Details
            </p>
          )}
        </div>

        {/* Info-Panel – im Widget ausgeblendet */}

        {!widgetMode && !sheetMode && (
        <aside

          className={cn(
            "space-y-3",
            "@lg:flex @lg:flex-col",
            tall ? TALL_PANEL : "@lg:h-[600px]",


          )}
        >
          <div
            className={cn(
              "flex min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-card p-4 shadow-sm",
              bare ? "@lg:flex-1" : "@lg:flex-1",
            )}
          >

            {selected && (
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-lg font-semibold text-foreground">
                  {wpLinkProps ? (
                    <a {...wpLinkProps} className="hover:underline">
                      {regionName(selected)}
                    </a>
                  ) : (
                    regionName(selected)
                  )}
                </h2>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  aria-label="Auswahl schliessen"
                  className="mt-0.5 shrink-0 rounded-md p-1 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            )}
            {query.data?.warning && (
              <p className="mt-3 text-base leading-relaxed text-muted-foreground">{query.data.warning}</p>
            )}
            <div
              className={cn(
                "max-h-[300px] overflow-y-auto pr-1 sm:max-h-none",
                bare ? "@lg:min-h-0 @lg:flex-1" : "@lg:min-h-0 @lg:flex-1",
                tall && "@lg:overflow-visible @lg:pr-0",
              )}
            >

              {snapshot && !selected ? (
                warnings.length === 0 ? (
                  <p className="mt-3 text-base leading-relaxed text-foreground">
                    Zurzeit keine Warnungen im Oberthurgau.
                  </p>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {/* Widget: pro Gefahrenart/Stufe nur eine Zeile (die Automatik
                        legt je Gemeinde eine eigene Warnung an). */}
                    {Array.from(
                      new Map(
                        warnings.map((w) => [`${w.hazard}-${w.level}-${w.advisory ? 1 : 0}`, w]),
                      ).values(),
                    ).map((w) => {
                      const h = HAZARDS.find((x) => x.id === w.hazard);
                      const Icon = h?.icon;
                      const lv = LEVELS[w.level as 1 | 2 | 3];
                      return (
                        <li key={w.id}>
                          <div
                            className="flex items-start gap-2 rounded-lg px-2 py-1.5"
                            style={{ background: lv.color, color: lv.textOnColor }}
                          >
                            {Icon && <Icon className="mt-0.5 h-5 w-5 shrink-0" />}
                            <span className="text-sm font-semibold leading-snug">
                              {h?.label ?? w.hazard} (Stufe {w.level})
                              {w.advisory ? " · Vorinformation" : ""}
                              {w.test ? " · Test" : ""}
                            </span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )
              ) : !selected ? (
                <div className="mt-3">
                  <p className="text-base leading-relaxed text-foreground">
                    Gemeinde auf der Karte antippen, um Warnungen anzuzeigen.
                  </p>
                  <div className="mt-4 space-y-2">
                    <p className="text-sm font-semibold text-foreground">Legende</p>
                    {[0].map((l) => (
                      <div key={l} className="flex items-center gap-2 text-sm">
                        <span
                          className="inline-block h-4 w-6 shrink-0 rounded-sm border border-border"
                          style={{ background: LEVELS[l as 0].color }}
                        />
                        <span className="text-muted-foreground">
                          {LEVELS[l as 0].label}
                        </span>
                      </div>
                    ))}
                    <div className="flex items-center gap-2 text-sm">
                      <span
                        className="inline-block h-4 w-6 shrink-0 rounded-sm border border-border"
                        style={{
                          background: `repeating-linear-gradient(45deg, ${LEVELS[1].color} 0 4px, transparent 4px 8px)`,
                        }}
                      />
                      <span className="text-muted-foreground">Vorinformation</span>
                    </div>
                    {[1, 2, 3].map((l) => (
                      <div key={l} className="flex items-center gap-2 text-sm">
                        <span
                          className="inline-block h-4 w-6 shrink-0 rounded-sm border border-border"
                          style={{ background: LEVELS[l as 1 | 2 | 3].color }}
                        />
                        <span className="text-muted-foreground">
                          {LEVELS[l as 1 | 2 | 3].label}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  {selectedBody}
                  {subscribeCta && <WarningSubscriptionPanel key={`entry-${selected}-${subscriptionRevision}`} regionId={selected} entryOnly onOpen={() => showSubscribeBox(selected)} />}
                </>
              )}
            </div>
            <div className="mt-4 flex items-center justify-between gap-3 border-t border-border pt-3 text-sm text-muted-foreground">
              <span>Weitere Details:</span>
              <a
                href="https://oberthurgauerwetter.ch"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-accent hover:underline"
              >
                oberthurgauerwetter.ch
              </a>
            </div>
          </div>


          {!snapshot && (bare || subscribeOpen) && (
            <div
              ref={subscribeBoxRef}
              className={cn(
                "scroll-mb-4 rounded-xl border border-border bg-card p-2 shadow-sm",
                subscribeTarget && "ring-2 ring-accent",
              )}
            >
              <h3 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <BellRing className="h-3.5 w-3.5" /> Warnungen abonnieren
              </h3>
              {bare ? <PushOptIn key={subscribeTarget ?? "alle"} defaultRegionId={selected} preselectRegionId={subscribeTarget} /> : <WarningSubscriptionPanel key={subscribeTarget ?? "alle"} regionId={subscribeTarget} onSubscriptionChange={refreshSubscription} />}
            </div>
          )}

        </aside>
        )}


      </div>

      {/* Am body verankert: der Seitenrahmen (View-Transition-Name) würde das Fenster sonst über dem unteren Rand festhalten. */}
      {sheetOpen && createPortal(
        <div className="weather-detail">
        <div
          ref={sheetRef}
          role="dialog"
          aria-label={selected && !subscribeOpen ? `Warnungen ${regionName(selected)}` : "Warnungen abonnieren"}
          data-warn-sheet
          className="fixed inset-x-0 bottom-0 z-[1200] flex max-h-[38svh] flex-col rounded-t-xl bg-card pb-[calc(max(env(safe-area-inset-bottom),1.5rem)_+_1rem)] text-card-foreground shadow-[0_-6px_20px_rgba(0,0,0,0.3)] duration-200 animate-in slide-in-from-bottom"
        >
          <div className="flex shrink-0 items-center justify-between gap-2 py-1 pl-3 pr-1">
            <h2 className="min-w-0 truncate text-[15px] font-semibold text-foreground">
              {selected && !subscribeOpen ? regionName(selected) : "Warnungen abonnieren"}
            </h2>
            <div className="flex shrink-0 items-center">
              {selected && !subscribeOpen && (
                <button
                  type="button"
                  onClick={shareSelected}
                  aria-label="Teilen"
                  className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition hover:text-foreground"
                >
                  <Share2 className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={closeSheet}
                aria-label="Schliessen"
                className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
          {/* Der Text endet über einem festen Streifen, nie direkt am Bildschirmrand. */}
          <div data-warn-sheet-scroll className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-1">
            {subscribeOpen ? (
              <WarningSubscriptionPanel key={subscribeTarget ?? "alle"} regionId={subscribeTarget} onSubscriptionChange={refreshSubscription} />
            ) : selected && (
              <>
                {sheetBody}
                <WarningSubscriptionPanel key={`entry-${selected}-${subscriptionRevision}`} regionId={selected} entryOnly onOpen={() => showSubscribeBox(selected)} />
              </>
            )}
          </div>
        </div>
        </div>,
        document.body,
      )}

      <SourceFooter updated={updatedLabel || undefined} map />


    </div>
  );
}


/** Öffentliche Variante mit Fehler-Auffangbereich (keine weisse Seite). */
export const WarnMap = withErrorBoundary(WarnMapInner, "Die Warnkarte", 480);
