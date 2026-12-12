import { GeoJSON, MapContainer, TileLayer, Polyline, CircleMarker, Marker, Tooltip, useMapEvents, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { memo, useEffect, useMemo } from "react";
import type { LatLon, Sample } from "@/lib/snowcast";
import { DRY_COLOR } from "@/lib/snowcast-view";
import { LAKE_FULL, SWITZERLAND } from "@/components/maps/radar-base-geo";

const icon = L.divIcon({ className: "", html: '<div style="width:14px;height:14px;border-radius:9999px;background:#122d4d;border:2.5px solid #f4faff;box-shadow:0 0 10px 2px rgba(191,227,247,.55)"></div>', iconSize: [14, 14], iconAnchor: [7, 7] });
/** Grosszügiger Zeichenrand, damit See und Landesgrenze nach einem Grössenwechsel nicht abgeschnitten bleiben. */
const renderer = L.svg({ padding: 1.5 });
const kmIcon = (label: string) => L.divIcon({ className: "", html: `<div class="sc-km">${label}</div>`, iconSize: [0, 0] });

export type RouteSegment = { positions: [number, number][]; color: string };
export type KmMark = { lat: number; lon: number; km: number };

function Clicks({ onAdd }: { onAdd: (p: LatLon) => void }) {
  useMapEvents({ click: (e) => onAdd({ lat: e.latlng.lat, lon: e.latlng.lng }) });
  return null;
}
function Fit({ points, fitKey }: { points: LatLon[]; fitKey: string }) {
  const map = useMap();
  useEffect(() => { if (points.length >= 2) map.flyToBounds(L.latLngBounds(points.map((p) => [p.lat, p.lon] as [number, number])), { padding: [44, 28], duration: 0.6 }); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, map]);
  return null;
}
/** Die Karte teilt sich die Fläche mit dem Profil; ändert sich dessen Höhe, muss Leaflet neu messen. */
function Resize({ points }: { points: LatLon[] }) {
  const map = useMap();
  useEffect(() => {
    let width = map.getContainer().clientWidth;
    const ro = new ResizeObserver(() => {
      map.invalidateSize();
      const w = map.getContainer().clientWidth;
      // Neue Breite (Layoutwechsel): Strecke wieder ganz zeigen
      if (Math.abs(w - width) > 40 && points.length >= 2) map.fitBounds(L.latLngBounds(points.map((p) => [p.lat, p.lon] as [number, number])), { padding: [44, 28] });
      width = w;
    });
    ro.observe(map.getContainer());
    return () => ro.disconnect();
  }, [map, points]);
  return null;
}

/** Strecke in den Farben der Wetterlage, mit Leuchtsaum und Kilometermarken. */
const RouteLine = memo(function RouteLine({ line, segments, kmMarks }: { line: [number, number][]; segments: RouteSegment[]; kmMarks: KmMark[] }) {
  const parts = segments.length ? segments : [{ positions: line, color: DRY_COLOR }];
  const icons = useMemo(() => kmMarks.map((m) => kmIcon(`${m.km}`)), [kmMarks]);
  return <>
    <Polyline positions={line} pathOptions={{ color: "#06101f", weight: 9, opacity: 0.85, interactive: false }} />
    {parts.map((s, i) => <Polyline key={`g${i}-${s.color}`} positions={s.positions} pathOptions={{ color: s.color, weight: 15, opacity: 0.28, interactive: false, lineCap: "butt" }} />)}
    {parts.map((s, i) => <Polyline key={`l${i}-${s.color}`} positions={s.positions} pathOptions={{ color: s.color, weight: 4.5, opacity: 1, interactive: false, lineCap: i === 0 || i === parts.length - 1 ? "round" : "butt" }} />)}
    {kmMarks.map((m, i) => <Marker key={m.km} position={[m.lat, m.lon]} icon={icons[i]!} interactive={false} keyboard={false} />)}
  </>;
});

export function SnowcastRouteMap({ points, samples, fitKey, onChange, editable, cursor, onHover, segments, kmMarks, calm = false }: {
  points: LatLon[]; samples: Sample[]; fitKey: string; editable: boolean; onChange: (p: LatLon[]) => void;
  /** Stelle, die im Höhenprofil gerade markiert ist. */
  cursor?: LatLon | null; onHover?: (km: number | null) => void;
  segments: RouteSegment[]; kmMarks: KmMark[];
  /** Ruhige Karte der Standardansicht: nur Relief und See, Orte der Strecke beschriftet. */
  calm?: boolean;
}) {
  const line = useMemo(() => points.map((p) => [p.lat, p.lon] as [number, number]), [points]);
  const nearest = (lat: number, lon: number) => {
    let best: Sample | null = null, bd = Infinity;
    for (const s of samples) { const d = (s.lat - lat) ** 2 + ((s.lon - lon) * Math.cos((lat * Math.PI) / 180)) ** 2; if (d < bd) { bd = d; best = s; } }
    return best;
  };
  return (
    <MapContainer center={[47.55, 9.2]} zoom={10} className="sc-map h-full w-full" scrollWheelZoom attributionControl={false} renderer={renderer}>
      {calm
        ? <><TileLayer key="relief" className="sc-relief" url="https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.leichte-basiskarte_reliefschattierung/default/current/3857/{z}/{x}/{y}.png" maxZoom={17} />
          <GeoJSON data={SWITZERLAND} interactive={false} style={{ color: "#8fc4e6", weight: 1, opacity: 0.35, fill: false }} />
          <GeoJSON data={LAKE_FULL} interactive={false} style={{ color: "#8fc4e6", weight: 1, opacity: 0.55, fillColor: "#1d4368", fillOpacity: 0.85 }} /></>
        : <TileLayer key="detail" className="sc-tiles" url="https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.pixelkarte-grau/default/current/3857/{z}/{x}/{y}.jpeg" maxZoom={17} />}
      <Fit points={points} fitKey={fitKey} />
      <Resize points={points} />
      {editable && <Clicks onAdd={(p) => onChange([...points, p])} />}
      <RouteLine line={line} segments={segments} kmMarks={kmMarks} />
      {onHover && <Polyline positions={line} pathOptions={{ color: "#000", weight: 22, opacity: 0 }} bubblingMouseEvents={false}
        eventHandlers={{ mousemove: (e) => onHover(nearest(e.latlng.lat, e.latlng.lng)?.km ?? null), mouseout: () => onHover(null) }} />}
      {points.map((p, i) => (
        <Marker key={i} position={[p.lat, p.lon]} icon={icon} draggable={editable}
          eventHandlers={{
            dragend: (e) => { const ll = (e.target as L.Marker).getLatLng(); onChange(points.map((q, j) => (j === i ? { ...q, lat: ll.lat, lon: ll.lng } : q))); },
            contextmenu: () => { if (editable && points.length > 2) onChange(points.filter((_, j) => j !== i)); },
            dblclick: () => { if (editable && points.length > 2) onChange(points.filter((_, j) => j !== i)); },
          }}>
          {calm && p.name && <Tooltip permanent direction="top" offset={[0, -8]} className="sc-place" interactive={false}>{p.name}</Tooltip>}
        </Marker>
      ))}
      {cursor && <>
        <CircleMarker center={[cursor.lat, cursor.lon]} radius={15} pathOptions={{ color: "#5fd4c8", weight: 0, fillColor: "#5fd4c8", fillOpacity: 0.28, interactive: false }} />
        <CircleMarker center={[cursor.lat, cursor.lon]} radius={6} pathOptions={{ color: "#122d4d", weight: 2, fillColor: "#5fd4c8", fillOpacity: 1, interactive: false }} />
      </>}
    </MapContainer>
  );
}
export default SnowcastRouteMap;
