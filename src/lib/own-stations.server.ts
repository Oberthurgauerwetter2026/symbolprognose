/**
 * Eigene Meteobridge-Stationen: 10-Minuten-Werte (rain_inc) aus der eigenen Datenbank, summiert
 * mit derselben getesteten Fensterlogik wie die MeteoSchweiz-Stationen.
 */
import { PAST_WINDOWS } from "./precip-past";
import { applyDailyOverrides, zurichDay, type DailyOverride } from "./rain-overrides";
import { storedOverrides } from "./rain-overrides.server";
import { stationWindowSum, type Sample, type StationDef } from "./station-sums";

/** Feste Liste der eigenen Stationen; MeteoSchweiz-Stationen sind bewusst ausgelassen. */
export const OWN_STATIONS: StationDef[] = [
  { id: "69a6f29c-6603-43fe-90a7-c92796183531", name: "Amriswil", lat: 47.5531, lon: 9.3204, alt: 437 },
  { id: "ba4b631b-cf76-4b79-8f0d-4f9a334e02a4", name: "Uttwil", lat: 47.578, lon: 9.3504, alt: 405 },
  { id: "6a6d8137-9ce5-4292-a2a8-1c89c0d70be7", name: "Horn", lat: 47.492, lon: 9.4524, alt: 400 },
  { id: "03528d1a-939b-4410-9155-9f44c1ea8a8d", name: "Landschlacht", lat: 47.6263, lon: 9.2474, alt: 405 },
  { id: "08a9336c-79c7-4b31-9fad-8db3feb2ad84", name: "Egnach", lat: 47.5326, lon: 9.3815, alt: 420 },
  { id: "49335a93-c655-4459-a1be-45a7cedad550", name: "Opfershofen", lat: 47.5592, lon: 9.1733, alt: 520 },
  { id: "2f0d7491-788a-494c-a03c-0b4fc96460e5", name: "Roggwil", lat: 47.5076, lon: 9.3806, alt: 440 },
];

export type OwnStationPoint = StationDef & {
  rain: Record<string, number | null>;
  snow: Record<string, number | null>;
  currentSnowDepth: null;
  currentSnowDepthAt: null;
  source: "own";
};

async function loadOne(st: StationDef, now: number, fixes: DailyOverride[]): Promise<OwnStationPoint | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const since = new Date(now - 72 * 3_600_000 - 600_000).toISOString();
  const { data, error } = await supabaseAdmin.from("readings").select("measured_at,rain_inc")
    .eq("station_id", st.id).gt("measured_at", since).order("measured_at").limit(1000);
  if (error) throw new Error(error.message);
  const raw: Sample[] = (data ?? []).map((r) => ({
    t: Date.parse(r.measured_at),
    precip: typeof r.rain_inc === "number" && r.rain_inc >= 0 ? r.rain_inc : null,
    snowDepth: null,
    dur: 600_000,
  }));
  const samples = applyDailyOverrides(raw, fixes);
  const rain: Record<string, number | null> = {};
  const snow: Record<string, number | null> = {};
  for (const w of PAST_WINDOWS) {
    rain[w] = stationWindowSum(samples, now, w).rain;
    snow[w] = null;
  }
  return { ...st, rain, snow, currentSnowDepth: null, currentSnowDepthAt: null, source: "own" };
}

/** Temperatur und Taupunkt der letzten 8 h je eigener Station als [Zeit, °C, °C]; für den Radar-Datenlauf. */
export async function loadRecentOwn(now: number): Promise<Record<string, [string, number | null, number | null][]>> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const since = new Date(now - 8 * 3_600_000).toISOString();
  const { data, error } = await supabaseAdmin.from("readings").select("station_id,measured_at,temperature,dew_point")
    .in("station_id", OWN_STATIONS.map((st) => st.id)).gt("measured_at", since).order("measured_at").limit(1000);
  if (error) throw new Error(error.message);
  const out: Record<string, [string, number | null, number | null][]> = {};
  for (const row of data ?? []) (out[row.station_id] ??= []).push([row.measured_at, row.temperature, row.dew_point]);
  return out;
}

export async function loadOwnStations(now: number): Promise<OwnStationPoint[]> {
  const own = await storedOverrides(OWN_STATIONS.map((st) => st.id), zurichDay(now - 4 * 86_400_000), zurichDay(now));
  const fixesFor = (id: string) => own.flatMap((o) => { const v = Number(o.rain_sum); return o.station_id === id && Number.isFinite(v) ? [{ day: String(o.day).slice(0, 10), rain_sum: v }] : []; });
  const res = await Promise.all(
    OWN_STATIONS.map((st) =>
      loadOne(st, now, fixesFor(st.id)).catch((e) => {
        console.warn(`[past-sums] own station ${st.name}: ${(e as Error).message}`);
        return null;
      }),
    ),
  );
  return res.filter((x): x is OwnStationPoint => !!x && Object.values(x.rain).some((v) => v !== null));
}
