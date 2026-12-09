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

/** Älter darf die Testbildfolge gegenüber «jetzt» nicht sein. */
export const ADVECT_MAX_AGE_MS = 45 * 60_000;
const HOUR = 3_600_000;
const QUARTER = 900_000;

function record(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/**
 * Brauchbare Testbilder – nur wenn sie zum selben bestätigten ICON-CH1-Lauf
 * gehören wie die gezeigte Prognose und frisch sind. Sonst leer: dann läuft
 * die normale Stundenfolge, Modellläufe werden nie gemischt.
 */
export function usableAdvectFrames(manifest: unknown, forecastRun: string | null, nowMs: number): AdvectFrame[] {
  const m = record(manifest);
  if (!m || m["experimental"] !== true || !forecastRun) return [];
  if (m["run"] !== forecastRun || m["runStatus"] !== "confirmed") return [];
  const generated = typeof m["generatedAt"] === "string" ? Date.parse(m["generatedAt"]) : NaN;
  if (!Number.isFinite(generated) || nowMs - generated > ADVECT_MAX_AGE_MS) return [];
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
  return out;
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
