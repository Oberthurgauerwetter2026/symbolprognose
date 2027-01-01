import { withErrorBoundary } from "@/components/app-error-boundary";
import { mchIsWet as isMchWet } from "@/lib/mch-codes";
import { SourceFooter } from "@/components/source-footer";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  formatDateShort,
  formatTimeHHMM,
  reverseGeocode,
  isDayAtIso,

  weatherLabel,
  weekdayLong,
  weekdayShort,
  
  windDirectionLabel,
  type GeoLocation,
} from "@/lib/weather";
import { getAggregatedForecast } from "@/lib/forecast-aggregated.functions";
import { LocationSearch } from "@/components/location-search";
import { forecastTemperature } from "@/lib/forecast-temperature";
import { LocalForecastDays } from "@/components/local-forecast-days";
import { buildHourCurve, HourCurveCell, InlineChartScale, LocalDaySummary } from "@/components/local-forecast-parts";
import { useFavoritePlaces } from "@/lib/favorites";
import { SITE_URL } from "@/lib/site-url";
import { getPrecisePosition } from "@/lib/precise-geolocation";

import { WeatherIcon } from "@/components/weather-icons";
import { MoonArtworkPreview } from "@/components/weather-icons/moon-artwork";
import { useMeasuredHourly } from "@/components/use-measured-hourly";
import type { MeasuredHours } from "@/lib/measured-hourly";
import { useLiveHours } from "@/components/use-live-hours";
import { freezingMarginAt, type LiveHours } from "@/lib/live-hours";
import { fogKindOfWmo, FOG_SOURCE_TEXT, type FogSource } from "@/lib/fog-engine";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ScrollEdgeShadows } from "@/components/ui/scroll-edge-shadows";
import { ChevronDown, ChevronUp, MapPin, Sun, Snowflake, Droplet, Sunrise, Sunset, Star } from "lucide-react";
import { useActiveWarnings } from "@/hooks/use-warnings";
import { regionIdForPoint, warningsForRegion } from "@/lib/warnings-lookup";
import { chronologicalWarnings } from "@/components/maps/warning-order";
import { WarningBadge } from "@/components/warnings/warning-badge";
import { formatRange } from "@/lib/warnings-config";
import type { WarningDTO } from "@/lib/warnings.functions";
import { LocalWarningButton, LocalWarningDialog, WarningBands } from "@/components/warnings/local-warning-timeline";
import { hourlyContentLeft, visibleHourlyDay } from "@/lib/hourly-scroll";
import { precipitationBarGeometry, precipitationProbabilityLabel } from "@/lib/precipitation-bars";


/* Windsack-Icon – gemeinsam mit der Warnkarte. */
import { WindsockIcon } from "@/components/warnings/hazard-icons";

import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from "@/components/ui/tooltip";

/**
 * TapTooltip — Radix-Tooltip mit Tap-Support für Touch-Geräte.
 * Desktop: Hover öffnet/schliesst wie gewohnt.
 * Mobile: Tap auf den Trigger toggelt; Tap ausserhalb schliesst.
 */
function TapTooltip({
  children,
  content,
  side = "top",
}: {
  children: React.ReactElement;
  content: React.ReactNode;
  side?: "top" | "bottom" | "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (triggerRef.current && t && triggerRef.current.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [open]);
  const childProps = children.props as {
    onClick?: (e: React.MouseEvent) => void;
    ref?: React.Ref<HTMLElement>;
  };
  const setRef = (el: HTMLElement | null) => {
    triggerRef.current = el;
    const r = childProps.ref;
    if (typeof r === "function") r(el);
    else if (r && typeof r === "object") (r as React.MutableRefObject<HTMLElement | null>).current = el;
  };
  const trigger = React.cloneElement(children, {
    ref: setRef,
    onClick: (e: React.MouseEvent) => {
      setOpen((o) => !o);
      childProps.onClick?.(e);
    },
  } as Partial<typeof childProps>);
  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger asChild>{trigger}</TooltipTrigger>
      <TooltipContent side={side} className="text-xs">
        {content}
      </TooltipContent>
    </Tooltip>
  );
}


interface StoredLocation {
  name: string;
  latitude: number;
  longitude: number;
}

function useDebounced<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

