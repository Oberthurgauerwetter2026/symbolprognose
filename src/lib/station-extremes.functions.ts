import { createServerFn } from "@tanstack/react-start";
import { z } from 'zod';
import { gustWindow, measuredGust, parseGustPastHours } from './station-gust-window';
import { EXTREME_REFERENCE_STATIONS, stationReadings, withRainOverrides, zurichDay, type StationLiveReading, type StationExtreme } from "./station-extremes";

/** Curated public station values; raw readings remain private, as in the daily map. */
export const getStationPastGusts = createServerFn({ method: 'GET' })
  .inputValidator((raw) => z.object({ hours: z.number().refine(h => parseGustPastHours(h) !== undefined) }).parse(raw))
  .handler(async ({ data }): Promise<StationExtreme[]> => {
    const hours = parseGustPastHours(data.hours);
    if (!hours) return [];
    const { OWN_STATIONS } = await import('./own-stations.server');
    const { supabaseAdmin: sb } = await import('@/integrations/supabase/client.server');
    const stations = [...OWN_STATIONS, ...EXTREME_REFERENCE_STATIONS];
    const { from, to } = gustWindow(Date.now(), hours);
    const result: StationExtreme[] = [];
    // DB selects one maximum per fixed station, never downloads/truncates a history.
    // Four simultaneous reads stay below the worker's outbound request limit.
    for (let i = 0; i < stations.length; i += 4) {
      const batch = await Promise.all(stations.slice(i, i + 4).map(async station => {
        const { data: rows, error } = await sb.from('readings').select('wind_gust,measured_at')
          .eq('station_id', station.id).gt('measured_at', from).lte('measured_at', to)
          .gte('wind_gust', 0).order('wind_gust', { ascending: false }).order('measured_at', { ascending: false }).limit(1);
        if (error) throw new Error(error.message);
        return { ...measuredGust(station, rows?.[0]), source: EXTREME_REFERENCE_STATIONS.some(ref => ref.id === station.id) ? 'meteoswiss' as const : 'own' as const };
      }));
      result.push(...batch);
    }
    return result;
  });

/** Tageswerte und aktuelle Messungen derselben neun regionalen Stationen aus der eigenen Datenbank. */
export const getStationExtremes = createServerFn({ method: "GET" }).handler(async (): Promise<StationExtreme[]> => {
  const { OWN_STATIONS } = await import("./own-stations.server");
  const now = Date.now(), day = zurichDay(now);
  const stations = [...OWN_STATIONS, ...EXTREME_REFERENCE_STATIONS];
  const ids = stations.map((s) => s.id);
  try {
    const { supabaseAdmin: sb } = await import("@/integrations/supabase/client.server");
    // Direktempfang und Abgleich pflegen die aktuellen Stationszeilen. Dadurch genügt je Station
    // eine Zeile statt eines Zeitfensters; Tageswerte und Korrekturen kommen aus denselben Tabellen
    // wie die Stationsgrafiken. Alle drei unabhängigen Lesevorgänge laufen gleichzeitig.
    const [daily, current, fixes] = await Promise.all([
      sb.from("readings_daily").select("station_id,temp_min,temp_max,wind_max_gust,rain_sum").eq("day", day).in("station_id", ids),
      sb.from("stations").select("id,measured_at,temperature,wind_speed,wind_gust,wind_dir,rain_rate").in("id", ids),
      sb.from("rain_daily_overrides").select("station_id,day,rain_sum").eq("day", day).in("station_id", ids),
    ]);
    for (const [label, error] of [["Tageswerte", daily.error], ["Livewerte", current.error], ["Regenkorrekturen", fixes.error]] as const) {
      if (error) console.warn(`[station-maps] ${label}: ${error.message}`);
    }
    const live: StationLiveReading[] = (current.data ?? []).flatMap((row) => row.measured_at ? [{
      station_id: row.id, measured_at: row.measured_at, temperature: row.temperature,
      wind_speed: row.wind_speed, wind_gust: row.wind_gust, wind_dir: row.wind_dir, rain_rate: row.rain_rate,
    }] : []);
    // Übernommene und eigene Korrekturen liegen bereits in derselben Tabelle; Konflikte sind dort
    // durch den Schlüssel Station/Tag ausgeschlossen.
    return stationReadings(stations, withRainOverrides(daily.data ?? [], fixes.data ?? []), live, now);
  } catch (error) {
    console.warn("[station-maps]", error instanceof Error ? error.message : error);
    return [];
  }
});
