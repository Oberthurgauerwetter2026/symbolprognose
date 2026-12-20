export const RADAR_STEP_MS = 440;
export const RADAR_TRANSITION_MS = 100;
export const RADAR_NOW_HOLD_MS = 700;
export const RADAR_END_HOLD_MS = 1000;

export type PlaybackPosition = { index: number; elapsed: number };

export function playbackDuration(index: number, count: number, nowIndex: number, speed: number) {
  if (index === count - 1) return RADAR_END_HOLD_MS;
  if (index === nowIndex) return RADAR_NOW_HOLD_MS;
  return RADAR_STEP_MS / Math.max(0.25, speed);
}

export function advancePlayback(position: PlaybackPosition, delta: number, count: number, nowIndex: number, speed: number): PlaybackPosition {
  if (count < 2) return { index: 0, elapsed: 0 };
  let index = position.index;
  let elapsed = position.elapsed + Math.max(0, delta);
  let duration = playbackDuration(index, count, nowIndex, speed);
  while (elapsed >= duration) {
    elapsed -= duration;
    index = (index + 1) % count;
    duration = playbackDuration(index, count, nowIndex, speed);
  }
  return { index, elapsed };
}

export function playbackSample(position: PlaybackPosition, times: number[], nowIndex: number, speed: number) {
  const current = times[position.index] ?? 0;
  const next = times[position.index + 1];
  if (next === undefined) return { frameMs: current, renderMs: current, blend: 0 };
  const duration = playbackDuration(position.index, times.length, nowIndex, speed);
  const transition = Math.min(duration, RADAR_TRANSITION_MS / Math.max(0.25, speed));
  const progress = Math.max(0, Math.min(1, (position.elapsed - (duration - transition)) / transition));
  return { frameMs: current, renderMs: current + (next - current) * progress, blend: progress * progress * (3 - 2 * progress) };
}

export type TimelineFrame = { t: string; source?: string; computed?: boolean };

/** Jetzt nur innerhalb der gelieferten Bildfolge; leere Daten sind keine Position 0. */
export function radarNowMs(frames: readonly TimelineFrame[], nowMs: number): number | null {
  const first = frames[0];
  const last = frames[frames.length - 1];
  if (!first || !last) return null;
  const from = Date.parse(first.t);
  const to = Date.parse(last.t);
  if (!Number.isFinite(from) || !Number.isFinite(to) || !Number.isFinite(nowMs)) return null;
  return Math.max(from, Math.min(to, nowMs));
}

export const MEASUREMENT_LOOP_WINDOW_MS = 2 * 60 * 60 * 1000;

/** Nur echte Messungen der letzten zwei Stunden für den kleinen externen Radarloop. */
export function measurementLoopFrames<T extends TimelineFrame>(
  frames: readonly T[],
  windowMs = MEASUREMENT_LOOP_WINDOW_MS,
): T[] {
  const measured = frames.filter((frame) =>
    (frame.source ?? "radar") === "radar" && Number.isFinite(Date.parse(frame.t)),
  );
  const latest = measured.reduce((latestMs, frame) => Math.max(latestMs, Date.parse(frame.t)), -Infinity);
  if (!Number.isFinite(latest)) return [];
  return measured.filter((frame) => {
    const ms = Date.parse(frame.t);
    return ms <= latest && latest - ms <= windowMs;
  });
}

/** Modellübergabe und enger Filmstrip-Massstab beginnen am nächsten :00. */
export function nextModelHour(nowMs: number): number {
  const hour = 3_600_000;
  return (Math.floor(nowMs / hour) + 1) * hour;
}

