/**
 * Laufende Pflege der Stationswerte ohne fremde Datenbank: holt Güttingen und Sitterdorf direkt bei MeteoSchweiz,
 * führt deren aktuelle Stationszeile nach und rechnet Stunden- und Tageswerte aller Stationen aus den eigenen Messwerten.
 */
import { cleanRow } from "./station-plausibility";
import { MCH_STATIONS, aggregateSince, parseSmn, smnUrl, type SmnReading } from "./station-refresh";

export interface RefreshResult { meteoswiss: number; failed: string[] }
const WINDOW_MS = 3 * 3_600_000;

async function loadStation(station: (typeof MCH_STATIONS)[number], now: number): Promise<SmnReading[]> {
  const response = await fetch(smnUrl(station.code), { signal: AbortSignal.timeout(8_000), cache: "no-store" });
  if (!response.ok) throw new Error(`MeteoSchweiz HTTP ${response.status}`);
  // Die letzten Stunden werden jede Runde neu geschrieben: verpasste Runden und nachgereichte Werte heilen von selbst.
  return parseSmn(await response.text(), station.id, now - WINDOW_MS, now).map((row) => cleanRow(row as unknown as Record<string, unknown>, "readings").row as unknown as SmnReading);
}

export async function refreshStations(): Promise<RefreshResult> {
  const { supabaseAdmin: sb } = await import("@/integrations/supabase/client.server");
  const now = Date.now(), failed: string[] = [];
  let meteoswiss = 0;

  const loaded = await Promise.all(MCH_STATIONS.map((station) => loadStation(station, now).catch((error: unknown) => {
    console.warn(`[station-refresh] ${station.code}:`, error instanceof Error ? error.message : error);
    failed.push(station.code);
    return [] as SmnReading[];
  })));
  const rows = loaded.flat();
  if (rows.length) {
    const saved = await sb.from("readings").upsert(rows as never, { onConflict: "station_id,measured_at" });
    if (saved.error) { console.error("[station-refresh] readings:", saved.error.message); failed.push("readings"); }
    else meteoswiss = rows.length;
  }

  // Aktuelle Zeile nur dort, wo ein neuerer Messwert vorliegt; direkt sendende Stationen bleiben unberührt.
  const current = await sb.rpc("refresh_station_current");
  if (current.error) { console.error("[station-refresh] current:", current.error.message); failed.push("current"); }

  const since = aggregateSince(now);
  const hourly = await sb.rpc("aggregate_hourly", { _since: since.hourly });
  if (hourly.error) { console.error("[station-refresh] hourly:", hourly.error.message); failed.push("hourly"); }
  const daily = await sb.rpc("aggregate_daily", { _since: since.daily });
  if (daily.error) { console.error("[station-refresh] daily:", daily.error.message); failed.push("daily"); }
  return { meteoswiss, failed };
}

/** Geplanter Aufruf: nur mit dem Schlüssel des Zeitplans; meldet jeden fehlgeschlagenen Teilschritt. */
export async function handleStationRefresh(request: Request): Promise<Response> {
  const { authenticateCronRequest } = await import("@/integrations/supabase/cron-auth");
  const denied = await authenticateCronRequest(request);
  if (denied) return denied;
  try {
    const result = await refreshStations();
    return Response.json({ ok: result.failed.length === 0, ...result }, { status: result.failed.length ? 502 : 200 });
  } catch (error) {
    console.error("[station-refresh]", error instanceof Error ? error.message : error);
    return Response.json({ ok: false }, { status: 502 });
  }
}
