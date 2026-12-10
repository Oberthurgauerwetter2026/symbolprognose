/**
 * Testvarianten «Natürlich – Hybrid Test» und «Natürlich – Advektion Test»
 * (experimentell, nicht Standard).
 * Liest die getrennte Testbildfolge (`radar/forecast-advect.json`,
 * scripts/_advect_variant.py) und fügt sie in die Modellstunden von ICON-CH1
 * ein: Originalstunden ohne Randkörnung, dazwischen berechnete Zwischenbilder.
 * Messung, Nowcast und ICON-CH2 werden nie verändert. Rein und getestet.
 */

/** `method`: wie ein Zwischenbild berechnet wurde – Verlagerung nach Höhenwind oder nur Menge am Ort. */
export type AdvectFrame = { t: string; url: string; kind: "original" | "computed"; hour: string; method?: "advected" | "scalar" };

/** Für «Natürlich – Advektion Test»: nur Zwischenbilder mit belegter Verlagerung. */
export function advectedOnly(frames: readonly AdvectFrame[]): AdvectFrame[] {
  return frames.filter((f) => f.kind === "original" || f.method !== "scalar");
}

/**
 * Die Bildfolge entsteht im selben Import direkt nach der Prognose. So viel
 * darf ihre Zeitmarke hinter jener der Prognose liegen (Uhren der beiden
 * Schreibvorgänge), ohne als «älter als die Prognose» zu gelten.
 */
export const ADVECT_FORECAST_SLACK_MS = 10 * 60_000;
const HOUR = 3_600_000;
const QUARTER = 900_000;