// Zeitleiste: 5-min-Messraster, Nowcast-Brücke, 15-min-Modellbilder nur
// über die Restzeit bis zur nächsten vollen Stunde, danach strikter
// Stundentakt (ICON liefert Stundensummen, Viertelstunden wären Kopien).
export function buildTimelineSteps(frames: TimelineFrame[], nowMs: number): number[] {
  if (frames.length === 0) return [];
  const times = frames.map((f) => Date.parse(f.t));
  const firstMs = times[0];
  const lastMs = times[times.length - 1];
  const STEP5 = 5 * 60_000;
  const TOL = STEP5 / 2;

  // Nächsten Frame zu targetMs per binärer Suche; null wenn ausserhalb Toleranz.
  const pickNearest = (targetMs: number, tolMs: number): number | null => {
    let lo = 0;
    let hi = times.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid] < targetMs) lo = mid + 1;
      else hi = mid;
    }
    const candidates = [lo];
    if (lo > 0) candidates.push(lo - 1);
    let best = -1;
    let bestDiff = Infinity;
    for (const i of candidates) {
      const d = Math.abs(times[i] - targetMs);
      if (d < bestDiff) {
        bestDiff = d;
        best = i;
      }
    }
    return bestDiff <= tolMs ? best : null;
  };

  const out: number[] = [];
  const push = (ms: number) => {
    if (ms < firstMs || ms > lastMs) return;
    if (out.length > 0 && out[out.length - 1] >= ms) return;
    out.push(ms);
  };

  // Messteil: 5-min-Raster, nur Zeitpunkte mit echtem Frame.
  const startMs = Math.ceil(firstMs / STEP5) * STEP5;
  for (let t = startMs; t <= Math.min(lastMs, nowMs); t += STEP5) {
    const i = pickNearest(t, TOL);
    if (i !== null) push(times[i]);
  }

  // Nowcast (verschobenes Radarbild): 5-min-Schritte bis zur nächsten vollen Stunde.
  let nowcastEnd = nowMs;
  for (const f of frames) {
    if (f.source !== "nowcast") continue;
    const ms = Date.parse(f.t);
    if (ms > nowMs) {
      push(ms);
      nowcastEnd = Math.max(nowcastEnd, ms);
    }
  }

  // Prognoseteil: Ohne Nowcast überbrücken 15-min-Modellbilder nur die
  // Restzeit bis zur nächsten vollen Stunde (exklusiv); danach Stundentakt.
  const QUARTER = 15 * 60_000;
  const Q_TOL = 2 * 60_000;
  const HOUR = 60 * 60_000;
  const HOUR_TOL = 4 * 60_000;
  // Auch nach dem Nowcast: Restzeit bis zur nächsten vollen Stunde mit
  // 15-min-Modellbildern füllen statt leer zu springen.
  let lastQuarterHit = nowcastEnd;
  {
    const nextHour = nextModelHour(nowcastEnd);
    const qEnd = Math.min(lastMs, nextHour);
    for (let t = Math.ceil((nowcastEnd + 1) / QUARTER) * QUARTER; t < qEnd; t += QUARTER) {
      const i = pickNearest(t, Q_TOL);
      if (i !== null && times[i] > nowcastEnd && frames[i].source !== "nowcast") {
        push(times[i]);
        lastQuarterHit = times[i];
      }
    }
  }
  const startFc = Math.ceil((lastQuarterHit + 1) / HOUR) * HOUR;
  for (let h = startFc; h <= lastMs; h += HOUR) {
    const i = pickNearest(h, HOUR_TOL);
    if (i === null) continue;
    if (times[i] > nowMs) push(times[i]);
    // Testvarianten: berechnete Zwischenbilder dieser Stunde bzw. originale
    // Viertelstundenfelder von ICON-D2 (sonst gibt es keine).
    for (let j = i + 1; j < frames.length && times[j] < h + HOUR; j++) {
      if ((frames[j].computed || frames[j].source === "icon-d2") && times[j] > nowMs) push(times[j]);
    }
  }

  if (out.length === 0) out.push(firstMs);
  return out;
}

// ===================== Fliessende Wiedergabe (App-Radar) =====================
// Die Zeit läuft stufenlos und innerhalb eines Schritts streng linear: eine
// Modellstunde dauert 1400 ms, kürzere Schritte entsprechend kürzer. Die Uhr
// hält zwischen den Schritten nicht an; nur das Bild einer Modellstunde ruht
// kurz (fluidPace), damit der echte Modellzustand sichtbar ist.

