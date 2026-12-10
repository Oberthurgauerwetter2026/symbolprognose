/**
 * Testvariante «ICON-D2 – 15 Minuten (Test)» (experimentell, nie Standard ohne Freigabe).
 * Liest die getrennte Bildfolge `radar/forecast-d2.json` (scripts/ingest_icon_d2.py):
 * originale 15-Minuten-Felder von ICON-D2, je Bild ein eigener Modellzustand.
 * Sie ersetzt in der Zeitleiste nur den Modellteil ab der Übergabe des Nowcasts
 * bis zum Ende des ICON-D2-Laufs; danach folgt unverändert ICON-CH2.
 * Messung und Nowcast werden nie verändert. Rein und getestet.
 */

export type D2Frame = { t: string; url: string };

export type D2Reason = "no-manifest" | "stale-run" | "no-frames";

export const D2_REASON_TEXT: Record<D2Reason, string> = {
  "no-manifest": "noch keine ICON-D2-Bildfolge vorhanden",
  "stale-run": "ICON-D2-Lauf ist zu alt",
  "no-frames": "ICON-D2-Bildfolge enthält keine brauchbaren Bilder",
};

export type D2Status = {
  active: boolean;
  reason: D2Reason | null;
  run: string | null;
  generatedAt: string | null;
  /** Letztes Bild der Folge. */
  end: string | null;
  /** Ob die Phase der ersten Stunden mit Stationsmessungen abgeglichen wurde. */
  stationPhase: boolean;
};

const QUARTER = 900_000;
/** ICON-D2 rechnet alle 3 h; ein Lauf, der älter ist, gilt nicht mehr als aktuelle Prognose. */
export const D2_MAX_RUN_AGE_MS = 15 * 3_600_000;

function record(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/** Prüft die Bildfolge: bestätigter Lauf, nicht veraltet, lückenlose 15-Minuten-Bilder. */
export function checkD2Manifest(manifest: unknown, nowMs: number): { frames: D2Frame[]; status: D2Status } {
  const m = record(manifest);
  const str = (k: string) => (m && typeof m[k] === "string" ? (m[k] as string) : null);
  const status: D2Status = {
    active: false, reason: null, run: str("run"), generatedAt: str("generatedAt"), end: null,
    stationPhase: m?.["stationPhase"] === true,
  };
  const fail = (reason: D2Reason) => ({ frames: [], status: { ...status, reason } });
  if (!m || m["experimental"] !== true || m["model"] !== "icon-d2" || m["runStatus"] !== "confirmed") return fail("no-manifest");
  const run = status.run ? Date.parse(status.run) : NaN;
  if (!Number.isFinite(run)) return fail("no-manifest");
  if (nowMs - run > D2_MAX_RUN_AGE_MS) return fail("stale-run");
  const out: D2Frame[] = [];
  for (const item of Array.isArray(m["frames"]) ? m["frames"] : []) {
    const f = record(item);
    const t = f?.["t"];
    const url = f?.["url"];
    if (typeof t !== "string" || typeof url !== "string" || !Number.isFinite(Date.parse(t))) continue;
    // Nur der lückenlose Anfang zählt: nie ein Bild über eine Lücke hinweg.
    const last = out[out.length - 1];
    if (last && Date.parse(t) - Date.parse(last.t) !== QUARTER) break;
    out.push({ t, url });
  }
  if (out.length < 4) return fail("no-frames");
  return { frames: out, status: { ...status, active: true, end: out[out.length - 1]?.t ?? null } };
}

type FrameLike = { t: string; source: string; precipUrl?: string };
const isModel = (source: string) => source === "icon-ch1" || source === "icon-ch2";

/**
 * Setzt die ICON-D2-Bilder in die Zeitleiste ein. Übernommen wird ab dem ersten
 * Modellbild (der Übergabe des Nowcasts) – nur wenn ICON-D2 genau dort ein Bild
 * hat – bis zum letzten ICON-D2-Bild; dahinter bleibt die bisherige Prognose
 * (ICON-CH2) unverändert. Passt etwas nicht, bleibt alles, wie es war.
 */
export function mergeD2Frames<T extends FrameLike>(frames: readonly T[], d2: readonly D2Frame[]): T[] {
  const first = frames.findIndex((f) => isModel(f.source));
  const template = frames[first];
  if (!template || d2.length === 0) return [...frames];
  const start = Date.parse(template.t);
  const seq = d2.filter((f) => Date.parse(f.t) >= start);
  const head = seq[0];
  const tail = seq[seq.length - 1];
  if (!head || !tail || Date.parse(head.t) !== start || seq.length < 4) return [...frames];
  const end = Date.parse(tail.t);
  const model = seq.map((f) => ({ ...template, t: f.t, sourceT: f.t, precipUrl: f.url, source: "icon-d2", handover: undefined }) as unknown as T);
  return [...frames.slice(0, first), ...model, ...frames.slice(first).filter((f) => Date.parse(f.t) > end)];
}
