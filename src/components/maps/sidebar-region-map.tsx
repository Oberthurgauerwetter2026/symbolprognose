import { useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { GeoJSON, MapContainer, Marker, TileLayer, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { renderToStaticMarkup } from "react-dom/server";
import { ExternalLink } from "lucide-react";
import { WeatherIcon } from "@/components/weather-icons";
import { pillValues } from "@/components/region-marker";
import { SourceFooter } from "@/components/source-footer";
import { ForeignReliefLayers } from "@/components/maps/foreign-relief-layers";
import { RadarPageGradient } from "@/components/maps/radar-page-gradient";
import {
  LAKE,
  OUTSIDE_CH_MASK,
  OUTSIDE_MASK,
  REGION,
  REGION_OUTLINE,
  SWITZERLAND,
  THURGAU,
} from "@/components/maps/radar-base-geo";
import { sidebarRegionForecastQuery, SIDEBAR_SPOTS, type SidebarSpot } from "@/lib/region-embed";
import type { ForecastResponse } from "@/lib/weather";

function FitRegion() {
  const map = useMap();
  useEffect(() => {
    const fit = () => {
      map.invalidateSize();
      map.fitBounds(L.geoJSON(REGION).getBounds(), { padding: [7, 7] });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  return null;
}

function SidebarMarker({ spot, data }: { spot: SidebarSpot; data?: ForecastResponse }) {
  const icon = useMemo(() => {
    const values = data ? pillValues(data, "daily", 0, 0, true) : null;
    const html = renderToStaticMarkup(
      <div style={{ display: "flex", width: 64, flexDirection: "column", alignItems: "center", gap: 0, fontFamily: '"Figtree", system-ui, sans-serif' }}>
        {values ? (
          <WeatherIcon
            code={values.code}
            isDay
            size={31}
            scope="daily"
            precip={values.precip}
            precipProb={values.precipProb}
            precipHours={values.precipHours}
            thunderHours={values.thunderHours}
            isSnow={values.isSnow}
            sunshineRatio={values.sunshineRatio}
            cloudLow={values.cloudLow}
            cloudMid={values.cloudMid}
            cloudHigh={values.cloudHigh}
            temp={values.tMax}
          />
        ) : <span style={{ height: 31 }} />}
        <span style={{
          maxWidth: 64,
          borderRadius: 5,
          background: "#2561a1",
          padding: "2px 4px",
          color: "white",
          boxShadow: "0 1px 4px rgba(0,0,0,.22)",
          textAlign: "center",
          lineHeight: 1.05,
        }}>
          <span style={{ display: "block", fontSize: 7, fontWeight: 600, whiteSpace: "nowrap" }}>{spot.name}</span>
          <span style={{ display: "block", marginTop: 1, fontSize: 10, fontWeight: 700 }}>
            {values && Number.isFinite(values.tMax) ? `${Math.round(values.tMax)}°` : "–"}
          </span>
        </span>
      </div>,
    );
    return L.divIcon({ html, className: "", iconSize: [64, 52], iconAnchor: [32, 26] });
  }, [data, spot.name]);

  return (
    <Marker
      position={[spot.lat + (spot.markerLatOffset ?? 0), spot.lon + (spot.markerLonOffset ?? 0)]}
      icon={icon}
      interactive={false}
      keyboard={false}
    />
  );
}

function DayForecast({ data, index }: { data: ForecastResponse; index: number }) {
  const daily = data.daily;
  const code = daily.weathercode[index];
  const min = daily.temperature_2m_min[index];
  const max = daily.temperature_2m_max[index];
  const date = daily.time[index];
  const weekday = date
    ? new Intl.DateTimeFormat("de-CH", { weekday: "short", timeZone: "Europe/Zurich" })
        .format(new Date(`${date}T12:00:00`)).replace(".", "")
    : "–";
  const label = index === 0 ? "Heute" : index === 1 ? "Morgen" : weekday;
  return (
    <div className="grid min-h-0 grid-cols-[39px_30px_minmax(0,1fr)] items-center border-t border-neutral-200 px-2 first:border-t-0">
      <span className="text-[10px] font-semibold text-neutral-700">{label}</span>
      <span className="flex h-8 w-8 items-center justify-center" aria-hidden={code === undefined}>
        {typeof code === "number" && Number.isFinite(code) ? (
          <WeatherIcon
            code={code}
            isDay
            size={29}
            scope="daily"
            precip={daily.precipitation_sum[index] ?? 0}
            precipProb={daily.precipitation_probability_max[index] ?? 0}
            precipHours={daily.precipitation_hours[index] ?? 0}
            thunderHours={daily.thunderstorm_hours?.[index] ?? 0}
            isSnow={(daily.snowfall_sum[index] ?? 0) > 0.1}
            sunshineRatio={(daily.sunshine_duration[index] ?? 0) / (15 * 3600)}
            cloudLow={daily.cloud_cover_low_mean?.[index]}
            cloudMid={daily.cloud_cover_mid_mean?.[index]}
            cloudHigh={daily.cloud_cover_high_mean?.[index]}
            temp={max}
          />
        ) : "–"}
      </span>
      <span className="text-right text-[11px] tabular-nums">
        <span className="text-neutral-500">{typeof min === "number" && Number.isFinite(min) ? `${Math.round(min)}°` : "–"}</span>
        <span className="px-1 text-neutral-300">/</span>
        <span className="font-bold text-neutral-900">{typeof max === "number" && Number.isFinite(max) ? `${Math.round(max)}°` : "–"}</span>
      </span>
    </div>
  );
}

/** Schmale, klickbare Regionsansicht für die externe Seitenleiste; keine App-Navigation oder Kartenbedienung. */
export function SidebarRegionMap() {
  const { data: forecasts, isLoading, error } = useQuery(sidebarRegionForecastQuery());
  const amriswil = forecasts?.["amriswil"];
  return (
    <div className="flex h-full min-h-0 flex-col bg-white text-neutral-900">
      <a
        href="/karten/region"
        target="_blank"
        rel="noopener noreferrer"
        className="flex h-8 shrink-0 items-center justify-between bg-[#2561a1] px-2.5 text-white focus-visible:outline-2 focus-visible:outline-offset-2"
        aria-label="Grosse Regionskarte in neuem Tab öffnen"
      >
        <h1 className="text-[12px] font-bold tracking-tight">Wetter Region</h1>
        <ExternalLink className="h-3 w-3" aria-hidden="true" />
      </a>
      <div className="relative h-[46%] min-h-[180px] shrink-0 overflow-hidden border-b border-neutral-200">
        <MapContainer
          center={[47.54, 9.32]}
          zoom={11}
          zoomSnap={0.25}
          scrollWheelZoom={false}
          dragging={false}
          touchZoom={false}
          doubleClickZoom={false}
          boxZoom={false}
          keyboard={false}
          zoomControl={false}
          attributionControl={false}
          style={{ height: "100%", width: "100%", background: "#ebefeb" }}
        >
          <FitRegion />
          <RadarPageGradient />
          <ForeignReliefLayers />
          <TileLayer
            url="https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.leichte-basiskarte_reliefschattierung/default/current/3857/{z}/{x}/{y}.png"
            maxZoom={18}
            opacity={0.55}
          />
          <GeoJSON data={OUTSIDE_CH_MASK} style={() => ({ stroke: false, fillColor: "#3a4148", fillOpacity: 0.3 })} interactive={false} />
          <GeoJSON data={SWITZERLAND} style={() => ({ color: "#fff", weight: 0.8, opacity: 0.85, fill: false })} interactive={false} />
          <GeoJSON data={OUTSIDE_MASK} style={() => ({ stroke: false, fillColor: "#5a6670", fillOpacity: 0.18 })} interactive={false} />
          <GeoJSON data={THURGAU} style={() => ({ color: "#1f4d80", weight: 1, opacity: 0.7, fill: false })} interactive={false} />
          <GeoJSON data={LAKE} style={() => ({ color: "#5ba8c8", weight: 0.7, fillColor: "#d7e9ee", fillOpacity: 1 })} interactive={false} />
          <GeoJSON data={REGION_OUTLINE} style={() => ({ color: "#2561a1", weight: 1.4, opacity: 0.9, fill: false })} interactive={false} />
          {SIDEBAR_SPOTS.map((spot) => <SidebarMarker key={spot.id} spot={spot} data={forecasts?.[spot.id]} />)}
        </MapContainer>
        <a href="/karten/region" target="_blank" rel="noopener noreferrer" className="absolute inset-0 z-[400]" aria-label="Regionskarte vergrössern" />
      </div>
      <div className="flex h-6 shrink-0 items-center px-2 text-[10px] font-bold uppercase tracking-[0.04em] text-neutral-500">
        Prognose Amriswil
      </div>
      <div className="grid min-h-0 flex-1 grid-rows-3" aria-live="polite">
        {amriswil ? [0, 1, 2].map((index) => <DayForecast key={index} data={amriswil} index={index} />) : (
          <p role="status" className="row-span-3 grid place-items-center px-3 text-center text-[10px] leading-snug text-neutral-500">
            {error ? "Prognose derzeit nicht verfügbar." : isLoading ? "Prognose wird geladen …" : "Prognose derzeit nicht verfügbar."}
          </p>
        )}
      </div>
      <SourceFooter minimal data="MeteoSchweiz/Open-Meteo" map className="shrink-0 px-1 text-[6px] @[360px]:text-[7px]" />
    </div>
  );
}