export const FLUID_HOUR_MS = 1400;
/** Anteil eines Stundenschritts, den das Bild am Anfang und am Ende ruht. */
export const FLUID_DWELL = 0.2;

/**
 * Bildgewicht eines Stundenübergangs aus dem linearen Zeitfortschritt:
 * erst ruht die Ausgangsstunde, dann gleitet das Bild weich zur Zielstunde
 * und kommt dort an, bevor der Schritt endet. Exakt 0 und 1 an den Rändern.
 */
export function fluidPace(progress: number): number {
  const t = Math.max(0, Math.min(1, (progress - FLUID_DWELL) / (1 - 2 * FLUID_DWELL)));
  return t * t * (3 - 2 * t);
}
/** Nur Schritte von Modellstunden-Länge ruhen; kurze Mess- und Nowcast-Schritte laufen linear. */
export function fluidPaced(spanMs: number): boolean {
  return spanMs > 20 * 60_000;
}
export const FLUID_QUARTER_MS = 400;
export const FLUID_FIVE_MIN_MS = 200;
export const FLUID_END_HOLD_MS = 1000;
export const FLUID_SPEEDS = [0.5, 1, 2, 4] as const;

export type FluidState = { ms: number; hold: number };

/** Echtzeit für einen Schritt der Zeitleiste mit der Datenspanne `spanMs`. */
export function fluidStepDuration(spanMs: number, speed: number, hourMs: number = FLUID_HOUR_MS, quarterMs: number = FLUID_QUARTER_MS): number {
  const base = spanMs <= 7.5 * 60_000 ? FLUID_FIVE_MIN_MS : spanMs <= 20 * 60_000 ? quarterMs : hourMs;
  return base / Math.max(0.25, speed);
}

/** Abschnitt der Zeitleiste, in dem `ms` liegt, samt linearem Fortschritt 0…1. */
export function fluidSegment(steps: readonly number[], ms: number): { index: number; progress: number } {
  const n = steps.length;
  if (n === 0) return { index: 0, progress: 0 };
  const first = steps[0] ?? 0;
  const last = steps[n - 1] ?? first;
  if (n === 1 || ms <= first) return { index: 0, progress: 0 };
  if (ms >= last) return { index: n - 1, progress: 0 };
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((steps[mid] ?? 0) <= ms) lo = mid;
    else hi = mid;
  }
  const a = steps[lo] ?? 0;
  const b = steps[lo + 1] ?? a;
  return { index: lo, progress: b > a ? (ms - a) / (b - a) : 0 };
}

/** Zeit um `delta` Echtzeit-ms weiterführen; am Ende kurz halten, dann von vorn. */
export function advanceFluid(
  state: FluidState, delta: number, steps: readonly number[], speed: number,
  hourMs: number = FLUID_HOUR_MS, quarterMs: number = FLUID_QUARTER_MS,
  /** Nur Testvariante «Hybrid»: eigene Dauer der 5-Minuten-Schritte ab `fromMs` (Nowcast); Messung bleibt unberührt. */
  nowcast: { fromMs: number; fiveMs: number } | null = null,
): FluidState {
  const n = steps.length;
  if (n < 2) return { ms: steps[0] ?? state.ms, hold: 0 };
  const first = steps[0] ?? 0;
  const last = steps[n - 1] ?? first;
  let ms = Math.max(first, Math.min(last, state.ms));
  let hold = state.hold;
  let left = Math.max(0, delta);
  for (let guard = 0; guard < 4 * n && left > 0; guard++) {
    if (ms >= last) {
      const wait = FLUID_END_HOLD_MS - hold;
      if (left < wait) return { ms: last, hold: hold + left };
      left -= wait;
      hold = 0;
      ms = first;
      continue;
    }
    const { index } = fluidSegment(steps, ms);
    const a = steps[index] ?? ms;
    const b = steps[index + 1] ?? last;
    const duration = nowcast && a >= nowcast.fromMs && b - a <= 7.5 * 60_000
      ? nowcast.fiveMs / Math.max(0.25, speed)
      : fluidStepDuration(b - a, speed, hourMs, quarterMs);
    const rate = (b - a) / duration;
    const need = (b - ms) / rate;
    if (left < need) return { ms: ms + left * rate, hold: 0 };
    left -= need;
    ms = b;
  }
  return { ms, hold };
}

