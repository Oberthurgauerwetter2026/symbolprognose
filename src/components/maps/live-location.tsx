import { useEffect, useRef } from "react";
import { useMap } from "react-leaflet";
import L from "leaflet";
import type { PositionFix } from "@/lib/home-position";

const PANE = "live-location";
export const LIVE_LOCATION_COLOR = "#4285F4";

/**
 * Standortmarkierung wie in Kartendiensten: blauer Punkt mit weissem Rand, Genauigkeitskreis und
 * ein Puls, der nach zehn Sekunden ausläuft. Liegt in einer eigenen Ebene über Radar, Blitzen und Ortsnamen.
 * `pulse` startet den Puls bei jeder Änderung neu.
 */
export function LiveLocationLayer({ fix, pulse }: { fix: PositionFix | null; pulse: number }) {
  const map = useMap();
  const layers = useRef<{ marker: L.Marker; circle: L.Circle } | null>(null);
  useEffect(() => {
    const pane = map.getPane(PANE) ?? map.createPane(PANE);
    pane.style.zIndex = "660";
    pane.style.pointerEvents = "none";
    const icon = L.divIcon({ className: "live-location-icon", html: '<span class="live-location-dot"></span>', iconSize: [19, 19], iconAnchor: [9.5, 9.5] });
    const made = {
      marker: L.marker([0, 0], { icon, pane: PANE, interactive: false, keyboard: false }),
      circle: L.circle([0, 0], { radius: 1, pane: PANE, interactive: false, color: LIVE_LOCATION_COLOR, weight: 1, opacity: 0.35, fillColor: LIVE_LOCATION_COLOR, fillOpacity: 0.1 }),
    };
    layers.current = made;
    return () => { made.marker.remove(); made.circle.remove(); layers.current = null; };
  }, [map]);
  const lat = fix?.lat, lon = fix?.lon, accuracy = fix?.accuracy;
  useEffect(() => {
    const made = layers.current;
    if (!made) return;
    if (lat === undefined || lon === undefined || accuracy === undefined) { made.marker.remove(); made.circle.remove(); return; }
    made.circle.setLatLng([lat, lon]).setRadius(Math.max(1, accuracy)).addTo(map);
    made.marker.setLatLng([lat, lon]).addTo(map);
  }, [map, lat, lon, accuracy]);
  const shown = fix !== null;
  useEffect(() => {
    const dot = layers.current?.marker.getElement()?.querySelector<HTMLElement>(".live-location-dot");
    if (!shown || !dot) return;
    dot.classList.remove("is-pulsing");
    void dot.offsetWidth;
    dot.classList.add("is-pulsing");
  }, [shown, pulse]);
  return null;
}
