/**
 * Testvariante «ICON-D2 – Native 15 Minuten» (experimentell, nie Standard ohne Freigabe).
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
  if (!m || m["model"] !== "icon-d2" || m["runStatus"] !== "confirmed") return fail("no-manifest");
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
const isModel = (source: string) => source === "icon-ch1" || source === "icon-ch2" || source === "icon-d2";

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

/**
 * Getrennte Nowcast-Testbilder (`radar/nowcast-test.json`, scripts/ingest_radar.py):
 * Radarzug mit per Rückblick geprüfter Geschwindigkeit. `factor` 1 = voller Radarvektor.
 */
export type NowcastTest = { sourceT: string; factor: number; lookbackMin: number | null; frames: D2Frame[] };

export function checkNowcastTest(manifest: unknown): NowcastTest | null {
  const m = record(manifest);
  if (!m || m["method"] !== "speed-lookback") return null;
  const sourceT = m["sourceT"];
  const factor = m["factor"];
  if (typeof sourceT !== "string" || !Number.isFinite(Date.parse(sourceT))) return null;
  if (typeof factor !== "number" || !(factor >= 0 && factor <= 1)) return null;
  const frames: D2Frame[] = [];
  for (const item of Array.isArray(m["frames"]) ? m["frames"] : []) {
    const f = record(item);
    const t = f?.["t"];
    const url = f?.["precipUrl"];
    if (typeof t === "string" && typeof url === "string" && Number.isFinite(Date.parse(t))) frames.push({ t, url });
  }
  if (frames.length === 0) return null;
  const look = m["lookbackMin"];
  return { sourceT, factor, lookbackMin: typeof look === "number" ? look : null, frames };
}

type NowcastLike = FrameLike & { sourceT?: string };

/**
 * Tauscht die Bilder der Nowcast-Schritte gegen die Testbilder – nur wenn diese
 * von genau derselben Messung ausgehen und jeden Nowcast-Schritt abdecken;
 * sonst bleibt der Standard-Nowcast vollständig (nie gemischt).
 */
export function mergeTestNowcast<T extends NowcastLike>(frames: readonly T[], test: NowcastTest | null): { frames: T[]; applied: boolean } {
  const steps = frames.filter((f) => f.source === "nowcast");
  if (!test || steps.length === 0) return { frames: [...frames], applied: false };
  const base = Date.parse(test.sourceT);
  const byTime = new Map(test.frames.map((f) => [Date.parse(f.t), f.url]));
  const fits = steps.every((f) => f.sourceT !== undefined && Date.parse(f.sourceT) === base && byTime.has(Date.parse(f.t)));
  if (!fits) return { frames: [...frames], applied: false };
  return {
    frames: frames.map((f) => (f.source === "nowcast" ? { ...f, precipUrl: byTime.get(Date.parse(f.t)) as string } : f)),
    applied: true,
  };
}

/** Diagnosetext des freigegebenen Standard-Nowcasts (einziges Verfahren auf der Karte). */
export const NOWCAST_STANDARD_TEXT = "Nowcast: messgestützt aus dem Radar (Radarzug mit gemessener Entwicklung, 5 Minuten) bis zur vollen Stunde, dann ICON-D2";

/** Klartext der Nowcast-Testmethode (nur intern, nicht auf der Karte). */
export function nowcastMethodText(test: NowcastTest | null, applied: boolean): string {
  if (!test) return "Nowcast: Standard (Radarzug, 5 Minuten) – noch keine Testbilder vorhanden";
  if (!applied) return "Nowcast: Standard (Radarzug, 5 Minuten) – Testbilder passen nicht zur letzten Messung";
  if (test.factor === 1) return "Nowcast: Radarzug mit vollem Vektor (Rückblick bestätigt), 5 Minuten";
  if (test.factor === 0) return "Nowcast: Niederschlag ortsfest (Rückblick: kein Zug), 5 Minuten";
  return `Nowcast: Radarzug mit ${Math.round(test.factor * 100)} % der Geschwindigkeit (Rückblick), 5 Minuten`;
}

/** Keep native D2 quarter hours and source identity in the shared radar payload. */
export function radarModelSource(source: string | undefined): "icon-ch1" | "icon-ch2" | "icon-d2" {
  return source === "icon-d2" ? "icon-d2" : source === undefined || source === "icon-ch1" ? "icon-ch1" : "icon-ch2";
}
export function radarModelSlot(tMs: number, nativeD2: boolean): boolean {
  return new Date(tMs).getUTCMinutes() % (nativeD2 ? 15 : 60) === 0;
}