/** Geteilte Abspielzeit: Karte und Zeitleiste lesen sie ohne Neuaufbau der Seite. */
export type Playhead = {
  get(): number | null;
  set(ms: number | null): void;
  subscribe(listener: () => void): () => void;
};

export function createPlayhead(): Playhead {
  let value: number | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(ms) {
      if (ms === value) return;
      value = ms;
      listeners.forEach((l) => l());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/** Prognoseanimation: fliessende Zwischenbilder oder nur die unveränderten Modellraster. */
export type ForecastAnimationMode = "fluid" | "hybrid" | "hybrid-local" | "d2" | "sequence" | "advect" | "natural" | "hold" | "original";
export const FORECAST_ANIMATION_KEY = "radar.forecastAnimation";
export const FORECAST_ANIMATION_OPTIONS: readonly { value: ForecastAnimationMode; label: string }[] = [
  // Standard (Nutzerentscheid 10.12.2026): originale 15-Minuten-Felder von ICON-D2, danach ICON-CH2.
  { value: "d2", label: "ICON-D2 – Native 15 Minuten" },
  { value: "hybrid", label: "Hybrid" },
  { value: "original", label: "Original-Modellstunden" },
  // «hybrid-local» und die übrigen Versuche bleiben im Code, werden aber nicht angeboten.
];
/**
 * ICON-D2 als Standard (Nutzerentscheid 10.12.2026); fehlt dessen Bildfolge, läuft Hybrid.
 * Eine ausdrücklich gespeicherte Wahl bleibt erhalten.
 */
export const FORECAST_ANIMATION_DEFAULT: ForecastAnimationMode = "d2";
/** Gespeicherte Wahl lesen; alles Unbekannte fällt auf den Standard zurück. */
export function parseForecastAnimation(raw: string | null | undefined): ForecastAnimationMode {
  return FORECAST_ANIMATION_OPTIONS.find((o) => o.value === raw)?.value ?? FORECAST_ANIMATION_DEFAULT;
}
/**
 * Original-Modus: Die Zeit liegt immer genau auf einem echten Zeitschritt
 * (dem laufenden), nie dazwischen – so entsteht kein zeitlich gemischtes Bild.
 */
export function originalStepMs(steps: readonly number[], ms: number): number {
  if (steps.length === 0) return ms;
  return steps[fluidSegment(steps, ms).index] ?? ms;
}

// ===================== «Klar»: Modellbild halten, dann kurz wechseln =====================
// Testvariante: Das unveränderte Modellraster steht den grössten Teil des
// Schritts, erst am Ende blendet es kurz zum nächsten. Keine Dauermischung,
// keine Weichzeichnung, keine Bewegungsvektoren.

/** Dauer eines Stundenschritts in der Variante «Klar» bei 1×. */
export const HOLD_HOUR_MS = 800;
/** Wählbare Übergangsdauern (ms bei 1×) am Ende des Stundenschritts. */
export const HOLD_TRANSITIONS = [100, 180, 250] as const;
export const HOLD_TRANSITION_DEFAULT = 180;
export const HOLD_TRANSITION_KEY = "radar.holdTransitionMs";
export function parseHoldTransition(raw: string | null | undefined): number {
  const n = Number(raw);
  return (HOLD_TRANSITIONS as readonly number[]).includes(n) ? n : HOLD_TRANSITION_DEFAULT;
}
/** Nur Modellschritte (länger als das 5-Minuten-Raster von Messung und Nowcast) werden gehalten. */
export function holdApplies(spanMs: number): boolean {
  return spanMs > 7.5 * 60_000;
}
/**
 * Bildgewicht des nächsten Rasters: 0 (reines Originalraster), bis nur noch
 * der Übergangsanteil des Schritts bleibt, dann weich auf 1.
 */
export function holdWeight(progress: number, transitionMs: number): number {
  const f = Math.max(0.01, Math.min(1, transitionMs / HOLD_HOUR_MS));
  const t = Math.max(0, Math.min(1, (progress - (1 - f)) / f));
  return t * t * (3 - 2 * t);
}
/**
 * Zeit des tatsächlich gezeigten Modellzustands: das gehaltene Raster, ab der
 * Mitte des kurzen Übergangs das nächste. Kurze Schritte behalten ihre Zeit.
 */
export function holdShownMs(steps: readonly number[], ms: number, transitionMs: number): number {
  const { index, progress } = fluidSegment(steps, ms);
  const a = steps[index];
  const b = steps[index + 1];
  if (a === undefined || b === undefined || !holdApplies(b - a)) return ms;
  return holdWeight(progress, transitionMs) >= 0.5 ? b : a;
}

// ===================== «Natürlich»: Menge mischen, Phase eindeutig =====================
// Testvariante nach dem Vorbild von Wetterring: Das Modellraster steht die
// erste Hälfte des Schritts unverändert, danach gehen die Niederschlagsmengen
// (mm/h) der beiden Raster ineinander über und werden erst dann eingefärbt.
// Der Übergang ist ein fester Anteil des Schritts und folgt damit dem echten
// Zeitabstand der Bilder. Keine Weichzeichnung, keine Bewegungsvektoren.

/** Anteil des Schritts, den das unveränderte Raster am Anfang steht. */
export const NATURAL_HOLD = 0.5;
/** Bildgewicht des nächsten Rasters: 0 während des Haltens, dann weich auf 1. */
export function naturalWeight(progress: number): number {
  const t = Math.max(0, Math.min(1, (progress - NATURAL_HOLD) / (1 - NATURAL_HOLD)));
  return t * t * (3 - 2 * t);
}
/** Zeit des überwiegend gezeigten Modellzustands; 5-Minuten-Schritte behalten ihre Zeit. */
export function naturalShownMs(steps: readonly number[], ms: number): number {
  const { index, progress } = fluidSegment(steps, ms);
  const a = steps[index];
  const b = steps[index + 1];
  if (a === undefined || b === undefined || !holdApplies(b - a)) return ms;
  return naturalWeight(progress) >= 0.5 ? b : a;
}

// ===================== «Bildsequenz»: Modellstunden als Einzelbilder =====================
// Testvariante nach dem Vorbild von SRF Meteo: Jede Modellstunde steht als
// unverändertes Originalraster und wechselt hart zur nächsten – keinerlei
// zeitliche Mischung. Gilt nur für Modellschritte; Messung und Nowcast
// (5-Minuten-Schritte) laufen unverändert wie im Modus «Fliessend».

/** Wählbare Dauer einer Modellstunde (ms bei 1×). */
export const SEQUENCE_STEPS = [250, 300, 350] as const;
export const SEQUENCE_STEP_DEFAULT = 300;
export const SEQUENCE_STEP_KEY = "radar.sequenceStepMs";
export function parseSequenceStep(raw: string | null | undefined): number {
  const n = Number(raw);
  return (SEQUENCE_STEPS as readonly number[]).includes(n) ? n : SEQUENCE_STEP_DEFAULT;
}
/** Bildgewicht des nächsten Rasters: Modellschritte nie gemischt, kurze Schritte unverändert linear. */
export function sequenceWeight(spanMs: number, progress: number): number {
  return holdApplies(spanMs) ? 0 : progress;
}
/** Gezeigter Zustand: in Modellschritten das stehende Raster, sonst die laufende Zeit. */
export function sequenceShownMs(steps: readonly number[], ms: number): number {
  const { index } = fluidSegment(steps, ms);
  const a = steps[index];
  const b = steps[index + 1];
  if (a === undefined || b === undefined || !holdApplies(b - a)) return ms;
  return a;
}

// ===================== «Natürlich – Advektion Test» =====================
// Experimentelle Testvariante: wie die Bildsequenz hart geschaltete Einzelbilder,
// zwischen den unveränderten Originalstunden aber – wo der Höhenwind die
// Verlagerung belegt – drei im Import berechnete Zwischenbilder (+15/+30/+45 min).
// Die Stunde dauert gleich lang wie in der Bildsequenz; ein Zwischenbild also
// ein Viertel davon. Keine Überblendung, keine Bewegungsschätzung im Browser.

/** Dauer eines Viertelstundenbildes, wenn eine Modellstunde `hourMs` dauert. */
export function advectQuarterMs(hourMs: number): number {
  return hourMs / 4;
}

// ===================== «Natürlich – Hybrid Test» =====================
// Experimentelle Testvariante für die ganze Zukunft der Zeitleiste:
// - Messung: unverändert (fliessend wie im Standard).
// - Nowcast: die originalen 5-Minuten-Bilder als harte Einzelbilder.
// - Modell: durchgehend 15-Minuten-Zustände. Wo der Import Zwischenbilder
//   liefert (Verlagerung oder Mengeninterpolation), werden sie hart geschaltet;
//   sonst mischt die Grafikkarte nur die Regenmengen der beiden Modellstunden
//   in Viertelschritten und färbt danach ein – nie Farben oder Deckkraft.
// - Nie über einen Wechsel der Datenquelle hinweg (Nowcast→Modell, CH1→CH2).
// Der Rhythmus folgt der Datenzeit: eine Modellstunde dauert vier Viertelbilder.

/** Wählbare Dauer eines 15-Minuten-Zustands (ms bei 1×). */
export const HYBRID_QUARTERS = [100, 150, 200] as const;
export const HYBRID_QUARTER_DEFAULT = 150;
export const HYBRID_QUARTER_KEY = "radar.hybridQuarterMs";
export function parseHybridQuarter(raw: string | null | undefined): number {
  const n = Number(raw);
  return (HYBRID_QUARTERS as readonly number[]).includes(n) ? n : HYBRID_QUARTER_DEFAULT;
}
/** Dauer einer Modellstunde: vier Viertelbilder. */
export function hybridHourMs(quarterMs: number): number {
  return quarterMs * 4;
}
/**
 * Dauer eines 5-Minuten-Nowcastbildes. Streng proportional wäre ein Drittel
 * des Viertelbildes – zu kurz, um ein Einzelbild zu erkennen; darum etwas
 * kürzer als das Viertelbild, aber nie unter 80 ms.
 */
export function hybridNowcastMs(quarterMs: number): number {
  return Math.max(80, Math.round(quarterMs * 0.8));
}
const FIVE_MIN_SPAN = 7.5 * 60_000;
const QUARTER_SPAN = 20 * 60_000;
/**
 * Bildgewicht des nächsten Zustands. `from`/`to` sind die Datenquellen der
 * beiden Schritte. Messung→Messung bleibt fliessend; alles mit Nowcast und
 * jeder Quellenwechsel ist ein harter Wechsel; berechnete Viertelbilder werden
 * hart geschaltet; ganze Modellstunden derselben Quelle gehen in Viertelschritten über.
 */
export function hybridWeight(spanMs: number, progress: number, from: string | undefined, to: string | undefined): number {
  if (from !== to) return 0;
  if (spanMs <= FIVE_MIN_SPAN) return from === "radar" ? progress : 0;
  if (from === "radar" || from === "nowcast") return 0;
  if (spanMs <= QUARTER_SPAN) return 0;
  return Math.min(3, Math.max(0, Math.floor(progress * 4))) / 4;
}
/** Zeit des tatsächlich gezeigten Zustands (für die Uhr). */
export function hybridShownMs(steps: readonly number[], ms: number, sources: readonly (string | undefined)[]): number {
  const { index, progress } = fluidSegment(steps, ms);
  const a = steps[index];
  const b = steps[index + 1];
  if (a === undefined || b === undefined) return ms;
  const from = sources[index];
  if (from === "radar" && sources[index + 1] === "radar") return ms;
  return a + (b - a) * hybridWeight(b - a, progress, from, sources[index + 1]);
}