function useNow(intervalMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

const NO_WARNINGS: WarningDTO[] = [];

function WeatherWidgetInner({
  initialDayIdx,
  initialLocation,
  detailOnly = false,
  lockedLocation,
  compact = false,
  initialExtended = false,
  requireExplicitLocation = false,
  compactAutoLocation = false,
  transparent = false,
  appView = false,
}: {
  initialDayIdx?: number;
  initialLocation?: { name: string; latitude: number; longitude: number };
  detailOnly?: boolean;
  lockedLocation?: { name: string; latitude: number; longitude: number };
  compact?: boolean;
  /** Startet direkt mit der 7-Tage-Kachelreihe (z. B. im Embed). */
  initialExtended?: boolean;
  /**
   * Embed-Modus: kein gespeicherter Ort und keine automatische Ortung beim Start —
   * die Prognose klappt erst nach Suche oder Klick auf „Ortung“ auf.
   */
  requireExplicitLocation?: boolean;
  /** Zeigt automatisch geladene/gespeicherte Orte zuerst als kurze Vorschau. */
  compactAutoLocation?: boolean;
  /** Entfernt nur im eigenständigen iframe den Seitenhintergrund. */
  transparent?: boolean;
  /** App presentation and measured hourly adjustments; existing embeds stay raw. */
  appView?: boolean;
} = {}) {
  const [location, setLocation] = useState<StoredLocation | null>(() => {
    if (lockedLocation) return lockedLocation;
    if (initialLocation) return initialLocation;
    return null;
  });
  const [hydrated, setHydrated] = useState(false);
  const [locationSavedAt, setLocationSavedAt] = useState<number | null>(null);
  useEffect(() => {
    if (lockedLocation || initialLocation || requireExplicitLocation) {
      setHydrated(true);
      return;
    }
    if (typeof window === "undefined") return;
    try {
      const raw = localStorage.getItem("weather:location");
      if (raw) {
        const parsed = JSON.parse(raw) as StoredLocation & { savedAt?: number };
        setLocation({
          name: parsed.name,
          latitude: parsed.latitude,
          longitude: parsed.longitude,
        });
        setLocationSavedAt(typeof parsed.savedAt === "number" ? parsed.savedAt : 0);
      }
    } catch {
      /* ignore */
    }
    setHydrated(true);
  }, []);
  const didAutoLocate = useRef(false);
  useEffect(() => {
    if (!hydrated) return;
    if (detailOnly || lockedLocation || initialLocation || requireExplicitLocation)
      return;
    // Auto-Geolocate, wenn kein Ort vorhanden oder gespeicherter Ort älter als 24 h.
    const stale =
      locationSavedAt !== null && Date.now() - locationSavedAt > 24 * 60 * 60_000;
    if (location && !stale) return;
    if (didAutoLocate.current) return;
    if (typeof window === "undefined" || !navigator.geolocation) return;
    didAutoLocate.current = true;
    void getPrecisePosition()
      .then(async (pos) => {
        try {
          const name = await reverseGeocode(pos.coords.latitude, pos.coords.longitude);
          setLocation({
            name,
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
          });
          setLocationSavedAt(Date.now());
          setSelectedDayIdx(0);
        } catch {
          /* ignore */
        }
      })
      .catch(() => {
        /* permission denied / error – user can choose manually */
      });
  }, [
    hydrated,
    location,
    locationSavedAt,
    detailOnly,
    lockedLocation,
    initialLocation,
    requireExplicitLocation,
  ]);

  const [embedMinimal, setEmbedMinimal] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("embed") === "minimal") setEmbedMinimal(true);
  }, []);
  const [extended, setExtended] = useState(initialExtended);
  const canCollapseToCompact =
    compactAutoLocation && !initialLocation && !lockedLocation;
  const [showFullForecast, setShowFullForecast] = useState(
    () => !compactAutoLocation || Boolean(initialLocation || lockedLocation),
  );
  const [snow, setSnow] = useState(false);
  const [selectedDayIdx, setSelectedDayIdx] = useState(initialDayIdx ?? 0);
  const [panelTarget, setPanelTarget] = useState<{ idx: number; tick: number }>({ idx: initialDayIdx ?? 0, tick: 0 });
  useEffect(() => {
    if (initialDayIdx != null && initialDayIdx >= 0 && initialDayIdx < 7) {
      setSelectedDayIdx(initialDayIdx);
    }
  }, [initialDayIdx]);
  useEffect(() => {
    if (detailOnly || !initialLocation) return;
    setLocation((prev) =>
      prev &&
      prev.name === initialLocation.name &&
      prev.latitude === initialLocation.latitude &&
      prev.longitude === initialLocation.longitude
        ? prev
        : initialLocation,
    );
    setSelectedDayIdx(0);
  }, [detailOnly, initialLocation?.name, initialLocation?.latitude, initialLocation?.longitude]);
  const now = useNow();

  useEffect(() => {
    if (detailOnly || !location) return;
    try {
      localStorage.setItem(
        "weather:location",
        JSON.stringify({ ...location, savedAt: locationSavedAt ?? Date.now() }),
      );
    } catch {
      /* ignore */
    }
  }, [location, locationSavedAt, detailOnly]);

  const rootRef = useRef<HTMLDivElement>(null);

  const getForecast = useServerFn(getAggregatedForecast);
  const FORECAST_VERSION = "v13";
  const forecast = useQuery({
    queryKey: ["forecast", FORECAST_VERSION, location?.latitude ?? 0, location?.longitude ?? 0],
    queryFn: () => {
      if (!location) throw new Error("Kein Standort");
      return getForecast({ data: { lat: location.latitude, lon: location.longitude, v: FORECAST_VERSION } });
    },
    enabled: !!location,
    staleTime: 5 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    refetchInterval: appView ? 5 * 60_000 : false,
  });
  const measured = useMeasuredHourly(forecast.data, location ? { lat: location.latitude, lon: location.longitude } : null, now, appView);
  // Nur in der App: laufende und nächste Stunden an Live-Nebel und geortete Blitze angleichen; Einbettungen bleiben roh.
  const liveHours = useLiveHours(forecast.data, location ? { lat: location.latitude, lon: location.longitude } : null, now, appView);

  const days = useMemo(() => {
    if (!forecast.data) return [];
    // Zürich-Heute als YYYY-MM-DD — Tage vor heute verwerfen, damit die erste
    // Kachel immer der aktuelle Tag ist (Modell-Läufe starten oft am Vortag).
    const todayIso = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Zurich",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    return forecast.data.daily.time
      .map((iso, i) => ({ iso, date: new Date(iso + "T12:00:00"), idx: i }))
      .filter((d) => d.iso >= todayIso)
      .slice(0, 7);
  }, [forecast.data]);

  // Fällt der gewählte Tag (z. B. aus der URL) durch die Kürzung weg,
  // auf den ersten verbliebenen Tag zurückfallen.
  useEffect(() => {
    if (days.length && selectedDayIdx >= days.length) {
      setSelectedDayIdx(0);
      setPanelTarget((p) => ({ idx: 0, tick: p.tick + 1 }));
    }
  }, [days.length, selectedDayIdx]);




  // Continuous slot list: 1h cadence for next 12h, then 3h cadence onward.
  const allHourly = useMemo<{ idx: number; cadence: "1h" | "3h" }[]>(() => {
    if (!forecast.data) return [];
    const h = forecast.data.hourly;
    const curHourMs = (() => {
      const d = new Date(now);
      d.setMinutes(0, 0, 0);
      return d.getTime();
    })();
    const cutoffMs = curHourMs + 12 * 3600_000;
    // Nur Stunden innerhalb der angezeigten Tageskacheln — sonst laufen die
    // Slots über den letzten Kacheltag hinaus und der Panel-Header bleibt
    // fälschlich auf dem letzten Tag stehen.
    const lastDayIso = days.length ? days[days.length - 1].iso : null;
    const dayEndMs = lastDayIso
      ? new Date(lastDayIso + "T23:59:59").getTime()
      : Infinity;
    const out: { idx: number; cadence: "1h" | "3h" }[] = [];
    const safeLen = Math.min(
      h.time.length,
      h.temperature_2m?.length ?? 0,
      h.winddirection_10m?.length ?? 0,
      h.weathercode?.length ?? 0,
    );
    for (let i = 0; i < safeLen; i++) {
      const tMs = new Date(h.time[i]).getTime();
      if (tMs < curHourMs) continue;
      if (tMs > dayEndMs) break;
      if (tMs < cutoffMs) {
        out.push({ idx: i, cadence: "1h" });
      } else {
        const hr = new Date(h.time[i]).getHours();
        if (hr % 3 !== 0) continue;
        out.push({ idx: i, cadence: "3h" });
      }
    }
    return out;
  }, [forecast.data, now, days]);


  const allWarnings = useActiveWarnings();
  const localWarnings = useMemo(() => {
    if (!location) return [];
    const rid = regionIdForPoint(location.latitude, location.longitude);
    return chronologicalWarnings(warningsForRegion(allWarnings, rid));
  }, [allWarnings, location]);

  // App-Ansicht: Warnungen als Knopf beim Ort und als Bänder über den Stunden; Einbettungen behalten den Kasten.
  const [warningsOpen, setWarningsOpen] = useState(false);
  const bandWarnings = appView ? localWarnings : NO_WARNINGS;
  const openWarnings = () => setWarningsOpen(true);

  if (detailOnly) {
    const wrapperPad = compact
      ? "py-1 px-1"
      : "py-2 px-1 @[420px]:py-3 @[420px]:px-2 @[640px]:py-6 @[640px]:px-5 @[900px]:py-8 @[900px]:px-6";
    return (
      <div ref={rootRef} className={`@container bg-zinc-100 text-zinc-900 antialiased font-medium ${wrapperPad}`}>
        <div className="max-w-5xl mx-auto">
          <WarningStrip warnings={localWarnings} compact />
          {location && forecast.isLoading && <SkeletonWidget />}

          {location && forecast.isError && (
            <div className="p-6 bg-zinc-50 border border-zinc-200 rounded-sm text-sm text-zinc-600">
              Wetterdaten konnten nicht geladen werden. Bitte später erneut versuchen.
            </div>
          )}
          {forecast.data && (
            <DetailPanel
              forecast={forecast.data}
              measured={measured} live={liveHours}
              hourlyIndices={allHourly}
              days={days}
              selectedDayIdx={selectedDayIdx}
              onVisibleDayChange={setSelectedDayIdx}
              targetDayIdx={panelTarget.idx}
              targetTick={panelTarget.tick}
              now={now}
              extended={false}
              snow={false}
            />
          )}
          {forecast.data && <DataStamp updatedAt={forecast.dataUpdatedAt} />}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      className={`@container ${transparent || appView ? "bg-transparent" : "bg-zinc-100"} text-zinc-900 antialiased font-medium ${
        appView ? "py-0 px-0" : compact
          ? "py-2 px-2"
          : requireExplicitLocation && !location
            ? "px-3 py-2 @[640px]:px-5 @[640px]:py-3"
            : "py-4 px-3 @[640px]:py-6 @[640px]:px-5 @[900px]:py-10 @[900px]:px-6"
      }`}
    >
      <div className={`max-w-5xl mx-auto ${compact || appView ? "space-y-3" : "space-y-5"}`}>

        <Header
          locationName={location?.name ?? null}
          locationCoords={location}
          hideSearch={embedMinimal || appView}
          appView={appView}
          onSelectLocation={(loc) => {
            setLocation({
              name: loc.name,
              latitude: loc.latitude,
              longitude: loc.longitude,
            });
            setLocationSavedAt(Date.now());
            setSelectedDayIdx(0);
            setShowFullForecast(true);
          }}
          onGeolocate={async () => {
            if (!navigator.geolocation) return;
            try {
              const pos = await getPrecisePosition();
              const name = await reverseGeocode(
                pos.coords.latitude,
                pos.coords.longitude,
              );
              setLocation({
                name,
                latitude: pos.coords.latitude,
                longitude: pos.coords.longitude,
              });
              setLocationSavedAt(Date.now());
              setSelectedDayIdx(0);
              setShowFullForecast(true);
            } catch {
              /* permission denied / error – user can choose manually */
            }
          }}
          extended={extended}
          onToggleExtended={setExtended}
          snow={snow}
          onToggleSnow={setSnow}
          showFullForecast={showFullForecast}
          warnings={bandWarnings}
        />

        {appView ? (
          <LocalWarningDialog
            warnings={localWarnings}
            open={warningsOpen}
            onOpenChange={setWarningsOpen}
            placeName={location?.name ?? null}
          />
        ) : (
          <WarningStrip warnings={localWarnings} />
        )}



        {!location &&
          (compact ? (
            <div className="flex items-center justify-center gap-2 rounded-md bg-[var(--accent-soft)] px-3 py-2 text-center text-xs font-semibold text-zinc-800">
              <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>Ort eingeben oder „Ortung" verwenden</span>
            </div>
          ) : (
            <div className="flex items-center justify-center gap-2 rounded-md bg-[var(--accent-soft)] px-4 py-2.5 text-center text-sm font-semibold text-zinc-900">
              <MapPin className="h-4 w-4 shrink-0 text-zinc-700" aria-hidden />
              <span>Ort eingeben oder „Ortung" verwenden</span>
            </div>
          ))}

        {location && forecast.isLoading && <SkeletonWidget />}
        {location && forecast.isError && (
          <div className="p-6 bg-zinc-50 border border-zinc-200 rounded-sm text-sm text-zinc-600">
            Wetterdaten konnten nicht geladen werden. Bitte später erneut
            versuchen.
          </div>
        )}

        {forecast.data && (
          <>
            <DayStrip
              appView={appView}
              forecast={forecast.data}
              days={days}
              selectedIdx={selectedDayIdx}
              onSelect={(i) => {
                setSelectedDayIdx(i);
                setPanelTarget((p) => ({ idx: i, tick: p.tick + 1 }));
                // In der kompakten Startansicht öffnet die Tageswahl direkt
                // die vollständige Prognose des gewählten Tags.
                if (!showFullForecast) setShowFullForecast(true);
              }}
              extended={extended}
            />

            {!showFullForecast ? (
              <>
                <CompactHourlyStrip forecast={forecast.data} hourlyIndices={allHourly} measured={measured} live={liveHours} warnings={bandWarnings} onOpenWarnings={openWarnings} />
                <div className="flex justify-center pt-1">
                  <Button type="button" onClick={() => setShowFullForecast(true)}>
                    Ganze Prognose anzeigen
                    <ChevronDown aria-hidden />
                  </Button>
                </div>
              </>
            ) : (
              <>
                {appView ? (
                  <LocalDaySummary
                    forecast={forecast.data}
                    dayIdx={days[selectedDayIdx]?.idx ?? 0}
                    windArrow={<>
                      <WindArrow deg={forecast.data.daily.winddirection_10m_dominant?.[days[selectedDayIdx]?.idx ?? 0] ?? 0} size="md" />
                      <span className="font-normal text-muted-foreground">{windDirectionLabel(forecast.data.daily.winddirection_10m_dominant?.[days[selectedDayIdx]?.idx ?? 0] ?? 0)}</span>
                    </>}
                  />
                ) : (
                  <DaySummaryBar
                    forecast={forecast.data}
                    selectedDayIdx={days[selectedDayIdx]?.idx ?? 0}
                  />
                )}

                <DetailPanel
                  appView={appView}
                  forecast={forecast.data}
                  measured={measured} live={liveHours}
                  hourlyIndices={allHourly}
                  days={days}
                  selectedDayIdx={selectedDayIdx}
                  onVisibleDayChange={setSelectedDayIdx}
                  targetDayIdx={panelTarget.idx}
                  targetTick={panelTarget.tick}
                  now={now}
                  extended={extended}
                  snow={snow}
                  warnings={bandWarnings}
                  onOpenWarnings={openWarnings}
                />

                {canCollapseToCompact && (
                  <div className="flex justify-center pt-1">
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setShowFullForecast(false)}
                    >
                      <ChevronUp aria-hidden />
                      Kompakte Übersicht
                    </Button>
                  </div>
                )}
              </>
            )}
            <DataStamp updatedAt={forecast.dataUpdatedAt} />
          </>
        )}
      </div>
    </div>
  );
}

/* ---------------- Warnungen ---------------- */

