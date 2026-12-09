/**
 * Herkunft der Niederschlagsprognose: welches Modell welchen Zeitraum liefert,
 * aus welchem Modelllauf, und wie sicher diese Laufzeit ist. Rein und getestet;
 * gelesen wird der Transparenz-Block von `radar/forecast-frames.json`
 * (scripts/ingest_openmeteo.py::forecast_metadata).
 */

/** bestätigt (Lauf-Metadaten + passendes Datenende), nur abgeleitet, oder unbekannt. */
export type RunStatus = "confirmed" | "derived" | "unknown";

export interface ForecastModelInfo {
  id: "icon-ch1" | "icon-ch2" | "icon-d2";
  name: string;
  /** Initialisierungszeit des Modelllaufs (ISO UTC) — nie geraten: sonst null. */
  run: string | null;
  runStatus: RunStatus;
  /** Erstes und letztes Prognosebild dieses Modells (ISO UTC); ICON-D2 hat keine. */
  from: string | null;
  to: string | null;
}

export interface ForecastInfo {
  /** Zeitpunkt, zu dem dieser Prognosestand geprüft und veröffentlicht wurde. */
  updatedAt: string;
  /** Letzter gültiger Zeitschritt der Prognose. */
  horizonEnd: string | null;
  /** Alle Prüfungen vor der Veröffentlichung bestanden. */
  validated: boolean;
  models: ForecastModelInfo[];
}

const HOUR = 3_600_000;
/** Ohne Angabe im Datensatz gilt der frühere feste Horizont. */
export const DEFAULT_HORIZON_H = 48;
/** ICON-CH2 reicht 120 h; nichts darüber hinaus wird je angezeigt. */
export const MAX_HORIZON_H = 121;

const MODEL_NAMES = { "icon-ch1": "ICON-CH1", "icon-ch2": "ICON-CH2", "icon-d2": "ICON-D2" } as const;

function isoOrNull(v: unknown): string | null {
  return typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : null;
}

function record(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/** Liest den Transparenz-Block tolerant; ältere Datensätze ohne ihn ergeben null. */
export function parseForecastInfo(manifest: unknown): ForecastInfo | null {
  const m = record(manifest);
  const models = record(m?.["models"]);
  const updatedAt = isoOrNull(m?.["dataUpdatedAt"]) ?? isoOrNull(m?.["generatedAt"]);
  if (!m || !models || !updatedAt) return null;
  const out: ForecastModelInfo[] = [];
  for (const id of ["icon-ch1", "icon-ch2", "icon-d2"] as const) {
    const raw = record(models[id]);
    if (!raw) continue;
    if (id === "icon-d2" && raw["used"] !== true) continue;
    const status = raw["runStatus"];
    const run = isoOrNull(raw["run"]);
    out.push({
      id,
      name: MODEL_NAMES[id],
      run,
      // Eine Laufzeit ohne gültigen Status wird nie als gesichert ausgegeben.
      runStatus: run && (status === "confirmed" || status === "derived") ? status : "unknown",
      from: isoOrNull(raw["firstFrame"]),
      to: isoOrNull(raw["lastFrame"]),
    });
  }
  if (out.length === 0) return null;
  return {
    updatedAt,
    horizonEnd: isoOrNull(record(m["horizon"])?.["end"]),
    validated: record(m["validation"])?.["status"] === "ok",
    models: out,
  };
}

/** Bis wann Prognosebilder gezeigt werden: der geprüfte Horizont des Datensatzes,
 *  nie weiter als das Modell reicht; ohne Angabe wie bisher 48 Stunden. */
export function forecastCutoffMs(info: ForecastInfo | null, nowMs: number): number {
  const end = info?.horizonEnd ? Date.parse(info.horizonEnd) : NaN;
  if (!Number.isFinite(end)) return nowMs + DEFAULT_HORIZON_H * HOUR;
  return Math.min(end, nowMs + MAX_HORIZON_H * HOUR);
}

const pad = (n: number) => String(n).padStart(2, "0");

/** «Lauf 9.12. 00 UTC» — abgeleitete Zeiten sind als solche bezeichnet, unbekannte nie erfunden. */
export function runLabel(model: Pick<ForecastModelInfo, "run" | "runStatus">): string {
  if (!model.run || model.runStatus === "unknown") return "Lauf unbekannt";
  const d = new Date(model.run);
  const text = `Lauf ${d.getUTCDate()}.${d.getUTCMonth() + 1}. ${pad(d.getUTCHours())} UTC`;
  return model.runStatus === "derived" ? `${text}, abgeleitet` : text;
}

function localParts(iso: string) {
  const parts = new Intl.DateTimeFormat("de-CH", {
    timeZone: "Europe/Zurich", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { weekday: get("weekday").replace(".", ""), hour: get("hour"), minute: get("minute") };
}

/** «Do 10 Uhr» in Schweizer Zeit. */
export function untilLabel(iso: string): string {
  const p = localParts(iso);
  return `${p.weekday} ${p.hour}${p.minute === "00" ? "" : `:${p.minute}`} Uhr`;
}

/** Eine dezente Zeile für den Informationsbereich unter der Karte. */
export function forecastInfoLine(info: ForecastInfo): string {
  const parts: string[] = [];
  for (const m of info.models) {
    if (m.id === "icon-d2") {
      parts.push(`Niederschlagsart der ersten 8 h mit ${m.name} (${runLabel(m)})`);
    } else {
      parts.push(`${m.name} (${runLabel(m)})${m.to ? ` bis ${untilLabel(m.to)}` : ""}`);
    }
  }
  const p = localParts(info.updatedAt);
  parts.push(`Datenstand ${p.hour}:${p.minute} Uhr${info.validated ? ", geprüft" : ""}`);
  return `Prognose: ${parts.join(" · ")}`;
}

/** Was am gewählten Zeitpunkt zu sehen ist. */
export function shownSourceLabel(source: "radar" | "nowcast" | "icon-ch1" | "icon-ch2" | undefined): string | null {
  switch (source) {
    case "radar": return "Radarmessung";
    case "nowcast": return "Radar-Kurzfristprognose";
    case "icon-ch1": return "ICON-CH1";
    case "icon-ch2": return "ICON-CH2";
    default: return null;
  }
}
