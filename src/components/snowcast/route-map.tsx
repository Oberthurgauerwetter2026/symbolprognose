import { MapContainer, TileLayer, Polyline, CircleMarker, Marker, useMapEvents, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect } from "react";
import type { LatLon, Sample } from "@/lib/snowcast";

const icon = L.divIcon({ className: "", html: '<div style="width:14px;height:14px;border-radius:9999px;background:#0b1a30;border:2.5px solid #f4faff;box-shadow:0 2px 6px rgba(2,10,24,.5)"></div>', iconSize: [14, 14], iconAnchor: [7, 7] });

function Clicks({ onAdd }: { onAdd: (p: LatLon) => void }) {
  useMapEvents({ click: (e) => onAdd({ lat: e.latlng.lat, lon: e.latlng.lng }) });
  return null;
}
function Fit({ points, fitKey }: { points: LatLon[]; fitKey: string }) {
  const map = useMap();
  useEffect(() => { if (points.length >= 2) map.flyToBounds(L.latLngBounds(points.map((p) => [p.lat, p.lon] as [number, number])), { padding: [28, 28], duration: 0.6 }); // eslint-disable-next-line react-hooks/exhaustive-deps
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
      if (Math.abs(w - width) > 40 && points.length >= 2) map.fitBounds(L.latLngBounds(points.map((p) => [p.lat, p.lon] as [number, number])), { padding: [28, 28] });
      width = w;
    });
    ro.observe(map.getContainer());
    return () => ro.disconnect();
  }, [map, points]);
  return null;
}

export function SnowcastRouteMap({ points, samples, fitKey, onChange, editable, cursor, onHover }: {
  points: LatLon[]; samples: Sample[]; fitKey: string; editable: boolean; onChange: (p: LatLon[]) => void;
  /** Stelle, die im Höhenprofil gerade markiert ist. */
  cursor?: LatLon | null; onHover?: (km: number | null) => void;
}) {
  const line = points.map((p) => [p.lat, p.lon] as [number, number]);
  const nearest = (lat: number, lon: number) => {
    let best: Sample | null = null, bd = Infinity;
    for (const s of samples) { const d = (s.lat - lat) ** 2 + ((s.lon - lon) * Math.cos((lat * Math.PI) / 180)) ** 2; if (d < bd) { bd = d; best = s; } }
    return best;
  };
  return (
    <MapContainer center={[47.55, 9.2]} zoom={10} className="h-full w-full" scrollWheelZoom attributionControl={false}>
      <TileLayer url="https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.pixelkarte-grau/default/current/3857/{z}/{x}/{y}.jpeg" maxZoom={17} />
      <Fit points={points} fitKey={fitKey} />
      <Resize points={points} />
      {editable && <Clicks onAdd={(p) => onChange([...points, p])} />}
      <Polyline positions={line} pathOptions={{ color: "#f4faff", weight: 8, opacity: 0.9, interactive: false }} />
      <Polyline positions={line} pathOptions={{ color: "#12335c", weight: 4 }} />
      {onHover && <Polyline positions={line} pathOptions={{ color: "#000", weight: 22, opacity: 0 }} bubblingMouseEvents={false}
        eventHandlers={{ mousemove: (e) => onHover(nearest(e.latlng.lat, e.latlng.lng)?.km ?? null), mouseout: () => onHover(null) }} />}
      {points.map((p, i) => (
        <Marker key={i} position={[p.lat, p.lon]} icon={icon} draggable={editable}
          eventHandlers={{
            dragend: (e) => { const ll = (e.target as L.Marker).getLatLng(); onChange(points.map((q, j) => (j === i ? { ...q, lat: ll.lat, lon: ll.lng } : q))); },
            contextmenu: () => { if (editable && points.length > 2) onChange(points.filter((_, j) => j !== i)); },
            dblclick: () => { if (editable && points.length > 2) onChange(points.filter((_, j) => j !== i)); },
          }} />
      ))}
      {cursor && <>
        <CircleMarker center={[cursor.lat, cursor.lon]} radius={15} pathOptions={{ color: "#5fd4c8", weight: 0, fillColor: "#5fd4c8", fillOpacity: 0.28, interactive: false }} />
        <CircleMarker center={[cursor.lat, cursor.lon]} radius={6} pathOptions={{ color: "#0b1a30", weight: 2, fillColor: "#5fd4c8", fillOpacity: 1, interactive: false }} />
      </>}
    </MapContainer>
  );
}
export default SnowcastRouteMap;