function record(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/** Weshalb die 15-Minuten-Bildfolge nicht verwendet wird (null = sie ist aktiv). */
export type AdvectReason =
  | "no-manifest" | "no-forecast-run" | "other-run" | "run-unconfirmed" | "older-than-forecast" | "no-frames";

export const ADVECT_REASON_TEXT: Record<AdvectReason, string> = {
  "no-manifest": "keine 15-Minuten-Bildfolge vorhanden",
  "no-forecast-run": "Modelllauf der Prognose nicht bestätigt",
  "other-run": "Bildfolge gehört zu einem anderen Modelllauf",
  "run-unconfirmed": "Modelllauf der Bildfolge nicht bestätigt",
  "older-than-forecast": "Bildfolge ist älter als die gezeigte Prognose",
  "no-frames": "Bildfolge enthält keine brauchbaren Bilder",
};

/** Die Prognose, zu der die Bildfolge passen muss. */
export type ForecastIdentity = { run: string | null; generatedAt: string | null };

export type AdvectStatus = {
  active: boolean;
  reason: AdvectReason | null;
  /** Modelllauf und Zeitmarke der Bildfolge (auch bei Rückfall, zur Diagnose). */
  run: string | null;
  generatedAt: string | null;
  /** Anzahl Modellstunden je Verfahren. */
  advected: number;
  scalar: number;
};

/**
 * Prüft die Bildfolge gegen die gezeigte Prognose – modelllaufbezogen, ohne
 * starre Altersgrenze: gleicher bestätigter ICON-CH1-Lauf und nicht älter als
 * das Prognosemanifest (also aus denselben Ausgangsfeldern). Zwischen zwei
 * Modellläufen bleibt sie darum gültig; Läufe werden nie gemischt.
 */
export function checkAdvectManifest(manifest: unknown, forecast: ForecastIdentity): { frames: AdvectFrame[]; status: AdvectStatus } {
  const m = record(manifest);
  const hours = m && Array.isArray(m["hours"]) ? m["hours"].map(record) : [];
  const status: AdvectStatus = {
    active: false, reason: null,
    run: m && typeof m["run"] === "string" ? m["run"] : null,
    generatedAt: m && typeof m["generatedAt"] === "string" ? m["generatedAt"] : null,
    advected: hours.filter((h) => h?.["mode"] === "advected").length,
    scalar: hours.filter((h) => h?.["mode"] === "scalar").length,
  };
  const fail = (reason: AdvectReason) => ({ frames: [], status: { ...status, reason } });
  if (!m || m["experimental"] !== true) return fail("no-manifest");
  if (!forecast.run) return fail("no-forecast-run");
  if (m["run"] !== forecast.run) return fail("other-run");
  if (m["runStatus"] !== "confirmed") return fail("run-unconfirmed");
  const generated = status.generatedAt ? Date.parse(status.generatedAt) : NaN;
  const forecastAt = forecast.generatedAt ? Date.parse(forecast.generatedAt) : NaN;
  if (!Number.isFinite(generated)) return fail("no-frames");
  if (Number.isFinite(forecastAt) && generated < forecastAt - ADVECT_FORECAST_SLACK_MS) return fail("older-than-forecast");
  const raw = Array.isArray(m["frames"]) ? m["frames"] : [];
  const out: AdvectFrame[] = [];
  for (const item of raw) {
    const f = record(item);
    if (!f) continue;
    const t = f["t"];
    const url = f["url"];
    const kind = f["kind"];
    const hour = f["hour"];
    if (typeof t !== "string" || typeof url !== "string" || typeof hour !== "string") continue;
    if (kind !== "original" && kind !== "computed") continue;
    if (!Number.isFinite(Date.parse(t)) || !Number.isFinite(Date.parse(hour))) continue;
    const method = f["method"];
    out.push(method === "advected" || method === "scalar" ? { t, url, kind, hour, method } : { t, url, kind, hour });
  }
  if (out.length === 0) return fail("no-frames");
  return { frames: out, status: { ...status, active: true } };
}

/** Nur die brauchbaren Bilder (leer bei jedem Rückfallgrund). */
export function usableAdvectFrames(manifest: unknown, forecast: ForecastIdentity): AdvectFrame[] {
  return checkAdvectManifest(manifest, forecast).frames;
}

type FrameLike = { t: string; source: string; precipUrl?: string; computed?: boolean };

/**
 * Setzt die Testbilder in die Bildfolge ein. Ersetzt wird nur das Bild einer
 * vollen ICON-CH1-Stunde; Zwischenbilder kommen nur zwischen zwei direkt
 * aufeinanderfolgende ICON-CH1-Stunden, die beide ein Testbild haben, und nur
 * als vollständiger Satz (+15/+30/+45 min). Alles andere bleibt unverändert.
 */
export function mergeAdvectFrames<T extends FrameLike>(frames: readonly T[], advect: readonly AdvectFrame[]): T[] {
  if (advect.length === 0) return [...frames];
  const originals = new Map<number, string>();
  const computed = new Map<number, AdvectFrame[]>();
  for (const a of advect) {
    if (a.kind === "original") originals.set(Date.parse(a.t), a.url);
    else {
      const h = Date.parse(a.hour);
      computed.set(h, [...(computed.get(h) ?? []), a]);
    }
  }
  const isHour = (f: T | undefined): f is T =>
    !!f && f.source === "icon-ch1" && !!f.precipUrl && Date.parse(f.t) % HOUR === 0 && originals.has(Date.parse(f.t));
  const out: T[] = [];
  frames.forEach((f, i) => {
    if (!isHour(f)) {
      out.push(f);
      return;
    }
    const ms = Date.parse(f.t);
    const clean = { ...f, precipUrl: originals.get(ms) as string };
    out.push(clean);
    const next = frames[i + 1];
    if (!isHour(next) || Date.parse(next.t) !== ms + HOUR) return;
    const mids = [...(computed.get(ms) ?? [])].sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
    if (mids.length !== 3 || mids.some((m, k) => Date.parse(m.t) !== ms + (k + 1) * QUARTER)) return;
    for (const m of mids) out.push({ ...clean, t: m.t, sourceT: m.t, precipUrl: m.url, computed: true });
  });
  return out;
}
