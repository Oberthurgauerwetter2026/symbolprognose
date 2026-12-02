/**
 * Holt die Stationswerte aus den öffentlich lesbaren Tabellen des Weather Hub in die eigene Datenbank,
 * solange die Stationen noch dorthin senden. Jede Runde liest ein begrenztes Stück weiter.
 */
import { HUB_KEY, HUB_URL } from "./own-stations.server";
import { cleanRow } from "./station-plausibility";
import { MIRROR_PAGE, OVERLAP_MS, WINDOW_MS, mirrorStart, nextStart, overridePlan, windowEnd } from "./station-mirror";

type Row = Record<string, unknown>;
const WRITE_CHUNK = 250;
const READINGS = "station_id,measured_at,temperature,dew_point,humidity,pressure,rain_rate,rain_inc,wind_speed,wind_gust,wind_dir";
const HOURLY = "station_id,hour_start,temp_avg,temp_min,temp_max,dew_point_avg,humidity_avg,pressure_avg,wind_avg,wind_max_gust,wind_dir_avg,rain_sum";
const DAILY = "station_id,day,temp_avg,temp_min,temp_min_at,temp_max,temp_max_at,dew_point_avg,humidity_avg,pressure_avg,wind_avg,wind_max_gust,wind_max_gust_at,wind_dir_avg,rain_sum";

async function hubPage(path: string): Promise<Row[]> {
  const res = await fetch(`${HUB_URL}/rest/v1/${path}&limit=${MIRROR_PAGE}`, { headers: { apikey: HUB_KEY, accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Weather Hub HTTP ${res.status}`);
  return await res.json() as Row[];
}

export interface MirrorResult { readings: number; hourly: number; daily: number; overrides: number; caughtUp: boolean; next: MirrorFrom }
/** Nachholen älterer Jahre: fester Startpunkt je Tabelle statt des eigenen Bestands; null = Tabelle auslassen. */
export interface MirrorFrom { readings: string | null; hourly: string | null; daily: string | null }

export async function mirrorStations(backfill?: { from: MirrorFrom; pages: number }): Promise<MirrorResult> {
  const { supabaseAdmin: sb } = await import("@/integrations/supabase/client.server");
  const stations = await sb.from("stations").select("id");
  if (stations.error) throw new Error(stations.error.message);
  const ids = `station_id=in.(${(stations.data ?? []).map((s) => s.id).join(",")})`;
  const cursors = await sb.rpc("station_mirror_cursors");
  if (cursors.error) throw new Error(cursors.error.message);
  const cursor = cursors.data?.[0];
  let caughtUp = true;

  /** Liest eine Tabelle in begrenzten Zeitfenstern weiter und schreibt jede Seite sofort. */
  const next: MirrorFrom = { readings: null, hourly: null, daily: null };
  const now = Date.now();
  async function copy(key: keyof MirrorFrom, table: "readings" | "readings_hourly" | "readings_daily", select: string, column: string, start: string | null, maxPages: number, conflict: string): Promise<number> {
    const day = key === "daily";
    const stamp = (iso: string) => encodeURIComponent(day ? iso.slice(0, 10) : iso);
    let from: string | null = start ? new Date(start).toISOString() : null, total = 0;
    for (let page = 0; page < maxPages && from; page++) {
      const end = windowEnd(from, WINDOW_MS[key]);
      let rows: Row[];
      try {
        rows = await hubPage(`${table}?select=${select}&${ids}&${column}=gte.${stamp(from)}&${column}=lt.${stamp(end)}&order=${column},station_id`);
        // Sensorfehler der Quelle (z. B. Zählerüberlauf) werden zu «kein Wert», bevor sie gespeichert werden.
        let rejected = 0;
        rows = rows.map((row) => { const checked = cleanRow(row, key); rejected += checked.dropped.length; return checked.row; });
        if (rejected) console.warn(`[station-mirror] ${table}: ${rejected} unplausible Werte verworfen`);
        // Kleine Portionen mit einem zweiten Versuch: grosse Schreibvorgänge laufen unter Last ins Zeitlimit der Datenbank.
        for (let at = 0; at < rows.length; at += WRITE_CHUNK) {
          const part = rows.slice(at, at + WRITE_CHUNK) as never;
          let saved = await sb.from(table).upsert(part, { onConflict: conflict });
          if (saved.error) {
            await new Promise((done) => setTimeout(done, 1500));
            saved = await sb.from(table).upsert(part, { onConflict: conflict });
          }
          if (saved.error) throw new Error(`${table}: ${saved.error.message}`);
        }
      } catch (error) {
        // Beim Nachholen bleibt der Fortschritt erhalten: die nächste Runde setzt genau hier wieder an.
        if (!backfill) throw error;
        console.warn("[station-mirror] Nachholen pausiert:", error instanceof Error ? error.message : error);
        break;
      }
      total += rows.length;
      const step = nextStart(from, end, rows.map((row) => String(row[column])));
      from = new Date(step).getTime() > now ? null : step;
    }
    if (from) caughtUp = false;
    next[key] = from;
    return total;
  }

  const start = backfill?.from ?? {
    readings: mirrorStart(cursor?.readings_at ?? null, OVERLAP_MS.readings),
    hourly: mirrorStart(cursor?.hourly_at ?? null, OVERLAP_MS.hourly),
    daily: mirrorStart(cursor?.daily_day ?? null, OVERLAP_MS.daily),
  };
  const pages = backfill?.pages ?? 0;
  const readings = await copy("readings", "readings", READINGS, "measured_at", start.readings, pages || 5, "station_id,measured_at");
  const hourly = await copy("hourly", "readings_hourly", HOURLY, "hour_start", start.hourly, pages || 3, "station_id,hour_start");
  const daily = await copy("daily", "readings_daily", DAILY, "day", start.daily, pages || 2, "station_id,day");
  if (backfill) return { readings, hourly, daily, overrides: 0, caughtUp, next };

  // Manuelle Regen-Tagessummen: kleine Tabelle, jede Runde vollständig abgeglichen.
  const manual = await hubPage(`rain_daily_overrides?select=station_id,day,rain_sum&${ids}&order=station_id,day`) as { station_id: string; day: string; rain_sum: number }[];
  const local = await sb.from("rain_daily_overrides").select("station_id,day,origin").limit(5000);
  if (local.error) throw new Error(`overrides: ${local.error.message}`);
  // Korrekturen aus der Redaktion dieser Webseite bleiben stehen: weder überschrieben noch gelöscht.
  const plan = overridePlan(local.data ?? [], manual, manual.length < MIRROR_PAGE);
  if (plan.write.length) {
    const saved = await sb.from("rain_daily_overrides").upsert(plan.write, { onConflict: "station_id,day" });
    if (saved.error) throw new Error(`overrides: ${saved.error.message}`);
  }
  for (const gone of plan.remove.slice(0, 20)) {
    await sb.from("rain_daily_overrides").delete().eq("station_id", gone.station_id).eq("day", gone.day).eq("origin", "hub");
  }

  const current = await sb.rpc("refresh_station_current");
  if (current.error) throw new Error(current.error.message);
  return { readings, hourly, daily, overrides: manual.length, caughtUp, next };
}
