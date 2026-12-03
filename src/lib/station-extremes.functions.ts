import { createServerFn } from "@tanstack/react-start";
import { mergeOverrides, type OverrideRow } from "./rain-overrides";
import { EXTREME_REFERENCE_STATIONS, stationReadings, withRainOverrides, zurichDay, type ExtremeDailyReading, type StationLiveReading, type StationExtreme } from "./station-extremes";

const HUB_URL = "https://eqnhgnirvpblmmvtdzvo.supabase.co";
// Öffentlicher Lese-Schlüssel des Weather Hub (wie in own-stations.server.ts).
const HUB_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVxbmhnbmlydnBibG1tdnRkenZvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzkwMjQwMjAsImV4cCI6MjA5NDYwMDAyMH0.w-MBYTiHoOiE-DX3Hyf-1dsAC2DxGZzJ0YoQUlkwpZU";

/** Tageswerte und aktuelle Temperaturen derselben neun regionalen Stationen. */
export const getStationExtremes = createServerFn({ method: "GET" }).handler(async (): Promise<StationExtreme[]> => {
  const { OWN_STATIONS } = await import("./own-stations.server");
  const now = Date.now(), day = zurichDay(now);
  const stations = [...OWN_STATIONS, ...EXTREME_REFERENCE_STATIONS];
  const ids = stations.map((s) => s.id).join(",");
  try {
    const read = async <T,>(path: string): Promise<T[]> => {
      try {
        const res = await fetch(`${HUB_URL}/rest/v1/${path}`, {
          headers: { apikey: HUB_KEY, accept: "application/json" }, signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) { console.warn("[station-maps] source HTTP", res.status); return []; }
        return await res.json() as T[];
      } catch { return []; }
    };
    // Alle Quellen gleichzeitig und die Livewerte in einer einzigen Abfrage: nacheinander
    // gestellte Anfragen verzögerten die erste Auslieferung der Startseite um mehrere Umläufe.
    // Nur Messungen der letzten halben Stunde gelten als aktuell (stationReadings), ältere braucht es nicht.
    const since = new Date(now - 31 * 60_000).toISOString();
    const { editorOverrides } = await import("./rain-overrides.server");
    // Manuelle Tagessummen von heute: Weather Hub und Redaktion; die Redaktion geht vor.
    const [rows, live, hubFixes, ownFixes] = await Promise.all([
      read<ExtremeDailyReading>(`readings_daily?select=station_id,temp_min,temp_max,wind_max_gust,rain_sum&day=eq.${day}&station_id=in.(${ids})`),
      read<StationLiveReading>(`readings?select=station_id,measured_at,temperature,wind_speed,wind_gust,wind_dir,rain_rate&station_id=in.(${ids})&measured_at=gte.${since}&order=measured_at.desc&limit=1000`),
      read<OverrideRow>(`rain_daily_overrides?select=station_id,day,rain_sum&day=eq.${day}&station_id=in.(${ids})`),
      editorOverrides(stations.map((s) => s.id), day, day),
    ]);
    return stationReadings(stations, withRainOverrides(rows, mergeOverrides(hubFixes, ownFixes)), live, now);
  } catch {
    return [];
  }
});