function WarningStrip({
  warnings,
  compact = false,
}: {
  warnings: WarningDTO[];
  compact?: boolean;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  if (!warnings.length) return null;
  if (compact) {
    return (
      <div className="mb-2 flex flex-wrap items-center gap-1.5 px-1">
        {warnings.map((w) => (
          <WarningBadge key={w.id} warning={w} size="sm" />
        ))}
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {warnings.map((w) => {
        const open = openId === w.id;
        return (
          <div key={w.id} className="rounded-md border border-zinc-200 bg-white shadow-sm">
            <button
              type="button"
              onClick={() => setOpenId(open ? null : w.id)}
              className="flex w-full items-center gap-3 px-3 py-2 text-left"
            >
              <WarningBadge warning={w} />
              <span className="text-xs font-semibold text-zinc-600">
                {formatRange(w.validFrom, w.validTo)}
              </span>
              <span className="ml-auto text-xs text-zinc-500" aria-hidden>
                {open ? "▲" : "▼"}
              </span>
            </button>
            {open && (
              <div className="space-y-1 border-t border-zinc-100 px-3 py-2 text-sm text-zinc-700">
                {w.description && <p>{w.description}</p>}
                {w.impact && <p className="text-zinc-600">{w.impact}</p>}
                <a href="/karten/warnungen" className="inline-block pt-1 text-xs font-semibold text-accent">
                  Zur Warnkarte
                </a>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ---------------- DataStamp ---------------- */


function DataStamp({ updatedAt }: { updatedAt: number }) {
  if (!updatedAt) return null;
  const fmt = new Intl.DateTimeFormat("de-CH", {
    timeZone: "Europe/Zurich", hour: "2-digit", minute: "2-digit",
  }).format(new Date(updatedAt));
  return <SourceFooter updated={fmt} data="MeteoSchweiz, DWD" />;
}

/* ---------------- Header ---------------- */

function Header({
  locationName,
  locationCoords,
  hideSearch,
  appView,
  onSelectLocation,
  onGeolocate,
  extended,
  onToggleExtended,
  snow,
  onToggleSnow,
  showFullForecast,
  warnings,
}: {
  warnings: WarningDTO[];
  locationName: string | null;
  locationCoords: { name: string; latitude: number; longitude: number } | null;
  hideSearch: boolean;
  appView: boolean;
  onSelectLocation: (loc: GeoLocation) => void;
  onGeolocate: () => void;
  extended: boolean;
  onToggleExtended: (v: boolean) => void;
  snow: boolean;
  onToggleSnow: (v: boolean) => void;
  showFullForecast: boolean;
}) {
  const { toggle: toggleFavorite, isFavorite, persistent } = useFavoritePlaces();
  const favorite = locationCoords ? isFavorite(locationCoords) : false;
  return (
    <header className="flex flex-col @[640px]:flex-row @[640px]:items-end justify-between gap-4 @[640px]:gap-6 pb-4 border-b border-zinc-200">
      <div className="space-y-2 w-full @[640px]:max-w-[56ch]">
        {(!appView || !locationName) && <div className="flex items-center gap-2">
          {!hideSearch && (
            <div className="relative flex-1 max-w-sm">
              <LocationSearch
                variant="inline"
                onSelect={onSelectLocation}
                placeholder="Ort, PLZ suchen"
              />
            </div>
          )}
          <button
            type="button"
            onClick={onGeolocate}
            title="Aktueller Standort"
            className="h-10 px-3 flex items-center gap-1.5 bg-accent text-accent-foreground text-sm font-semibold rounded-md transition-colors hover:bg-[var(--accent-strong)]"
          >
            <span className="shrink-0 opacity-90" aria-hidden>
              ⌖
            </span>
            <span className="hidden sm:inline">Ortung</span>
          </button>
        </div>}
        {locationName && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-2.5 py-0.5 text-base font-semibold text-accent-foreground shadow-sm">
              <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
              {locationName}
            </span>
            {locationCoords && (
              <button
                type="button"
                onClick={() => toggleFavorite(locationCoords)}
                aria-pressed={favorite}
                title={favorite ? "Favorit entfernen" : "Als Favorit speichern"}
                aria-label={
                  favorite
                    ? `${locationName} aus Favoriten entfernen`
                    : `${locationName} als Favorit speichern`
                }
                className="flex h-7 w-7 items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-500 shadow-sm transition-colors hover:border-accent/50 hover:text-accent"
              >
                <Star
                  className={`h-4 w-4 ${favorite ? "fill-accent text-accent" : ""}`}
                  aria-hidden
                />
              </button>
            )}
            <LocalWarningButton warnings={warnings} />
          </div>
        )}
        {locationName && !persistent && (
          <p className="text-xs text-zinc-500">
            In diesem Fenster nicht dauerhaft speicherbar —{" "}
            <a
              href={`${SITE_URL}/karten/lokal`}
              target="_blank"
              rel="noopener"
              className="font-semibold text-accent underline"
            >
              Karte in eigenem Tab öffnen
            </a>
          </p>
        )}
      </div>


      {showFullForecast && (
        <div className="flex flex-wrap items-center gap-4 self-start @[640px]:self-auto">
          <label className="flex items-center gap-2 cursor-pointer" title="Sonnenschein">
            <Switch
              checked={extended}
              onCheckedChange={onToggleExtended}
              aria-label="Sonnenschein"
            />
            <Sun className="w-5 h-5 text-zinc-900" aria-hidden />
          </label>
          <label className="flex items-center gap-2 cursor-pointer" title="Schnee">
            <Switch
              checked={snow}
              onCheckedChange={onToggleSnow}
              aria-label="Schnee"
            />
            <Snowflake className="w-5 h-5 text-zinc-900" aria-hidden />
          </label>
        </div>
      )}
    </header>
  );
}

/* ---------------- Kompakte Stundenübersicht ---------------- */

function CompactHourlyStrip({
  forecast,
  hourlyIndices,
  measured,
  live,
  warnings,
  onOpenWarnings,
}: {
  forecast: import("@/lib/weather").ForecastResponse;
  hourlyIndices: { idx: number; cadence: "1h" | "3h" }[];
  measured: MeasuredHours;
  live: LiveHours;
  warnings: WarningDTO[];
  onOpenWarnings: () => void;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const h = forecast.hourly;
  const slots = hourlyIndices.slice(0, 8);
  if (!slots.length) return null;
  const bandSlots = slots.map(({ idx }) => {
    const startMs = new Date(h.time[idx]).getTime();
    return { startMs, endMs: startMs + 3600_000, className: "min-w-[76px] flex-1" };
  });

  return (
    <section className="overflow-hidden rounded-md border border-zinc-200 bg-zinc-50">
      <div className="border-b border-zinc-200 px-3 py-2 text-sm font-bold text-zinc-900">
        Nächste Stunden
      </div>
      <div className="relative overflow-hidden">
        <div
          ref={scrollerRef}
          tabIndex={0}
          role="region"
          aria-label="Nächste Stunden, mit den Pfeiltasten seitlich verschiebbar"
          className="touch-pan-x overflow-x-auto overscroll-x-contain overscroll-y-none no-scrollbar"
        >
          <div className="inline-flex min-w-full flex-col">
          <WarningBands warnings={warnings} slots={bandSlots} growMinPx={76} onOpen={onOpenWarnings} />
          <div className="flex">
          {slots.map(({ idx }) => {
            const liveHour = live.get(idx);
            const fitted = measured.get(idx);
            const fit = liveHour ? undefined : fitted;
            // Vom Radar oder der Himmelsmessung berichtigte Stunden zeichnen nur ihren Code: die Modellmenge würde den Regen zurückholen.
            const plain = liveHour?.plain === true;
            const precipitation = h.precipitation?.[idx] ?? 0;
            const code = liveHour?.code ?? h.weathercode[idx] ?? 0;
            const mchCode = liveHour ? undefined : fit?.mchCode ?? h.weathercode_mch?.[idx];
            const margin = freezingMarginAt(forecast, idx);
            const wmoIsWet =
              (code >= 51 && code <= 67) || (code >= 71 && code <= 86) || code >= 95;
            const mchIsWet = isMchWet(mchCode);
            const prob = h.precipitation_probability?.[idx] ?? 0;
            const statusText = liveHour?.source === "radar"
              ? wmoIsWet ? "laut Radar" : "trocken"
              : precipitation > 0
                ? `${precipitation.toFixed(1)} mm`
                : wmoIsWet || mchIsWet
                  ? prob > 0
                    ? `${Math.round(prob)} %`
                    : "leicht"
                  : "trocken";
            return (
              <div
                key={h.time[idx]}
                className="flex min-w-[76px] flex-1 flex-col items-center gap-1 border-r border-zinc-200 px-2 py-2.5 text-center last:border-r-0"
              >
                <span className="text-xs font-semibold text-zinc-600">
                  {formatTimeHHMM(h.time[idx])}
                </span>
                <span className="text-zinc-900 [&_svg]:h-9 [&_svg]:w-9">
                  <WeatherIcon
                    code={code}
                    mchCode={mchCode}
                    isDay={isDayAtIso(h.time[idx], forecast.daily)}
                    size={40}
                    {...(!fit?.phase ? { temp: fitted?.temp ?? h.temperature_2m[idx] } : {})}
                    {...(margin !== undefined ? { freezingMargin: margin } : {})}
                    {...(plain ? {} : { precip: precipitation })}
                  />
                </span>

                <span className="text-base font-bold tabular-nums text-zinc-900">
                  {forecastTemperature(fitted?.temp ?? h.temperature_2m[idx])}
                </span>
                <span className="text-[11px] font-semibold tabular-nums text-zinc-600">
                  {statusText}
                </span>
              </div>
            );
          })}
          </div>
          </div>
        </div>
        <ScrollEdgeShadows scrollRef={scrollerRef} />
      </div>
    </section>
  );
}

/* ---------------- 5-Day Strip (7-day forecast, 5 visible, auto-roll) ---------------- */

function DayStrip({
  forecast,
  days,
  selectedIdx,
  onSelect,
  extended,
  appView = false,
}: {
  forecast: import("@/lib/weather").ForecastResponse;
  days: { iso: string; date: Date; idx: number }[];
  selectedIdx: number;
  onSelect: (i: number) => void;
  extended: boolean;
  appView?: boolean;
}) {
  const d = forecast.daily;
  const scrollerRef = useRef<HTMLDivElement>(null);
  const tileRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const h = forecast.hourly;

  // Scrollt die gewählte Tageskachel ins Bild, wenn sie (z. B. nach dem
  // Scrollen der Stundenprognose auf einen neuen Tag) nicht vollständig
  // sichtbar ist. Bereits sichtbare Kacheln lösen keinen Scroll aus.
  useEffect(() => {
    const scroller = scrollerRef.current;
    const tile = tileRefs.current.get(selectedIdx);
    if (!scroller || !tile) return;
    const left = tile.offsetLeft - scroller.offsetLeft;
    const right = left + tile.offsetWidth;
    const viewLeft = scroller.scrollLeft;
    const viewRight = viewLeft + scroller.clientWidth;
    if (left >= viewLeft && right <= viewRight) return;
    if (appView) {
      scroller.scrollTo({ left: left < viewLeft ? left : right - scroller.clientWidth, behavior: "smooth" });
    } else {
      tile.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "smooth" });
    }
  }, [selectedIdx, appView]);
  if (appView) return <LocalForecastDays forecast={forecast} days={days} selectedIdx={selectedIdx} onSelect={onSelect} />;
  return (
    <div className="space-y-2">
      <div className="relative overflow-hidden rounded-md">
        <div
          ref={scrollerRef}
          role={appView ? "group" : undefined}
          aria-label={appView ? "Prognosetag" : undefined}
          className={appView ? "flex gap-1.5 overflow-x-auto overscroll-x-contain snap-x snap-mandatory no-scrollbar pb-1" : "flex gap-px bg-zinc-200 border border-zinc-200 rounded-md overflow-x-auto touch-pan-x overscroll-x-contain snap-x snap-mandatory no-scrollbar"}
        >
          {days.map((day, i) => {
          const selected = i === selectedIdx;
          const di = day.idx;
          const prob = d.precipitation_probability_max?.[di] ?? 0;
          const probLabel = prob === 0 ? "0 %" : prob < 5 ? "<5 %" : `${prob} %`;
          return (
            <button
              key={day.iso}
              type="button"
              ref={(el) => {
                if (el) tileRefs.current.set(i, el);
                else tileRefs.current.delete(i);
              }}
              onClick={() => onSelect(i)}
              className={`relative text-left p-2.5 @[640px]:p-3.5 space-y-1.5 snap-start shrink-0 basis-[70%] @[420px]:basis-[45%] @[640px]:basis-[calc(100%/4-1px)] @[820px]:basis-[calc(100%/5-1px)] @[1000px]:basis-[calc(100%/7-1px)] transition-colors ${
                selected
                  ? "bg-[var(--accent-soft)]"
                  : "bg-zinc-50 hover:bg-zinc-100"
              }`}
            >
              {selected && (
                <div className="absolute top-0 left-0 right-0 h-1 bg-accent" />
              )}
              <div className="flex flex-col items-center text-center">
                <span
                  className={`text-base @[640px]:text-lg font-bold font-[family-name:var(--font-display)] ${
                  selected ? "text-accent" : "text-zinc-900"
                }`}
                >
                  {i === 0 ? "Heute" : i === 1 ? "Morgen" : weekdayLong(day.date)}
                </span>
                <span className="text-xs @[640px]:text-sm text-zinc-700 font-semibold">
                  {formatDateShort(day.date)}
                </span>
              </div>
              <div
                className="py-0.5 select-none text-zinc-900 flex justify-center [&_svg]:h-12 [&_svg]:w-12 @[640px]:[&_svg]:h-14 @[640px]:[&_svg]:w-14"
                aria-label={weatherLabel(d.weathercode[di])}
                title={weatherLabel(d.weathercode[di])}
              >
                <WeatherIcon
                  code={d.weathercode[di]}
                  size={64}
                  scope="daily"
                  precip={d.precipitation_sum[di]}
                  precipProb={d.precipitation_probability_max?.[di]}
                  precipHours={d.precipitation_hours?.[di]}
                  thunderHours={d.thunderstorm_hours?.[di]}
                  isSnow={(d.snowfall_sum?.[di] ?? 0) > 0.1}
                  temp={d.temperature_2m_max?.[di]}

                  sunshineRatio={(d.sunshine_duration?.[di] ?? 0) / (15 * 3600)}
                  cloudLow={d.cloud_cover_low_mean?.[di]}
                  cloudMid={d.cloud_cover_mid_mean?.[di]}
                  cloudHigh={d.cloud_cover_high_mean?.[di]}
                />
              </div>
              <div className="flex items-baseline justify-center gap-1.5 tabular-nums font-[family-name:var(--font-display)]">
                <span className="text-base @[640px]:text-lg font-semibold text-zinc-700">
                  {Number.isFinite(d.temperature_2m_min[di]) ? `${Math.round(d.temperature_2m_min[di])}°` : "–"}
                </span>
                <span className="text-zinc-400 font-normal">|</span>
                <span className="text-lg @[640px]:text-xl @[1100px]:text-2xl font-bold text-zinc-900">
                  {Number.isFinite(d.temperature_2m_max[di]) ? `${Math.round(d.temperature_2m_max[di])}°` : "–"}
                </span>
              </div>
              <div className="pt-1 border-t border-zinc-200/70 space-y-0.5">
                <div className="flex items-baseline justify-between tabular-nums">
                  <span className="text-sm @[640px]:text-base font-bold text-zinc-900">
                    {Number.isFinite(d.precipitation_sum[di]) ? `${d.precipitation_sum[di].toFixed(1)} mm` : "– mm"}
                  </span>
                  <span className="text-xs @[640px]:text-sm font-semibold text-zinc-700">{probLabel}</span>
                </div>
                <DayRainSparkline hourly={h} dayIso={day.iso} />
              </div>
            </button>
          );
          })}
        </div>
        <ScrollEdgeShadows scrollRef={scrollerRef} className="rounded-md" />
      </div>
    </div>
  );
}

/* ---------------- Per-day rain sparkline ---------------- */

function DayRainSparkline({
  hourly,
  dayIso,
}: {
  hourly: import("@/lib/weather").HourlyData;
  dayIso: string;
}) {
  // 8 vertikale Säulen à 3 Stunden (00–03, 03–06, …, 21–24).
  const buckets: { mm: number; prob: number }[] = Array.from({ length: 8 }, () => ({ mm: 0, prob: 0 }));
  for (let i = 0; i < hourly.time.length; i++) {
    const iso = hourly.time[i];
    if (iso.slice(0, 10) !== dayIso) continue;
    const hr = Number(iso.slice(11, 13));
    if (!Number.isFinite(hr) || hr < 0 || hr > 23) continue;
    const b = Math.floor(hr / 3);
    buckets[b].mm += hourly.precipitation?.[i] ?? 0;
    buckets[b].prob = Math.max(buckets[b].prob, hourly.precipitation_probability?.[i] ?? 0);
  }
  const maxMm = buckets.reduce((m, b) => Math.max(m, b.mm), 0);
  const scale = Math.max(2, maxMm * 1.1);
  return (
    <TooltipProvider delayDuration={150}>
      <div className="flex h-6 w-full items-end gap-px">
        {buckets.map((b, k) => {
          const hasMm = b.mm > 0;
          const mmHeight = hasMm ? Math.max(6, Math.min(100, (b.mm / scale) * 100)) : 0;
          const probVisible = b.prob >= 5;
          const probTop = probVisible ? Math.max(mmHeight, Math.min(100, b.prob)) : mmHeight;
          const probExtra = Math.max(0, probTop - mmHeight);
          const from = String(k * 3).padStart(2, "0");
          const to = String(k * 3 + 3).padStart(2, "0");
          return (
            <TapTooltip
              key={k}
              content={
                <>
                  <div className="font-semibold">{from}–{to} Uhr</div>
                  <div>{b.mm.toFixed(1)} mm · {b.prob}% Regenrisiko</div>
                </>
              }
            >
              <span
                className="flex-1 h-full flex flex-col justify-end bg-zinc-300/40 rounded-sm overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                {probExtra > 0 && (
                  <div
                    className="w-full bg-[var(--wx-rain)]"
                    style={{ height: `${probExtra}%`, opacity: 0.25 }}
                  />
                )}
                {hasMm && (
                  <div
                    className="w-full bg-[var(--wx-rain)] rounded-sm"
                    style={{ height: `${mmHeight}%`, minHeight: 2 }}
                  />
                )}
              </span>
            </TapTooltip>
          );
        })}
      </div>
    </TooltipProvider>
  );
}


/* ---------------- DaySummaryBar ---------------- */

function DaySummaryBar({
  forecast,
  selectedDayIdx,
}: {
  forecast: import("@/lib/weather").ForecastResponse;
  selectedDayIdx: number;
}) {
  const d = forecast.daily;
  const i = selectedDayIdx;
  if (i < 0 || i >= d.time.length) return null;
  const date = new Date(d.time[i] + "T12:00:00");
  const sunRaw = d.sunshine_duration?.[i];
  const sunH = sunRaw == null || !Number.isFinite(sunRaw) ? null : Math.round(sunRaw / 3600);
  const wind = Math.round(d.windspeed_10m_max?.[i] ?? 0);
  const rawGust = d.windgusts_10m_max?.[i] ?? 0;
  const gust = Math.round(rawGust > 0 ? rawGust : wind > 0 ? wind * 1.4 : 0);
  const mm = d.precipitation_sum?.[i];
  const prob = d.precipitation_probability_max?.[i] ?? 0;
  const probLabel = prob === 0 ? "0 %" : prob < 5 ? "<5 %" : `${prob} %`;
  const riseStr = formatTimeHHMM(d.sunrise?.[i] ?? "") || "–";
  const setStr = formatTimeHHMM(d.sunset?.[i] ?? "") || "–";
  return (
    <div data-local-summary className="rounded-md border border-accent/20 bg-[color-mix(in_oklab,var(--accent)_18%,white)] px-4 py-2.5 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm">
      <span className="font-bold text-zinc-900 font-[family-name:var(--font-display)]">
        {weekdayLong(date)} <span className="text-zinc-700 font-semibold">{formatDateShort(date)}</span>
      </span>
      <span className="inline-flex items-center gap-1.5 tabular-nums font-semibold text-zinc-900">
        <Droplet className="w-4 h-4 text-[var(--wx-rain)] fill-[var(--wx-rain)]" aria-label="Niederschlag" />
        {Number.isFinite(mm) ? `${mm.toFixed(1)} mm` : "– mm"}
        <span className="text-zinc-500">/</span>
        <span className="text-zinc-800">{probLabel}</span>
      </span>
      <span className="inline-flex items-center gap-1.5 tabular-nums font-semibold text-zinc-900">
        <Sun className="w-4 h-4 text-zinc-700" aria-label="Sonnenschein" />
        {sunH == null ? "–" : `${sunH} h`}
      </span>
      <span className="inline-flex items-center gap-1.5 tabular-nums font-semibold text-zinc-900">
        <WindsockIcon className="w-4 h-4 text-zinc-700" aria-label="Wind" />
        <WindArrow deg={d.winddirection_10m_dominant?.[i] ?? 0} size="md" />
        <span className="font-medium text-zinc-700">{wind}</span>
        <span className="text-zinc-500">|</span>
        <span className="font-bold">{gust}</span>
        <span className="font-medium text-zinc-700">km/h</span>
      </span>
      <span className="inline-flex items-center gap-1.5 tabular-nums font-semibold text-zinc-900">
        <Sunrise className="w-4 h-4 text-amber-700" aria-label="Sonnenaufgang" />
        {riseStr}
      </span>
      <span className="inline-flex items-center gap-1.5 tabular-nums font-semibold text-zinc-900">
        <Sunset className="w-4 h-4 text-amber-700" aria-label="Sonnenuntergang" />
        {setStr}
      </span>
    </div>
  );
}

/* ---------------- Detail Panel ---------------- */

function DetailPanel({
  appView = false,
  forecast,
  measured,
  live,
  hourlyIndices,
  days,
  selectedDayIdx,
  onVisibleDayChange,
  targetDayIdx,
  targetTick,
  now,
  extended,
  snow,
  warnings = NO_WARNINGS,
  onOpenWarnings,
}: {
  appView?: boolean;
  warnings?: WarningDTO[];
  onOpenWarnings?: () => void;
  forecast: import("@/lib/weather").ForecastResponse;
  measured: MeasuredHours;
  live: LiveHours;
  hourlyIndices: { idx: number; cadence: "1h" | "3h" }[];
  days: { iso: string; date: Date; idx: number }[];
  selectedDayIdx: number;
  onVisibleDayChange: (i: number) => void;
  targetDayIdx?: number;
  targetTick?: number;
  now: Date;
  extended: boolean;
  snow: boolean;
}) {
  const h = forecast.hourly;
  const dDaily = forecast.daily;
  const sunMap = useMemo(() => {
    const m = new Map<string, { rise?: number; set?: number; riseStr?: string; setStr?: string }>();
    const toDec = (iso: string): number | undefined => {
      if (!iso) return undefined;
      const dt = new Date(iso);
      if (Number.isNaN(dt.getTime())) return undefined;
      return dt.getHours() + dt.getMinutes() / 60;
    };
    dDaily.time.forEach((day, i) => {
      const rise = toDec(dDaily.sunrise[i]);
      const set = toDec(dDaily.sunset[i]);
      m.set(day, {
        rise,
        set,
        riseStr: formatTimeHHMM(dDaily.sunrise[i]),
        setStr: formatTimeHHMM(dDaily.sunset[i]),
      });
    });
    return m;
  }, [dDaily]);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const slotRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const userScrolling = useRef(false);
  const handledTargetTick = useRef(0);
  const visibleDayIdxRef = useRef(selectedDayIdx);
  useEffect(() => { visibleDayIdxRef.current = selectedDayIdx; }, [selectedDayIdx]);

  const selectedDay = days[selectedDayIdx];

  // Initial mount: scroll once to the current hour. Do NOT auto-scroll on
  // subsequent selectedDayIdx changes — the user navigates the strip and the
  // panel independently.
  const didInitialScroll = useRef(false);
  useEffect(() => {
    if (didInitialScroll.current) return;
    if (!hourlyIndices.length) return;
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const nowMs = now.getTime();
    // Find slot whose start is closest to (but <=) now.
    let targetIso: string | null = null;
    for (const s of hourlyIndices) {
      const iso = h.time[s.idx];
      if (new Date(iso).getTime() <= nowMs) targetIso = iso;
      else break;
    }
    if (!targetIso) targetIso = h.time[hourlyIndices[0].idx];
    const el = slotRefs.current.get(targetIso);
    if (!el) return;
    userScrolling.current = false;
    const left = appView
      ? hourlyContentLeft(el.getBoundingClientRect().left, scroller.getBoundingClientRect().left, scroller.scrollLeft)
      : el.offsetLeft - scroller.offsetLeft;
    scroller.scrollTo({ left, behavior: "auto" });
    didInitialScroll.current = true;
    const t = window.setTimeout(() => {
      userScrolling.current = true;
    }, 200);
    return () => window.clearTimeout(t);
  }, [hourlyIndices, h.time, now, appView]);

  // Explicit day-tile click → smooth scroll to first slot of target day.
  // Skipped on first render (targetTick === 0) so initial-mount logic owns it.
  useEffect(() => {
    if (!targetTick) return;
    if (appView && handledTargetTick.current === targetTick) return;
    if (targetDayIdx == null) return;
    const day = days[targetDayIdx];
    if (!day) return;
    const firstIso = hourlyIndices
      .map((s) => h.time[s.idx])
      .find((iso) => iso.slice(0, 10) === day.iso);
    if (!firstIso) return;
    const el = slotRefs.current.get(firstIso);
    const scroller = scrollerRef.current;
    if (!el || !scroller) return;
    handledTargetTick.current = targetTick;
    userScrolling.current = false;
    const left = appView
      ? hourlyContentLeft(el.getBoundingClientRect().left, scroller.getBoundingClientRect().left, scroller.scrollLeft)
      : el.offsetLeft - scroller.offsetLeft;
    scroller.scrollTo({ left, behavior: "smooth" });
    const t = window.setTimeout(() => {
      userScrolling.current = true;
    }, 700);
    return () => window.clearTimeout(t);
  }, [targetTick, targetDayIdx, days, hourlyIndices, h.time, appView]);

  // Track which day is currently visible on scroll and reflect it in the day strip.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    let animationFrame = 0;
    let cachedSlots: { iso: string; left: number }[] = [];
    let positionsDirty = true;
    const invalidatePositions = () => { positionsDirty = true; };
    const resizeObserver = new ResizeObserver(invalidatePositions);
    resizeObserver.observe(scroller);
    if (scroller.firstElementChild) resizeObserver.observe(scroller.firstElementChild);
    const markUser = () => {
      userScrolling.current = true;
    };
    const syncVisibleDay = () => {
      // Ignore scroll events from programmatic smooth-scrolling (tab click).
      if (!userScrolling.current) return;
      if (appView) {
        // Content coordinates stay fixed during native scrolling, including momentum.
        // Re-measure only after the content or viewport changes size.
        if (positionsDirty) {
          const viewportLeft = scroller.getBoundingClientRect().left;
          const scrollLeft = scroller.scrollLeft;
          cachedSlots = hourlyIndices.flatMap((s) => {
            const iso = h.time[s.idx];
            if (!iso) return [];
            const el = slotRefs.current.get(iso);
            return el ? [{ iso, left: hourlyContentLeft(el.getBoundingClientRect().left, viewportLeft, scrollLeft) }] : [];
          });
          positionsDirty = false;
        }
        const dayIdx = visibleHourlyDay(cachedSlots, days, scroller.scrollLeft);
        if (dayIdx >= 0 && dayIdx !== visibleDayIdxRef.current) {
          visibleDayIdxRef.current = dayIdx;
          onVisibleDayChange(dayIdx);
        }
        return;
      }
      const left = scroller.scrollLeft + 16;
      let visibleIso: string | null = null;
      for (const s of hourlyIndices) {
        const iso = h.time[s.idx];
        const el = slotRefs.current.get(iso);
        if (!el) continue;
        if (el.offsetLeft - scroller.offsetLeft <= left) {
          visibleIso = iso;
        } else {
          break;
        }
      }
      if (!visibleIso) return;
      const dateStr = visibleIso.slice(0, 10);
      const dayIdx = days.findIndex((d) => d.iso === dateStr);
      if (dayIdx >= 0 && dayIdx !== visibleDayIdxRef.current) {
        visibleDayIdxRef.current = dayIdx;
        onVisibleDayChange(dayIdx);
      }
    };
    // Follow midnight during momentum, but update React only when the date changes.
    const onScroll = () => {
      if (!appView) { syncVisibleDay(); return; }
      if (animationFrame) return;
      animationFrame = window.requestAnimationFrame(() => {
        animationFrame = 0;
        syncVisibleDay();
      });
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    scroller.addEventListener("wheel", markUser, { passive: true });
    scroller.addEventListener("touchstart", markUser, { passive: true });
    scroller.addEventListener("pointerdown", markUser, { passive: true });
    return () => {
      window.cancelAnimationFrame(animationFrame);
      resizeObserver.disconnect();
      scroller.removeEventListener("scroll", onScroll);
      scroller.removeEventListener("wheel", markUser);
      scroller.removeEventListener("touchstart", markUser);
      scroller.removeEventListener("pointerdown", markUser);
    };
  }, [hourlyIndices, h.time, days, onVisibleDayChange, appView]);

  // App view: one temperature curve across all hour columns, from the same values the columns show.
  const slotTemperature = (idx: number) => {
    return measured.get(idx)?.temp ?? h.temperature_2m[idx];
  };
  const hourCurve = useMemo(
    () => (appView
      ? buildHourCurve(hourlyIndices.map((s) => slotTemperature(s.idx)), hourlyIndices.map((s) => (s.cadence === "1h" ? 72 : 120)))
      : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [appView, hourlyIndices, measured, h.temperature_2m],
  );

  if (!selectedDay) return null;
  const nowMs = now.getTime();
  const slotWidthClass = (cadence: "1h" | "3h") =>
    appView ? (cadence === "1h" ? "w-[72px]" : "w-[120px]") : cadence === "1h"
      ? "w-[62px] @[640px]:w-[72px]"
      : "w-[108px] @[640px]:w-[124px]";

  return (
    <section data-local-hours data-local-chart-rows={appView ? 1 + (extended ? 1 : 0) + (snow ? 1 : 0) : undefined} style={{ "--local-chart-rows": 1 + (extended ? 1 : 0) + (snow ? 1 : 0) } as React.CSSProperties} className="bg-[var(--accent-soft)] rounded-md border border-accent/20 overflow-hidden">
      <div className="px-4 py-3 bg-[color-mix(in_oklab,var(--accent)_18%,white)] border-b border-accent/20 flex items-center justify-between gap-3 flex-wrap">
        <span className="text-base font-bold text-zinc-900 font-[family-name:var(--font-display)]">
          {appView
            ? `Stundenverlauf · ${weekdayLong(selectedDay.date)}`
            : selectedDayIdx === 0
            ? "Heute"
            : selectedDayIdx === 1
              ? "Morgen"
              : weekdayLong(selectedDay.date)}
        </span>
      </div>
      <div className="flex items-stretch">
        {/* Y-axes for charts */}
        {!appView && <div className="w-10 shrink-0 border-r border-zinc-200 bg-[color-mix(in_oklab,var(--accent)_10%,white)] flex flex-col justify-end">
          <div className="flex-1" />
          {/* Precipitation axis */}
          <div className="relative h-[48px] text-[10px] text-zinc-900 font-bold tabular-nums">
            {[5, 2.5, 0].map((v) => (
              <div
                key={v}
                className="absolute left-0 right-1 text-right leading-none"
                style={{
                  top: `${(1 - v / 5) * 100}%`,
                  transform:
                    v === 0
                      ? "translateY(-100%)"
                      : v === 5
                        ? "translateY(0)"
                        : "translateY(-50%)",
                }}
              >
                {v}
              </div>
            ))}
          </div>
          {extended && (
            <>
              <div className="relative h-[48px] text-[10px] text-zinc-900 font-bold tabular-nums border-t border-zinc-200">
                {[60, 30, 0].map((v) => (
                  <div
                    key={v}
                    className="absolute left-0 right-1 text-right leading-none"
                    style={{
                      top: `${(1 - v / 60) * 100}%`,
                      transform:
                        v === 0
                          ? "translateY(-100%)"
                          : v === 60
                            ? "translateY(0)"
                            : "translateY(-50%)",
                    }}
                  >
                    {v}
                  </div>
                ))}
              </div>
              <div className="flex h-[33px] items-center justify-end gap-1 pr-1 text-right text-[10px] font-bold leading-tight text-zinc-900">
                <Sun className="w-3.5 h-3.5" aria-label="Sonne" /> min/h
              </div>
            </>
          )}
          {snow && (
            <>
              <div className="relative h-[48px] text-[10px] text-zinc-900 font-bold tabular-nums border-t border-zinc-200">
                {[2, 1, 0].map((v) => (
                  <div
                    key={v}
                    className="absolute left-0 right-1 text-right leading-none"
                    style={{
                      top: `${(1 - v / 2) * 100}%`,
                      transform:
                        v === 0
                          ? "translateY(-100%)"
                          : v === 2
                            ? "translateY(0)"
                            : "translateY(-50%)",
                    }}
                  >
                    {v}
                  </div>
                ))}
              </div>
              <div className="flex h-[33px] items-center justify-end gap-1 pr-1 text-right text-[10px] font-bold leading-tight text-zinc-900">
                <Snowflake className="w-3.5 h-3.5" aria-label="Schnee" /> cm/3h
              </div>
            </>
          )}
        </div>}
        {/* Scroll area: slots on top, precipitation bars below */}
        <div className="relative min-w-0 flex-1 overflow-hidden">
          <div
            ref={scrollerRef}
            data-local-scroller={appView ? "" : undefined}
            tabIndex={0}
            role="region"
            aria-label="Stundenprognose, mit den Pfeiltasten seitlich verschiebbar"
            className="h-full touch-pan-x overflow-x-auto overscroll-x-contain overscroll-y-none no-scrollbar scroll-smooth snap-x"
          >
            <div className="inline-flex min-w-full flex-col">
            {onOpenWarnings && (
              <WarningBands
                warnings={warnings}
                onOpen={onOpenWarnings}
                className="bg-card"
                slots={hourlyIndices.map(({ idx, cadence }) => {
                  const startMs = new Date(h.time[idx]).getTime();
                  return {
                    startMs,
                    endMs: startMs + (cadence === "1h" ? 3600_000 : 3 * 3600_000),
                    className: slotWidthClass(cadence),
                    wide: cadence === "3h",
                  };
                })}
              />
            )}
            {/* Hour slots */}
            <div className="flex">
              {hourlyIndices.map((s, i) => {
                const { idx, cadence } = s;
                const liveHour = cadence === "1h" ? live.get(idx) : undefined;
                const fit = liveHour ? undefined : measured.get(idx);
                const temperature = slotTemperature(idx);
                const shownCode = liveHour?.code ?? h.weathercode?.[idx] ?? 0;
                const margin = freezingMarginAt(forecast, idx);
                // Herkunft einer Nebel-/Hochnebelstunde: Messung von jetzt, MeteoSchweiz-Symbol oder aus Modellfeldern abgeleitet.
                const fogSource: FogSource | null = !appView ? null : liveHour?.source === "live" ? "live" : fogKindOfWmo(shownCode) ? h.fog_origin?.[idx] ?? null : null;
                const hourLabel = liveHour?.label ?? fit?.label ?? weatherLabel(shownCode);
                const hourTitle = fogSource ? `${hourLabel} · ${FOG_SOURCE_TEXT[fogSource]}` : liveHour?.source === "lightning" ? `${hourLabel} · Blitze geortet (Blitzortung.org)` : liveHour?.source === "radar" ? `${hourLabel} · an den Radar-Nowcast angeglichen` : liveHour?.source === "sky" ? `${hourLabel} · an die gemessene Bewölkung angeglichen (Sonnenschein, Globalstrahlung, Webcam)` : hourLabel;
                const plain = liveHour?.plain === true;
                const iso = h.time[idx];
                const prev = i > 0 ? hourlyIndices[i - 1] : null;
                const prevIso = prev ? h.time[prev.idx] : null;
                const isDayStart =
                  !!prevIso && prevIso.slice(0, 10) !== iso.slice(0, 10);
                const isCadenceBreak =
                  !!prev && prev.cadence === "1h" && cadence === "3h";
                const t = new Date(iso);
                const slotMs = t.getTime();
                const slotDur = cadence === "1h" ? 3600_000 : 3 * 3600_000;
                const isCurrent = nowMs >= slotMs && nowMs < slotMs + slotDur;
                const wind = h.windspeed_10m?.[idx] ?? 0;
                const rawGust = h.windgusts_10m?.[idx] ?? 0;
                const gust =
                  rawGust > 0
                    ? rawGust
                    : wind > 0
                      ? Math.round(wind * 1.4)
                      : 0;
                return (
                  <div
                    key={iso}
                    data-local-hour
                    ref={(el) => {
                      if (el) slotRefs.current.set(iso, el);
                      else slotRefs.current.delete(iso);
                    }}
                    className={`relative flex-shrink-0 ${slotWidthClass(cadence)} p-2 @[640px]:p-4 space-y-2 @[640px]:space-y-3 snap-start ${
                      isCadenceBreak
                        ? "border-l-2 border-zinc-400"
                        : isDayStart
                          ? "border-l border-zinc-300"
                          : ""
                    } ${isCurrent ? "bg-[color-mix(in_oklab,var(--accent)_22%,white)]" : ""}`}
                  >
                    {isCadenceBreak && (
                      <div className="absolute -top-px left-0 right-0 -translate-y-full px-1 text-[9px] font-bold uppercase tracking-wider text-zinc-500 whitespace-nowrap">
                        3-h-Takt
                      </div>
                    )}
                    <div
                      data-local-hour-time
                      className={`flex h-5 items-center justify-center gap-1 whitespace-nowrap text-sm font-bold tabular-nums ${
                        isCurrent ? "text-accent" : "text-zinc-900"
                      }`}
                    >
                      {appView && isDayStart && (
                        <span className="text-[10px]" title={weekdayLong(t)}>{weekdayShort(t)}</span>
                      )}
                      {String(t.getHours()).padStart(2, "0")}:00
                    </div>
                    <div
                      data-local-hour-icon
                      className="flex h-16 items-center justify-center"
                      title={hourTitle}
                      role="img"
                      aria-label={hourTitle}
                      {...(fogSource ? { "data-fog-source": fogSource } : {})}
                    >
                      <WeatherIcon
                        code={shownCode}
                        {...(liveHour ? {} : { mchCode: fit?.mchCode ?? h.weathercode_mch?.[idx] })}
                        isDay={isDayAtIso(iso, forecast.daily)}
                        size={cadence === "1h" ? 48 : 64}
                        {...(plain ? {} : {
                          precip: h.precipitation?.[idx],
                          precipProb: h.precipitation_probability?.[idx],
                          isSnow: (h.snowfall?.[idx] ?? 0) > 0.05,
                          sunshineRatio: (h.sunshine_duration?.[idx] ?? 0) / (cadence === "1h" ? 3600 : 3 * 3600),
                          cloudLow: h.cloud_cover_low?.[idx],
                          cloudMid: h.cloud_cover_mid?.[idx],
                          cloudHigh: h.cloud_cover_high?.[idx],
                        })}
                        {...(!fit?.phase ? { temp: temperature } : {})}
                        {...(margin !== undefined ? { freezingMargin: margin } : {})}
                      />
                    </div>
                    {hourCurve ? (
                      <HourCurveCell
                        cell={hourCurve.cells[i]}
                        inset={isCadenceBreak ? 2 : isDayStart ? 1 : 0}
                        label={forecastTemperature(temperature)}
                      />
                    ) : (
                    <div data-local-hour-temp className="flex h-6 items-center justify-center text-lg font-bold tabular-nums text-zinc-900">
                      {typeof temperature === "number" && Number.isFinite(temperature)
                        ? forecastTemperature(temperature)
                        : "–"}
                    </div>
                    )}
                    <div data-local-hour-wind className="flex min-h-[2rem] items-center justify-center">
                      <div className="flex items-center gap-1.5 text-xs">
                        <WindArrow deg={h.winddirection_10m?.[idx] ?? 0} size="lg" />
                        <span className="tabular-nums">
                          <span className="font-medium text-zinc-700">
                            {Math.round(wind)}
                          </span>
                          <span className="text-zinc-700 font-medium">/</span>
                          <span className="font-bold text-zinc-900">
                            {Math.round(gust)}
                          </span>
                        </span>
                        {cadence === "3h" && (
                          <span className="text-zinc-800 font-semibold">
                            {windDirectionLabel(h.winddirection_10m?.[idx] ?? 0)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            {/* Precipitation bar chart: the app separates amount, range and probability. */}
            {appView ? (
              <AppPrecipitationChart
                hourly={h}
                hourlyIndices={hourlyIndices}
                slotWidthClass={slotWidthClass}
              />
            ) : (
              <>
            <div className="flex border-t border-zinc-200 bg-transparent">
              {hourlyIndices.map((s, i) => {
                const { idx, cadence } = s;
                const iso = h.time[idx];
                const prev = i > 0 ? hourlyIndices[i - 1] : null;
                const prevIso = prev ? h.time[prev.idx] : null;
                const isDayStart =
                  !prevIso || prevIso.slice(0, 10) !== iso.slice(0, 10);
                const isCadenceBreak =
                  !!prev && prev.cadence === "1h" && cadence === "3h";
                const startHour = Number(iso.slice(11, 13));
                const nHrs = cadence === "1h" ? 1 : 3;
                const perHour = Array.from({ length: nHrs }, (_, k) => {
                  const q10v = h.precipitation_q10?.[idx + k];
                  const q90v = h.precipitation_q90?.[idx + k];
                  return {
                    mm: h.precipitation[idx + k] ?? 0,
                    prob: h.precipitation_probability[idx + k] ?? 0,
                    q10: Number.isFinite(q10v) ? (q10v as number) : NaN,
                    q90: Number.isFinite(q90v) ? (q90v as number) : NaN,
                  };
                });
                return (
                  <div
                    key={iso}
                    className={`flex-shrink-0 ${slotWidthClass(cadence)} flex flex-col`}
                  >
                    <div className="relative h-[48px] w-full">
                      {[0, 2.5, 5].map((v) => (
                        <div
                          key={v}
                          className="absolute left-0 right-0 border-t border-zinc-200/80"
                          style={{ top: `${(1 - v / 5) * 100}%` }}
                        />
                      ))}
                      {(isCadenceBreak || (isDayStart && i > 0)) && (
                        <div className={`absolute top-0 bottom-0 left-0 ${isCadenceBreak ? "w-0.5 bg-zinc-400" : "w-px bg-zinc-300"}`} />
                      )}
                      <div className="absolute inset-0 flex items-end justify-around px-1">
                        <TooltipProvider delayDuration={150}>
                          {perHour.map(({ mm, prob, q10, q90 }, k) => {
                            const mmHeight = mm > 0 ? Math.min(100, (mm / 5) * 100) : 0;
                            const probVisible = prob >= 5;
                            const probTop = probVisible ? Math.max(mmHeight, Math.min(100, prob)) : mmHeight;
                            const probExtra = Math.max(0, probTop - mmHeight);
                            const hasBand = Number.isFinite(q10) && Number.isFinite(q90) && q90 > 0;
                            const q10H = hasBand ? Math.min(100, (Math.max(0, q10) / 5) * 100) : 0;
                            const q90H = hasBand ? Math.min(100, (q90 / 5) * 100) : 0;
                            const bandExtra = hasBand ? Math.max(0, q90H - q10H) : 0;
                            const widthCls = cadence === "1h" ? "w-3 @[640px]:w-3.5" : "w-2 @[640px]:w-2.5";
                            const hh = (startHour + k) % 24;
                            const hh2 = (hh + 1) % 24;
                            return (
                              <TapTooltip
                                key={k}
                                content={
                                  <>
                                    <div className="font-semibold">{String(hh).padStart(2, "0")}–{String(hh2).padStart(2, "0")} Uhr</div>
                                    <div>{mm.toFixed(1)} mm · {prob}% Regenrisiko</div>
                                    {hasBand && (
                                      <div className="text-zinc-600">10–90 %: {Math.max(0, q10).toFixed(1)}–{q90.toFixed(1)} mm</div>
                                    )}
                                  </>
                                }
                              >
                                <span
                                  className={`${widthCls} h-full flex flex-col justify-end rounded-sm overflow-hidden`}
                                >
                                  {probExtra > 0 && (
                                    <div
                                      className="w-full bg-[var(--wx-rain)]"
                                      style={{ height: `${probExtra}%`, opacity: 0.25 }}
                                    />
                                  )}
                                  {hasBand && bandExtra > 0 && (
                                    <div
                                      className="w-full bg-[var(--wx-rain)]"
                                      style={{ height: `${bandExtra}%`, opacity: 0.18 }}
                                    />
                                  )}
                                  {hasBand && q10H > 0 && (
                                    <div
                                      className="w-full bg-[var(--wx-rain)]"
                                      style={{ height: `${Math.max(0, q10H - mmHeight)}%`, opacity: 0.18 }}
                                    />
                                  )}
                                  {mm > 0 && (
                                    <div
                                      className="w-full bg-[var(--wx-rain)] rounded-sm"
                                      style={{ height: `${mmHeight}%`, minHeight: 2 }}
                                    />
                                  )}
                                </span>
                              </TapTooltip>
                            );
                          })}
                        </TooltipProvider>
                      </div>



                    </div>
                  </div>
                );
              })}
            </div>
              </>
            )}
            {/* Sunshine bar chart (extended only) */}
            {extended && (
              <div className="relative flex border-t border-zinc-200 bg-transparent">
                {appView && <div aria-hidden="true" className="local-hour-grid pointer-events-none absolute inset-x-0 top-0 h-[48px]" />}
                {hourlyIndices.map((s, i) => {
                  const { idx, cadence } = s;
                  const iso = h.time[idx];
                  const prev = i > 0 ? hourlyIndices[i - 1] : null;
                  const prevIso = prev ? h.time[prev.idx] : null;
                  const isDayStart =
                    !prevIso || prevIso.slice(0, 10) !== iso.slice(0, 10);
                  const isCadenceBreak =
                    !!prev && prev.cadence === "1h" && cadence === "3h";
                  const startHour = Number(iso.slice(11, 13));
                  const nHrs = cadence === "1h" ? 1 : 3;
                  const perHour = Array.from({ length: nHrs }, (_, k) =>
                    Math.round((h.sunshine_duration[idx + k] ?? 0) / 60)
                  );
                  const sun = sunMap.get(iso.slice(0, 10));
                  const slotEnd = startHour + nHrs;
                  const inSlot = (v: number | undefined) =>
                    v !== undefined && v >= startHour && v < slotEnd;
                  const riseInSlot = inSlot(sun?.rise);
                  const setInSlot = inSlot(sun?.set);
                  return (
                    <div
                      key={iso}
                      className={`flex-shrink-0 ${slotWidthClass(cadence)} flex flex-col`}
                    >
                      <div className="relative h-[48px] w-full">
                        {!appView && [0, 30, 60].map((v) => (
                          <div
                            key={v}
                            className="absolute left-0 right-0 border-t border-zinc-200/80"
                            style={{ top: `${(1 - v / 60) * 100}%` }}
                          />
                        ))}
                        {(isCadenceBreak || (isDayStart && i > 0)) && (
                          <div className={`absolute top-0 bottom-0 left-0 ${isCadenceBreak ? "w-0.5 bg-zinc-400" : "w-px bg-zinc-300"}`} />
                        )}
                        <div className="absolute inset-0 flex items-end justify-around px-1">
                          {perHour.map((m, k) => {
                            const pct = Math.min(m / 60, 1) * 100;
                            const hh = (startHour + k) % 24;
                            const hh2 = (hh + 1) % 24;
                            return (
                              <div
                                key={k}
                                className={`${cadence === "1h" ? "w-3 @[640px]:w-3.5" : "w-2 @[640px]:w-2.5"} rounded-t-sm bg-[var(--wx-sun)]`}
                                style={{ height: `${pct}%` }}
                                title={`${String(hh).padStart(2, "0")}–${String(hh2).padStart(2, "0")} Uhr · ${m} min Sonne`}
                              />
                            );
                          })}
                        </div>
                        {riseInSlot && sun?.rise !== undefined && (
                          <div
                            className="absolute top-0 bottom-0 w-px bg-amber-500/80 pointer-events-none"
                            style={{ left: `${((sun.rise - startHour) / nHrs) * 100}%` }}
                            title={`Sonnenaufgang ${sun.riseStr}`}
                          >
                            <div className="absolute -top-0.5 left-1 text-[9px] font-semibold text-amber-700 whitespace-nowrap leading-none">
                              ↑{sun.riseStr}
                            </div>
                          </div>
                        )}
                        {setInSlot && sun?.set !== undefined && (
                          <div
                            className="absolute top-0 bottom-0 w-px bg-amber-600/80 pointer-events-none"
                            style={{ left: `${((sun.set - startHour) / nHrs) * 100}%` }}
                            title={`Sonnenuntergang ${sun.setStr}`}
                          >
                            <div className="absolute -top-0.5 right-1 text-[9px] font-semibold text-amber-700 whitespace-nowrap leading-none">
                              ↓{sun.setStr}
                            </div>
                          </div>
                        )}
                      </div>
                      <div className="flex h-[33px] flex-col justify-center text-center text-[10px] leading-tight tabular-nums text-zinc-900">
                        <div className="font-bold flex justify-around px-1">
                          {perHour.map((m, k) => (
                            <span key={k} className={cadence === "1h" ? "w-full" : "w-1/3"}>
                              {m > 0 ? m : "–"}
                            </span>
                          ))}
                        </div>
                        <div className="text-zinc-700 font-semibold">min</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {/* Snowfall bar chart (snow only) */}
            {snow && (
              <div className="relative flex border-t border-zinc-200 bg-transparent">
                {appView && <div aria-hidden="true" className="local-hour-grid pointer-events-none absolute inset-x-0 top-0 h-[48px]" />}
                {hourlyIndices.map((s, i) => {
                  const { idx, cadence } = s;
                  const iso = h.time[idx];
                  const prev = i > 0 ? hourlyIndices[i - 1] : null;
                  const prevIso = prev ? h.time[prev.idx] : null;
                  const isDayStart =
                    !prevIso || prevIso.slice(0, 10) !== iso.slice(0, 10);
                  const isCadenceBreak =
                    !!prev && prev.cadence === "1h" && cadence === "3h";
                  const nHrs = cadence === "1h" ? 1 : 3;
                  let cm = 0;
                  for (let k = 0; k < nHrs; k++) cm += h.snowfall[idx + k] ?? 0;
                  const pct = Math.min(cm / 2, 1) * 100;
                  return (
                    <div
                      key={iso}
                      className={`flex-shrink-0 ${slotWidthClass(cadence)} flex flex-col`}
                    >
                      <div className="relative h-[48px] w-full">
                        {!appView && [0, 1, 2].map((v) => (
                          <div
                            key={v}
                            className="absolute left-0 right-0 border-t border-zinc-200/80"
                            style={{ top: `${(1 - v / 2) * 100}%` }}
                          />
                        ))}
                        {(isCadenceBreak || (isDayStart && i > 0)) && (
                          <div className={`absolute top-0 bottom-0 left-0 ${isCadenceBreak ? "w-0.5 bg-zinc-400" : "w-px bg-zinc-300"}`} />
                        )}
                        <div
                          className="absolute bottom-0 left-1/2 -translate-x-1/2 w-2.5 @[640px]:w-3 rounded-t-sm bg-[var(--wx-snow-bar)] border border-sky-300"
                          style={{ height: `${pct}%` }}
                          title={`${cm.toFixed(1)} cm Neuschnee`}
                        />
                      </div>
                      <div className="flex h-[33px] flex-col justify-center text-center text-[10px] leading-tight tabular-nums text-zinc-900">
                        <div className="font-bold">
                          {cm > 0 ? cm.toFixed(1) : "–"}
                        </div>
                        <div className="text-zinc-700 font-semibold">cm</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            </div>
          </div>
          <ScrollEdgeShadows scrollRef={scrollerRef} />
          {appView && (
            <div data-inline-chart-scales className="pointer-events-none absolute inset-y-0 left-0 z-10 flex flex-col justify-end">
              <InlineChartScale values={[5, 2.5, 0]} unit="mm" />
              {extended && <>
                <div className="border-t border-border"><InlineChartScale values={[60, 30, 0]} unit="min" /></div>
                <div className="h-[33px]" />
              </>}
              {snow && <>
                <div className="border-t border-border"><InlineChartScale values={[2, 1, 0]} unit="cm" /></div>
                <div className="h-[33px]" />
              </>}
            </div>
          )}
        </div>
      </div>
      {appView ? (
        <div data-local-legend className="flex items-center gap-3 border-t border-border text-[11px] text-muted-foreground">
          <TooltipProvider delayDuration={150}>
          <TapTooltip content={<><div>Balken: Niederschlagsmenge in mm, Farbe nach Stärke · %: Niederschlagswahrscheinlichkeit</div><div>Feiner Rahmen: 10–90-%-Bereich der MeteoSchweiz-Prognose.</div></>}>
            <Button type="button" variant="ghost" aria-label="Niederschlagslegende" className="h-6 gap-1.5 rounded-sm px-1 text-[11px] font-normal text-muted-foreground">
              <Droplet className="size-3 text-[var(--wx-rain)]" /> mm · % · Spanne
            </Button>
          </TapTooltip>
          </TooltipProvider>
          <span className="inline-flex items-center gap-1"><WindsockIcon className="size-3" aria-label="Wind und Böen" /> km/h</span>
          {extended && <span className="inline-flex items-center gap-1"><Sun className="size-3 text-[var(--wx-sun)]" aria-label="Sonnenschein" /> min/h</span>}
          {snow && <span className="inline-flex items-center gap-1"><Snowflake className="size-3" aria-label="Neuschnee" /> cm</span>}
        </div>
      ) : <div className="px-4 py-2 border-t border-zinc-200 bg-[color-mix(in_oklab,var(--accent)_10%,white)] text-[11px] text-zinc-800 font-bold flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="inline-flex items-center gap-1.5"><Droplet className="w-3.5 h-3.5 text-[var(--wx-rain)] fill-[var(--wx-rain)]" aria-label="Regen" /> mm (sicher) · % (Risiko)</span>
        <span className="inline-flex items-center gap-1.5"><span className="inline-block w-2.5 h-3 rounded-sm bg-[var(--wx-rain)] align-middle" style={{ opacity: 0.18 }} /> 10–90 % Bereich (MCH)</span>
        <span className="inline-flex items-center gap-1.5"><WindsockIcon className="w-3.5 h-3.5" aria-label="Wind" /> km/h (Wind / Böen)</span>
        {extended && (
          <span className="inline-flex items-center gap-1.5"><span className="inline-block w-2 h-2 rounded-sm bg-[var(--wx-sun)] align-middle" /><Sun className="w-3.5 h-3.5" aria-label="Sonne" /> min/h · <Sunrise className="w-3.5 h-3.5 text-amber-700" aria-label="Sonnenaufgang" /> · <Sunset className="w-3.5 h-3.5 text-amber-700" aria-label="Sonnenuntergang" /></span>
        )}
        {snow && (
          <span className="inline-flex items-center gap-1.5"><span className="inline-block w-2 h-2 rounded-sm bg-[var(--wx-snow-bar)] border border-sky-300 align-middle" /><Snowflake className="w-3.5 h-3.5" aria-label="Neuschnee" /> cm</span>
        )}
      </div>}
    </section>
  );
}

type AppHourlySlot = { idx: number; cadence: "1h" | "3h" };

const PRECIPITATION_TONE_COLORS = {
  weak: "var(--wx-precip-weak)",
  moderate: "var(--wx-precip-moderate)",
  strong: "var(--wx-precip-strong)",
} as const;

/** App-only chart: amount, uncertainty and probability never add up visually. */
function AppPrecipitationChart({
  hourly,
  hourlyIndices,
  slotWidthClass,
}: {
  hourly: import("@/lib/weather").ForecastResponse["hourly"];
  hourlyIndices: AppHourlySlot[];
  slotWidthClass: (cadence: "1h" | "3h") => string;
}) {
  return (
    <div data-testid="local-precipitation-chart" className="relative flex border-t border-zinc-200 bg-transparent">
      <div aria-hidden="true" className="local-hour-grid pointer-events-none absolute inset-x-0 top-5 h-[48px]" />
      <TooltipProvider delayDuration={150}>
      {hourlyIndices.map((slot, i) => {
        const { idx, cadence } = slot;
        const iso = hourly.time[idx] ?? "";
        const prev = i > 0 ? hourlyIndices[i - 1] : null;
        const prevIso = prev ? hourly.time[prev.idx] : null;
        const isDayStart = !prevIso || prevIso.slice(0, 10) !== iso.slice(0, 10);
        const isCadenceBreak = !!prev && prev.cadence === "1h" && cadence === "3h";
        const startHour = Number(iso.slice(11, 13));
        const nHrs = cadence === "1h" ? 1 : 3;
        const perHour = Array.from({ length: nHrs }, (_, k) => ({
          mm: hourly.precipitation[idx + k] ?? 0,
          prob: hourly.precipitation_probability[idx + k] ?? 0,
          q10: hourly.precipitation_q10?.[idx + k],
          q90: hourly.precipitation_q90?.[idx + k],
        }));

        return (
          <div key={iso} data-testid={`local-precipitation-slot-${iso}`} className={`shrink-0 ${slotWidthClass(cadence)} flex flex-col`}>
            <div className="flex h-5 items-center justify-around px-1 text-[10px] font-semibold leading-none tabular-nums text-zinc-700">
              {perHour.map(({ prob }, k) => (
                <span key={k} className={cadence === "1h" ? "w-full text-center" : "w-1/3 text-center"}>
                  {precipitationProbabilityLabel(prob)}
                </span>
              ))}
            </div>
            <div className="relative h-[48px] w-full">
              {(isCadenceBreak || (isDayStart && i > 0)) && (
                <div className={`absolute top-0 bottom-0 left-0 ${isCadenceBreak ? "w-0.5 bg-zinc-400" : "w-px bg-zinc-300"}`} />
              )}
              <div className="absolute inset-0 flex items-end justify-around px-1">
                  {perHour.map(({ mm, prob, q10, q90 }, k) => {
                    const geometry = precipitationBarGeometry(mm, q10, q90);
                    const hasBand = geometry.rangeBottomPct !== null && geometry.rangeHeightPct !== null;
                    const widthCls = cadence === "1h" ? "w-3 @[640px]:w-3.5" : "w-2 @[640px]:w-2.5";
                    const hh = (startHour + k) % 24;
                    const hh2 = (hh + 1) % 24;
                    const timeLabel = `${String(hh).padStart(2, "0")}–${String(hh2).padStart(2, "0")} Uhr`;
                    const mmText = Number.isFinite(mm) ? mm.toFixed(1) : "–";
                    const probText = precipitationProbabilityLabel(prob);
                    const rangeText = hasBand && typeof q10 === "number" && Number.isFinite(q10) && typeof q90 === "number" && Number.isFinite(q90)
                      ? `10–90 %: ${Math.max(0, q10).toFixed(1)}–${Math.max(0, q90).toFixed(1)} mm`
                      : null;

                    return (
                      <TapTooltip
                        key={k}
                        content={
                          <>
                            <div className="font-semibold">{timeLabel}</div>
                            <div>{mmText} mm · {probText} Niederschlagswahrscheinlichkeit</div>
                            {rangeText && <div className="text-zinc-600">{rangeText}</div>}
                          </>
                        }
                      >
                        <button
                          type="button"
                          className={`${widthCls} relative block h-full shrink-0 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring`}
                          aria-label={`${timeLabel}: ${mmText} mm, ${probText} Niederschlagswahrscheinlichkeit${rangeText ? `, ${rangeText}` : ""}`}
                        >
                          {hasBand && (
                            <span
                              data-precipitation-range
                              aria-hidden="true"
                              className="absolute inset-x-0 rounded-[2px] border bg-transparent"
                              style={{
                                bottom: `${geometry.rangeBottomPct}%`,
                                height: `${geometry.rangeHeightPct}%`,
                                borderColor: "color-mix(in srgb, var(--foreground) 38%, transparent)",
                              }}
                            />
                          )}
                          {Number.isFinite(mm) && mm > 0 && (
                            <span
                              data-precipitation-amount
                              data-tone={geometry.tone}
                              aria-hidden="true"
                              className="absolute inset-x-0 bottom-0 rounded-t-[2px]"
                              style={{
                                height: `${geometry.amountHeightPct}%`,
                                minHeight: 2,
                                backgroundColor: PRECIPITATION_TONE_COLORS[geometry.tone],
                              }}
                            />
                          )}
                        </button>
                      </TapTooltip>
                    );
                  })}
              </div>
            </div>
          </div>
        );
      })}
      </TooltipProvider>
    </div>
  );
}

/* ---------------- Helpers ---------------- */

function WindArrow({ deg, size = "md" }: { deg: number; size?: "sm" | "md" | "lg" }) {
  // Meteorological wind direction = where wind comes FROM.
  // Arrow points in the direction the wind is blowing TO, so rotate by deg+180.
  const sizeClass =
    size === "lg" ? "text-lg w-5" : size === "sm" ? "text-sm w-4" : "text-base w-4";
  return (
    <span
      className={`inline-flex items-center justify-center font-bold text-zinc-700 ${sizeClass}`}
      style={{
        transform: `rotate(${deg + 180}deg)`,
        transformOrigin: "center",
        lineHeight: 1,
      }}
      aria-hidden
    >
      ↑
    </span>
  );
}

function SkeletonWidget() {
  return (
    <div className="space-y-5">
      <div className="flex @[900px]:grid @[900px]:grid-cols-5 gap-px bg-zinc-200 border border-zinc-200 rounded-md overflow-hidden">
        {Array.from({ length: 5 }).map((_, i) => (
          <div
            key={i}
            className="bg-zinc-50 p-4 h-48 animate-pulse min-w-[55%] @[420px]:min-w-[40%] @[640px]:min-w-[28%] @[900px]:min-w-0"
          />
        ))}
      </div>
      <div className="h-56 bg-zinc-50 border border-zinc-200 rounded-md animate-pulse" />
    </div>
  );
}


/** Öffentliche Variante mit Fehler-Auffangbereich (keine weisse Seite). */
const SafeWeatherWidget = withErrorBoundary(WeatherWidgetInner, "Die Lokalprognose", 360);
export function WeatherWidget(props: React.ComponentProps<typeof WeatherWidgetInner> = {}) {
  return props.appView ? <SafeWeatherWidget {...props} /> : <MoonArtworkPreview variant="previous"><SafeWeatherWidget {...props} /></MoonArtworkPreview>;
}
