import { useEffect, useRef } from "react";
import L from "leaflet";
import { useMap } from "react-leaflet";
import { toast } from "sonner";
import { attachCanvasZoomAnim, detachCanvasZoomAnim } from "./canvas-zoom-anim";
import { fluidPace, fluidPaced, fluidSegment, holdApplies, holdWeight, hybridWeight, naturalWeight, sequenceWeight, type Playhead } from "./radar-playback";
import { SCALE, SNOW_SCALE, SLEET_SCALE, FZRA_SCALE, phaseFromAlpha } from "@/lib/radar-palette";
import { roundFieldContours } from "@/lib/field-contours";
import type { ContourReply, ContourRequest } from "@/lib/field-contours.worker";
import { attenuateRadarBand } from "@/lib/radar-nowcast";
import {
  createMask, maskCode, PHASE_FZRA, PHASE_RAIN, PHASE_SLEET, PHASE_SNOW, type PrecipMaskStore,
} from "@/lib/precip-particles";
import { frameRate, outsideWindow, textureWindow } from "@/lib/texture-window";

/**
 * Fliessende Niederschlagsebene des App-Radars. Die Radarbilder werden einmal
 * in Stufenfelder zerlegt und als Texturen auf die Grafikkarte geladen; ein
 * Shader mischt die Felder zweier Zeitschritte stufenlos, färbt erst danach
 * ein und zeichnet jedes Bild neu. So wandern die Kanten zwischen den Stunden,
 * statt dass zwei Bilder übereinander durchscheinen. Zwischen zwei
 * Modellstunden ruht das Bild kurz auf der echten Stunde; unterwegs mischt
 * der Shader zusätzlich ein weichgezeichnetes Feld bei, damit Flächen von den
 * Rändern her wachsen und schrumpfen, statt als Ganzes die Stufe zu wechseln.
 * Was in beiden Stunden regnet, bleibt dabei mindestens so stark wie die
 * schwächere der beiden (Kernschutz). Grundkarte, Orte und
 * Grenzen sind eigene Ebenen und bleiben unberührt.
 */

export type FluidBounds = { minLat: number; maxLat: number; minLon: number; maxLon: number };
export type FluidStep = {
  ms: number;
  url: string | null;
  bounds: FluidBounds;
  factor: number;
  phaseUrl: string | null;
  phaseBounds: FluidBounds | null;
  /** Datenquelle des Schritts (radar, nowcast, icon-ch1, icon-ch2) – nur von «Hybrid» gelesen. */
  source?: string;
};
/** Auskunft für die Wiedergabe: Sind beide Bilder eines Abschnitts geladen? */
export type FluidGate = { ready: (index: number) => boolean };
/** Messwerte der Grafik-Ebene (nur zur Anzeige im Zahnrad-Menü der Hybrid-Testvariante). */
export type FluidStats = {
  textures: number; peak: number; megabytes: number; fps: number; slow: number;
  loadMs: number; waits: number; firstMs: number | null; total: number;
};

type Display = { mmh: number; rgb: [number, number, number]; a: number }[];
type Tex = {
  tex: WebGLTexture;
  w: number;
  h: number;
  forecast: boolean;
  /** Mit weichem Übergangsfeld (braucht nur «Fliessend»). */
  soft: boolean;
  /** Halb aufgelöste Kopie für das Abbild der Flocken- und Tropfenflächen. */
  cw: number;
  ch: number;
  band: Uint8Array;
  phase: Uint8Array;
};

const N = SCALE.length;
const BAND_UNIT = Math.floor(255 / N);
const ROWS = 32;
const MASK_CELL = 6;
const MAX_SCALE = 2;
/** Radius (Bildpunkte) des weichen Übergangsfelds der Prognosebilder. */
const SOFT_RADIUS = 5;
/** Höchster Anteil des weichen Felds, erreicht in der Mitte des Übergangs. */
const SOFT_PEAK = 0.7;

/** Zweifacher Kastenfilter (≈ Dreieck) über ein Stufenfeld, Ränder gespiegelt begrenzt. */
function softField(src: Uint8Array, w: number, h: number, r: number): Float32Array {
  const a = Float32Array.from(src);
  const b = new Float32Array(w * h);
  const pass = (from: Float32Array, to: Float32Array, len: number, lines: number, stride: number, lineStride: number) => {
    for (let l = 0; l < lines; l++) {
      const base = l * lineStride;
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += from[base + Math.max(0, Math.min(len - 1, k)) * stride]!;
      for (let i = 0; i < len; i++) {
        to[base + i * stride] = sum / (2 * r + 1);
        sum += from[base + Math.min(len - 1, i + r + 1) * stride]! - from[base + Math.max(0, i - r) * stride]!;
      }
    }
  };
  for (let n = 0; n < 2; n++) {
    pass(a, b, w, h, 1, w);
    pass(b, a, h, w, w, 1);
  }
  return a;
}
// Auch die getrennte Testbildfolge sind Prognosebilder: roh, ohne die 3×3-Glättung der Messbilder.
const isForecastUrl = (u: string) => u.includes("/forecast/") || u.includes("/forecast-advect/");

// Das ortsfeste Phasenfeld deckt die ganze Karte: Es hat keine Niederschlagskonturen.
const isPhaseFieldUrl = (u: string) => {
  try { return decodeURIComponent(u).includes("/phase/"); } catch { return u.includes("/phase/"); }
};

export function fluidRenderingSupported(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    if (!gl) return false;
    const hp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
    const ok = !!hp && hp.precision > 0 && gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS) >= 4;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return ok;
  } catch {
    return false;
  }
}

const VERT = `
attribute vec2 aPos;
attribute vec2 aLL;
varying vec2 vLL;
void main() { vLL = aLL; gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAG = `
precision highp float;
#define N ${N}
varying vec2 vLL;
uniform sampler2D uA, uB, uPA, uPB;
uniform vec4 uBA, uBB, uBPA, uBPB;
uniform vec2 uSA, uSB, uSPA, uSPB;
uniform float uFA, uFB, uW, uPW, uHasB, uFactor, uK, uStrong, uSoft, uPhys, uNoPhase;
uniform float uT[N];
uniform vec3 uRain[N];
uniform float uAlpha[N];
uniform vec3 uSleet[2];
uniform vec3 uSnow[2];
uniform vec3 uFz[2];

vec2 pix(vec4 b, vec2 size) {
  return vec2((vLL.x - b.x) / b.z * (size.x - 1.0), (b.y - vLL.y) / b.w * (size.y - 1.0));
}
bool inside(vec2 f, vec2 size) {
  return f.x >= 0.0 && f.y >= 0.0 && f.x <= size.x - 1.0 && f.y <= size.y - 1.0;
}
float tap(sampler2D t, vec2 size, vec2 f) {
  return texture2D(t, (f + 0.5) / size).r * uK;
}
// Rein bilinear: Prognosekanten ohne zusätzliche Körnung (Nutzerwunsch).
float sampleBand(sampler2D t, vec2 size, vec2 f, bool forecast) {
  return tap(t, size, f);
}
// Entspricht attenuateRadarBand.
float atten(float band) {
  if (uFactor >= 1.0 || band <= 0.0) return band;
  if (uFactor <= 0.0) return 0.0;
  float upper = clamp(ceil(band), 1.0, float(N));
  float lo = 0.0;
  float hi = 0.0;
  for (int i = 0; i < N; i++) {
    if (float(i) == upper - 2.0) lo = uT[i];
    if (float(i) == upper - 1.0) hi = uT[i];
  }
  float value = (lo + (hi - lo) * (band - upper + 1.0)) * uFactor;
  if (value < uT[0]) return 0.0;
  for (int i = 1; i < N; i++) {
    if (value < uT[i]) return float(i) + (value - uT[i - 1]) / (uT[i] - uT[i - 1]);
  }
  return float(N);
}
// Stufenwert (stetig) in Niederschlagsmenge mm/h und zurück, stückweise linear
// zwischen den Stufengrenzen – dieselbe Zuordnung wie in atten.
float toMm(float band) {
  if (band <= 0.0) return 0.0;
  float upper = clamp(ceil(band), 1.0, float(N));
  float lo = 0.0;
  float hi = 0.0;
  for (int i = 0; i < N; i++) {
    if (float(i) == upper - 2.0) lo = uT[i];
    if (float(i) == upper - 1.0) hi = uT[i];
  }
  return lo + (hi - lo) * (min(band, float(N)) - upper + 1.0);
}
float toBand(float v) {
  if (v < uT[0]) return v / uT[0];
  for (int i = 1; i < N; i++) {
    if (v < uT[i]) return float(i) + (v - uT[i - 1]) / (uT[i] - uT[i - 1]);
  }
  return float(N);
}
vec2 phaseOf(sampler2D t, vec4 b, vec2 size) {
  vec2 f = clamp(pix(b, size), vec2(0.0), size - 1.0);
  return texture2D(t, (f + 0.5) / size).gb;
}
void main() {
  float w = uHasB > 0.5 ? uW : 0.0;
  float a = 0.0;
  float b = 0.0;
  float sa = 0.0;
  float sb = 0.0;
  vec2 fa = pix(uBA, uSA);
  if (inside(fa, uSA)) {
    a = sampleBand(uA, uSA, fa, uFA > 0.5);
    if (uSoft > 0.0) sa = texture2D(uA, (fa + 0.5) / uSA).a * uK;
  }
  if (w > 0.0) {
    vec2 fb = pix(uBB, uSB);
    if (inside(fb, uSB)) {
      b = sampleBand(uB, uSB, fb, uFB > 0.5);
      if (uSoft > 0.0) sb = texture2D(uB, (fb + 0.5) / uSB).a * uK;
    }
  }
  float v = (1.0 - w) * a + w * b;
  float pw = uPW;
  if (uPhys > 0.5 && w > 0.0) {
    // «Natürlich»: Mengen (mm/h) mischen, erst danach einfärben. Die Phase
    // kommt ungemischt von der Stunde, die an diesem Ort mehr beiträgt.
    float ma = (1.0 - w) * toMm(a);
    float mb = w * toMm(b);
    v = toBand(ma + mb);
    pw = mb > ma ? 1.0 : 0.0;
  } else if (uSoft > 0.0 && w > 0.0) {
    // Unterwegs wandern die Kanten des weichen Felds; was in beiden Stunden
    // fällt, bleibt mindestens so stark wie die schwächere Stunde.
    float soft = (1.0 - w) * mix(a, sa, uSoft) + w * mix(b, sb, uSoft);
    v = max(soft, min(a, b));
  }
  v = atten(v);
  if (v < 0.5) discard;
  float band = clamp(floor(v + 0.5), 1.0, float(N));
  vec3 rain = uRain[0];
  float alpha = uAlpha[0];
  for (int i = 0; i < N; i++) {
    if (float(i) == band - 1.0) { rain = uRain[i]; alpha = uAlpha[i]; }
  }
  vec2 ph = mix(phaseOf(uPA, uBPA, uSPA), phaseOf(uPB, uBPB, uSPB), pw);
  float strong = band >= uStrong ? 1.0 : 0.0;
  vec3 sleet = mix(uSleet[0], uSleet[1], strong);
  vec3 snow = mix(uSnow[0], uSnow[1], strong);
  vec3 rgb;
  float s = ph.x;
  if (uNoPhase > 0.5) rgb = rain;
  else if (ph.y >= 0.5) rgb = mix(uFz[0], uFz[1], strong);
  else if (s <= 0.15) rgb = rain;
  else if (s >= 0.85) rgb = snow;
  else if (s < 0.5) rgb = mix(rain, sleet, smoothstep(0.15, 0.35, s));
  else rgb = mix(sleet, snow, smoothstep(0.65, 0.85, s));
  gl_FragColor = vec4(rgb * alpha, alpha);
}
`;

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    console.error("Radar-Shader:", gl.getShaderInfoLog(sh));
    return null;
  }
  return sh;
}

const rgb01 = (c: readonly [number, number, number]) => [c[0] / 255, c[1] / 255, c[2] / 255];
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpBounds = (a: FluidBounds, b: FluidBounds, t: number): FluidBounds => ({
  minLat: lerp(a.minLat, b.minLat, t), maxLat: lerp(a.maxLat, b.maxLat, t),
  minLon: lerp(a.minLon, b.minLon, t), maxLon: lerp(a.maxLon, b.maxLon, t),
});

export function RadarFluidLayer({
  steps, playhead, scale, opacity, maskStore, gate, onFailure, original = false, holdMs = null,
  natural = false, intensityOnly = false, sequence = false, hybrid = false, stats,
}: {
  /** Messwerte zum Auslesen (Texturen, Speicher, Bildrate) – verändert die Darstellung nicht. */
  stats?: { current: (() => FluidStats) | null };
  /** Variante «Natürlich»: Raster halten, dann Niederschlagsmengen mischen
   *  und erst danach einfärben; Phase ungemischt, ohne Weichzeichnung. */
  natural?: boolean;
  /** Variante «Bildsequenz»: Modellstunden als unveränderte Einzelbilder ohne Mischung. */
  sequence?: boolean;
  /** Testvariante «Natürlich – Hybrid»: Nowcast und berechnete Viertelbilder
   *  hart, ganze Modellstunden als Mengenmischung in Viertelschritten. */
  hybrid?: boolean;
  /** Vergleichsansicht: nur die Intensität, ohne Phasenfarben. */
  intensityOnly?: boolean;
  steps: FluidStep[];
  playhead: Playhead;
  scale: Display;
  opacity: number;
  maskStore: PrecipMaskStore | null;
  gate: { current: FluidGate | null };
  /** Grafikkarte nicht nutzbar: Die Karte fällt auf die bisherige Darstellung zurück. */
  onFailure: () => void;
  /** «Original-Modellstunden»: nie zwei Zeitschritte mischen, auch nicht beim
   *  Ziehen des Zeitreglers — gezeichnet wird allein das Bild des Zeitschritts. */
  original?: boolean;
  /** Variante «Klar»: Modellraster halten und erst in den letzten `holdMs`
   *  (von 800 ms) zum nächsten wechseln; ohne Weichzeichnung. */
  holdMs?: number | null;
}) {
  const map = useMap();
  const props = useRef({ steps, scale, opacity, maskStore, onFailure, original, holdMs, natural, intensityOnly, sequence, hybrid });
  props.current = { steps, scale, opacity, maskStore, onFailure, original, holdMs, natural, intensityOnly, sequence, hybrid };
  const api = useRef<{ draw: () => void; stepsChanged: () => void; modeChanged: () => void } | null>(null);

  useEffect(() => {
    const owner = {};
    const cv = L.DomUtil.create("canvas", "radar-canvas") as HTMLCanvasElement;
    cv.style.position = "absolute";
    cv.style.pointerEvents = "none";
    cv.style.willChange = "transform";
    cv.style.zIndex = "460";
    cv.style.filter = "contrast(1.05)";
    map.getPanes().overlayPane.appendChild(cv);

    let gl: WebGLRenderingContext | null = null;
    let prog: WebGLProgram | null = null;
    let buf: WebGLBuffer | null = null;
    let loc: Record<string, WebGLUniformLocation | null> = {};
    let disposed = false;
    let raf = 0;
    let maskKey = "";
    const cache = new Map<string, Tex | "failed">();
    const loading = new Set<string>();
    const queue: string[] = [];
    const tries = new Map<string, number>();
    const timers = new Set<ReturnType<typeof setTimeout>>();
    // Speicherfenster (nur «Hybrid»): Texturen rund um die gezeigte Zeit, der Rest
    // wird nur in den Browser-Zwischenspeicher geholt und bei Bedarf aufgebaut.
    let stepUrls: (string | null)[][] = [];
    let windowAt = -1;
    const warm: string[] = [];
    const warmed = new Set<string>();
    let warming = 0;
    const mounted = performance.now();
    const meter = { peak: 0, waits: 0, wasReady: true, first: null as number | null, loads: [] as number[], draws: [] as number[] };
    const colorBand = new Map<number, number>();
    const scratch = document.createElement("canvas");
    const thresholds = SCALE.map((s) => s.mmh);
    const verts = new Float32Array((ROWS + 1) * 2 * 4);

    const init = (): boolean => {
      gl = cv.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
      if (!gl) return false;
      const vs = compile(gl, gl.VERTEX_SHADER, VERT);
      const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
      prog = gl.createProgram();
      if (!vs || !fs || !prog) return false;
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.bindAttribLocation(prog, 0, "aPos");
      gl.bindAttribLocation(prog, 1, "aLL");
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        console.error("Radar-Shader:", gl.getProgramInfoLog(prog));
        return false;
      }
      gl.useProgram(prog);
      loc = {};
      for (const name of ["uA", "uB", "uPA", "uPB", "uBA", "uBB", "uBPA", "uBPB", "uSA", "uSB", "uSPA", "uSPB",
        "uFA", "uFB", "uW", "uPW", "uHasB", "uFactor", "uK", "uStrong", "uSoft", "uPhys", "uNoPhase", "uT[0]", "uRain[0]", "uAlpha[0]", "uSleet[0]", "uSnow[0]", "uFz[0]"]) {
        loc[name] = gl.getUniformLocation(prog, name);
      }
      buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.clearColor(0, 0, 0, 0);
      gl.uniform1i(loc["uA"]!, 0);
      gl.uniform1i(loc["uB"]!, 1);
      gl.uniform1i(loc["uPA"]!, 2);
      gl.uniform1i(loc["uPB"]!, 3);
      gl.uniform1f(loc["uK"]!, 255 / BAND_UNIT);
      gl.uniform1fv(loc["uT[0]"]!, new Float32Array(thresholds));
      const strongMmh = SNOW_SCALE[1]?.mmh ?? 2;
      const strongIdx = SCALE.findIndex((s) => s.mmh >= strongMmh);
      gl.uniform1f(loc["uStrong"]!, strongIdx < 0 ? N + 1 : strongIdx + 1);
      const pair = (sc: { rgb: [number, number, number] }[]) =>
        new Float32Array([...rgb01(sc[0]!.rgb), ...rgb01((sc[1] ?? sc[0]!).rgb)]);
      gl.uniform3fv(loc["uSleet[0]"]!, pair(SLEET_SCALE));
      gl.uniform3fv(loc["uSnow[0]"]!, pair(SNOW_SCALE));
      gl.uniform3fv(loc["uFz[0]"]!, pair(FZRA_SCALE));
      return true;
    };

    /** PNG in Stufe und Phase je Bildpunkt zerlegen. */
    const decode = (img: HTMLImageElement): { w: number; h: number; band: Uint8Array; phase: Uint8Array } | null => {
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      if (w <= 1 || h <= 1) return null;
      scratch.width = w;
      scratch.height = h;
      const cx = scratch.getContext("2d", { willReadFrequently: true });
      if (!cx) return null;
      cx.clearRect(0, 0, w, h);
      cx.drawImage(img, 0, 0);
      let data: Uint8ClampedArray;
      try {
        data = cx.getImageData(0, 0, w, h).data;
      } catch {
        return null;
      }
      const n = w * h;
      const band = new Uint8Array(n);
      const phase = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        const o = i * 4;
        const a = data[o + 3]!;
        if (a < 8) continue;
        const key = (data[o]! << 16) | (data[o + 1]! << 8) | data[o + 2]!;
        let b = colorBand.get(key);
        if (b === undefined) {
          let best = Infinity;
          b = 0;
          for (let si = 0; si < N; si++) {
            const s = SCALE[si]!.rgb;
            const dr = data[o]! - s[0], dg = data[o + 1]! - s[1], db = data[o + 2]! - s[2];
            const d = dr * dr + dg * dg + db * db;
            if (d < best) { best = d; b = si + 1; }
          }
          if (colorBand.size < 4096) colorBand.set(key, b);
        }
        band[i] = b;
        phase[i] = phaseFromAlpha(a);
      }
      return { w, h, band, phase };
    };

    // Konturen runden (rein räumlich, je Einzelbild) in Hilfsfäden; ohne sie im Hauptfaden.
    const jobs = new Map<number, (r: { band: Uint8Array; phase: Uint8Array } | null) => void>();
    const workers: Worker[] = [];
    let jobId = 0;
    let workersBroken = false;
    const failWorkers = () => {
      workersBroken = true;
      for (const wk of workers) wk.terminate();
      workers.length = 0;
      const open = [...jobs.values()];
      jobs.clear();
      for (const cb of open) cb(null);
    };
    const contour = (
      f: { w: number; h: number; band: Uint8Array; phase: Uint8Array },
      cb: (r: { band: Uint8Array; phase: Uint8Array }) => void,
    ) => {
      const local = () => cb(roundFieldContours(f.band, f.phase, f.w, f.h));
      if (workersBroken || typeof Worker === "undefined") return local();
      try {
        if (workers.length < 2) {
          const wk = new Worker(new URL("../../lib/field-contours.worker.ts", import.meta.url), { type: "module" });
          wk.onmessage = (e: MessageEvent<ContourReply>) => {
            const done = jobs.get(e.data.id);
            jobs.delete(e.data.id);
            done?.({ band: e.data.band, phase: e.data.phase });
          };
          wk.onerror = failWorkers;
          workers.push(wk);
        }
        const id = ++jobId;
        // Kopien senden: Fällt ein Hilfsfaden aus, rechnet der Hauptfaden mit dem Original.
        const req: ContourRequest = { id, w: f.w, h: f.h, band: f.band.slice(), phase: f.phase.slice() };
        jobs.set(id, (r) => (r ? cb(r) : local()));
        workers[id % workers.length]!.postMessage(req, [req.band.buffer, req.phase.buffer]);
      } catch {
        failWorkers();
        local();
      }
    };

    /** Stufen-, Schnee- und Glatteisanteil als Textur ablegen. */
    const build = (url: string, w: number, h: number, band: Uint8Array, phase: Uint8Array): Tex | null => {
      if (!gl) return null;
      const n = w * h;
      const forecast = isForecastUrl(url);
      const out = new Uint8Array(n * 4);
      // Weiches Übergangsfeld nur für Prognosebilder; Messbilder mischen wie bisher.
      // «Hybrid» mischt nie weich und spart sich die Berechnung.
      const soft = forecast && !props.current.hybrid ? softField(band, w, h, SOFT_RADIUS) : null;
      const cw = Math.ceil(w / 2);
      const ch = Math.ceil(h / 2);
      const lowBand = new Uint8Array(cw * ch);
      const lowPhase = new Uint8Array(cw * ch);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          let v = band[i]!;
          // Messbilder: 3×3-Glättung der Stufen wie bisher; Prognosebilder bleiben roh.
          if (!forecast) {
            let sum = 0;
            let cnt = 0;
            for (let dy = -1; dy <= 1; dy++) {
              const yy = y + dy;
              if (yy < 0 || yy >= h) continue;
              for (let dx = -1; dx <= 1; dx++) {
                const xx = x + dx;
                if (xx < 0 || xx >= w) continue;
                sum += band[yy * w + xx]!;
                cnt++;
              }
            }
            v = sum / cnt;
          }
          const p = phase[i]!;
          out[i * 4] = Math.round(v * BAND_UNIT);
          out[i * 4 + 1] = p === 2 ? 255 : p === 1 ? 128 : 0;
          out[i * 4 + 2] = p === 3 ? 255 : 0;
          out[i * 4 + 3] = Math.round((soft ? soft[i]! : v) * BAND_UNIT);
          if ((x & 1) === 0 && (y & 1) === 0) {
            const li = (y >> 1) * cw + (x >> 1);
            lowBand[li] = Math.round(v);
            lowPhase[li] = p;
          }
        }
      }
      const tex = gl.createTexture();
      if (!tex) return null;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, out);
      return { tex, w, h, forecast, soft: soft !== null, cw, ch, band: lowBand, phase: lowPhase };
    };

    const wanted = () => {
      const set = new Set<string>();
      for (const s of props.current.steps) {
        if (s.url) set.add(s.url);
        if (s.phaseUrl) set.add(s.phaseUrl);
      }
      return set;
    };

    const pump = () => {
      while (!disposed && loading.size < 3 && queue.length > 0) {
        const url = queue.shift()!;
        if (cache.has(url) || loading.has(url)) continue;
        loading.add(url);
        const began = performance.now();
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.decoding = "async";
        const done = (entry: Tex | null) => {
          loading.delete(url);
          if (disposed) return;
          // «Hybrid»: Ein Bild, das beim Eintreffen nicht mehr zum Fenster gehört
          // (Zeit weitergelaufen, Bildfolge gewechselt), belegt keinen Grafikspeicher.
          if (entry && props.current.hybrid && !textureWindow(stepUrls, Math.max(0, windowAt)).includes(url)) {
            gl?.deleteTexture(entry.tex);
            warmed.add(url);
            const next = setTimeout(() => { timers.delete(next); pump(); }, 0);
            timers.add(next);
            return;
          }
          if (entry) {
            cache.set(url, entry);
            warmed.add(url);
            meter.loads.push(performance.now() - began);
            if (meter.loads.length > 60) meter.loads.shift();
            if (meter.first === null) meter.first = performance.now() - mounted;
            meter.peak = Math.max(meter.peak, cache.size);
            schedule();
          } else {
            const t = (tries.get(url) ?? 0) + 1;
            tries.set(url, t);
            if (t <= 2) {
              const timer = setTimeout(() => { timers.delete(timer); want(url, false); }, 3000);
              timers.add(timer);
            } else {
              cache.set(url, "failed");
              schedule();
            }
          }
          // Zwischen zwei Bildern Luft lassen, damit die Wiedergabe nicht stockt.
          const next = setTimeout(() => { timers.delete(next); pump(); }, 0);
          timers.add(next);
        };
        img.onload = () => {
          const f = decode(img);
          if (!f) return done(null);
          if (isPhaseFieldUrl(url)) return done(build(url, f.w, f.h, f.band, f.phase));
          contour(f, (r) => {
            if (disposed) return;
            done(build(url, f.w, f.h, r.band, r.phase));
          });
        };
        img.onerror = () => done(null);
        img.src = url;
      }
      // Leerlauf: übrige Bilder des Films in den Browser-Zwischenspeicher holen (keine Textur).
      while (!disposed && queue.length === 0 && loading.size === 0 && warming < 2 && warm.length > 0) {
        const url = warm.shift()!;
        if (warmed.has(url) || cache.has(url)) continue;
        warmed.add(url);
        warming++;
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.decoding = "async";
        img.onload = img.onerror = () => { warming--; if (!disposed) pump(); };
        img.src = url;
      }
    };
    /** Fenster auf den gezeigten Schritt setzen: voraus laden, Entferntes freigeben. */
    const retarget = (index: number) => {
      windowAt = index;
      const win = textureWindow(stepUrls, index);
      for (const url of outsideWindow(cache.keys(), win)) {
        const e = cache.get(url);
        if (e && e !== "failed") gl?.deleteTexture(e.tex);
        cache.delete(url);
      }
      queue.length = 0;
      for (const url of win) if (!cache.has(url) && !loading.has(url)) queue.push(url);
      pump();
    };
    const want = (url: string | null, urgent: boolean) => {
      if (!url || cache.has(url) || loading.has(url)) return;
      const at = queue.indexOf(url);
      if (at >= 0) {
        if (!urgent) return;
        queue.splice(at, 1);
      }
      if (urgent) queue.unshift(url);
      else queue.push(url);
      pump();
    };
    const loaded = (url: string | null): Tex | null => {
      if (!url) return null;
      const e = cache.get(url);
      return e && e !== "failed" ? e : null;
    };
    const settled = (url: string | null) => !url || cache.has(url);

    gate.current = {
      ready(index) {
        const s = props.current.steps;
        const a = s[index];
        const b = s[index + 1];
        let ok = true;
        for (const u of [a?.url, a?.phaseUrl, b?.url, b?.phaseUrl]) {
          if (!settled(u ?? null)) { ok = false; want(u ?? null, true); }
        }
        if (!ok && meter.wasReady) meter.waits++;
        meter.wasReady = ok;
        return ok;
      },
    };

    const stepsChanged = () => {
      const keep = wanted();
      for (const [url, e] of cache) {
        if (keep.has(url)) continue;
        if (e !== "failed") gl?.deleteTexture(e.tex);
        cache.delete(url);
      }
      queue.length = 0;
      tries.clear();
      warm.length = 0;
      const s = props.current.steps;
      const start = fluidSegment(s.map((x) => x.ms), playhead.get() ?? 0).index;
      stepUrls = s.map((x) => [x.url, x.phaseUrl]);
      if (props.current.hybrid) {
        // «Hybrid»: nur das Fenster als Textur, der Rest wartet im Browser-Zwischenspeicher.
        for (let k = 0; k < s.length; k++) {
          const st = s[(start + k) % s.length]!;
          if (st.url) warm.push(st.url);
          if (st.phaseUrl) warm.push(st.phaseUrl);
        }
        retarget(start);
        maskKey = "";
        draw();
        return;
      }
      windowAt = -1;
      // Alle Bilder vorab laden: ab der gezeigten Zeit vorwärts, dann der Rest.
      for (let k = 0; k < s.length; k++) {
        const st = s[(start + k) % s.length]!;
        want(st.url, false);
        want(st.phaseUrl, false);
      }
      maskKey = "";
      draw();
    };

    const setBounds = (name: string, b: FluidBounds, refLng: number, refLat: number) => {
      gl!.uniform4f(loc[name]!, b.minLon - refLng, b.maxLat - refLat, b.maxLon - b.minLon, b.maxLat - b.minLat);
    };
    const bind = (unit: number, t: Tex, sizeName: string) => {
      gl!.activeTexture(gl!.TEXTURE0 + unit);
      gl!.bindTexture(gl!.TEXTURE_2D, t.tex);
      gl!.uniform2f(loc[sizeName]!, t.w, t.h);
    };

    const publishMask = (
      field: Tex, bounds: FluidBounds, pf: Tex, pb: FluidBounds, factor: number, size: L.Point,
    ) => {
      const store = props.current.maskStore;
      if (!store) return;
      const mask = createMask(size.x, size.y, MASK_CELL);
      const lonSpan = bounds.maxLon - bounds.minLon;
      const latSpan = bounds.maxLat - bounds.minLat;
      for (let my = 0; my < mask.h; my++) {
        const lat = map.containerPointToLatLng([0, my * MASK_CELL]).lat;
        if (lat < bounds.minLat || lat > bounds.maxLat) continue;
        for (let mx = 0; mx < mask.w; mx++) {
          const lng = map.containerPointToLatLng([mx * MASK_CELL, 0]).lng;
          if (lng < bounds.minLon || lng > bounds.maxLon) continue;
          const fx = Math.round(((lng - bounds.minLon) / lonSpan) * (field.w - 1)) >> 1;
          const fy = Math.round(((bounds.maxLat - lat) / latSpan) * (field.h - 1)) >> 1;
          const raw = field.band[Math.min(field.ch - 1, fy) * field.cw + Math.min(field.cw - 1, fx)] ?? 0;
          const v = attenuateRadarBand(raw, factor, thresholds);
          if (v < 0.5) continue;
          const px = Math.round(((lng - pb.minLon) / (pb.maxLon - pb.minLon)) * (pf.w - 1)) >> 1;
          const py = Math.round(((pb.maxLat - lat) / (pb.maxLat - pb.minLat)) * (pf.h - 1)) >> 1;
          const p = pf.phase[Math.max(0, Math.min(pf.ch - 1, py)) * pf.cw + Math.max(0, Math.min(pf.cw - 1, px))] ?? 0;
          const mmh = SCALE[Math.min(N, Math.max(1, Math.round(v))) - 1]!.mmh;
          mask.data[my * mask.w + mx] = maskCode(
            p === 3 ? PHASE_FZRA : p === 2 ? PHASE_SNOW : p === 1 ? PHASE_SLEET : PHASE_RAIN, mmh,
          );
          mask.any = true;
        }
      }
      store.publish(owner, mask);
    };

    const clear = () => {
      if (gl) gl.clear(gl.COLOR_BUFFER_BIT);
      if (maskKey !== "none") {
        maskKey = "none";
        props.current.maskStore?.clear(owner);
      }
    };

    function draw() {
      if (disposed || !gl || gl.isContextLost()) return;
      const { steps: s, scale: display, opacity: op } = props.current;
      const ms = playhead.get();
      const size = map.getSize();
      const ratio = Math.min(window.devicePixelRatio || 1, MAX_SCALE);
      const pw = Math.max(1, Math.round(size.x * ratio));
      const phh = Math.max(1, Math.round(size.y * ratio));
      const resized = cv.width !== pw || cv.height !== phh;
      const seg = ms === null || s.length === 0 ? null : fluidSegment(s.map((x) => x.ms), ms);
      if (seg && props.current.hybrid && seg.index !== windowAt) retarget(seg.index);
      const A = seg ? s[seg.index] : undefined;
      const ta = loaded(A?.url ?? null);
      if (A?.url && !ta) {
        // Bild noch nicht da: letzte Darstellung bleibt stehen (nie «trocken» zeigen).
        want(A.url, true);
        if (cache.get(A.url) === "failed") {
          toast.error("Bild für diese Zeit fehlt – letzte verfügbare Darstellung bleibt sichtbar.", { id: "radar-frame-missing" });
        }
        if (!resized) return;
      }
      if (resized) {
        cv.width = pw;
        cv.height = phh;
        cv.style.width = size.x + "px";
        cv.style.height = size.y + "px";
        gl.viewport(0, 0, pw, phh);
      }
      L.DomUtil.setPosition(cv, map.containerPointToLayerPoint([0, 0]));
      cv.style.opacity = String(op);
      if (!A || !A.url || !ta || !seg) { clear(); return; }
      toast.dismiss("radar-frame-missing");

      const B = s[seg.index + 1];
      // Original-Modus: Mischgewicht fest 0, egal wo der Zeitregler steht.
      // Modellstunden: Bild ruht kurz, gleitet weich und kommt vor dem Schrittende an.
      const hold = props.current.holdMs;
      const held = hold != null && !!B && B.url !== A.url && holdApplies(B.ms - A.ms);
      const natural = props.current.natural;
      const naturalHeld = natural && !!B && B.url !== A.url && holdApplies(B.ms - A.ms);
      const sequence = props.current.sequence;
      const hybrid = props.current.hybrid;
      const paced = !held && !natural && !sequence && !hybrid && !!B && B.url !== A.url && fluidPaced(B.ms - A.ms);
      let w = B && !props.current.original
        ? hybrid ? hybridWeight(B.ms - A.ms, seg.progress, A.source, B.source)
          : sequence ? sequenceWeight(B.ms - A.ms, seg.progress)
          : naturalHeld ? naturalWeight(seg.progress)
          : held ? holdWeight(seg.progress, hold) : paced ? fluidPace(seg.progress) : seg.progress
        : 0;
      let boundsA = A.bounds;
      let tb: Tex | null = null;
      if (B && w > 0) {
        if (B.url === A.url) {
          // Nowcast: dasselbe Bild an verschobener Lage – die Lage gleitet stufenlos.
          boundsA = lerpBounds(A.bounds, B.bounds, w);
        } else {
          tb = loaded(B.url);
          if (B.url && !tb) want(B.url, true);
        }
      }
      const blend = tb ? w : 0;
      if (!tb && B?.url !== A.url) w = 0;
      const boundsB = B && tb ? B.bounds : boundsA;
      const factor = lerp(A.factor, B ? B.factor : A.factor, B ? w : 0);

      const pfa = loaded(A.phaseUrl);
      const phaseA = pfa && A.phaseBounds ? { t: pfa, b: A.phaseBounds } : { t: ta, b: boundsA };
      const pfb = B ? loaded(B.phaseUrl) : null;
      const phaseB = !B || (!tb && B.url !== A.url)
        ? phaseA
        : pfb && B.phaseBounds ? { t: pfb, b: B.phaseBounds } : tb ? { t: tb, b: B.bounds } : phaseA;

      const center = map.getCenter();
      for (let r = 0; r <= ROWS; r++) {
        const y = (r / ROWS) * size.y;
        const lat = map.containerPointToLatLng([0, y]).lat - center.lat;
        const clipY = 1 - (2 * r) / ROWS;
        for (let c = 0; c < 2; c++) {
          const lng = map.containerPointToLatLng([c * size.x, 0]).lng - center.lng;
          const o = (r * 2 + c) * 4;
          verts[o] = c * 2 - 1;
          verts[o + 1] = clipY;
          verts[o + 2] = lng;
          verts[o + 3] = lat;
        }
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, verts, gl.DYNAMIC_DRAW);

      const rain = new Float32Array(N * 3);
      const alpha = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        const d = display[i] ?? display[display.length - 1]!;
        rain.set(rgb01(d.rgb), i * 3);
        alpha[i] = Math.round(d.a * 255) / 255;
      }
      gl.uniform3fv(loc["uRain[0]"]!, rain);
      gl.uniform1fv(loc["uAlpha[0]"]!, alpha);
      bind(0, ta, "uSA");
      bind(1, tb ?? ta, "uSB");
      bind(2, phaseA.t, "uSPA");
      bind(3, phaseB.t, "uSPB");
      setBounds("uBA", boundsA, center.lng, center.lat);
      setBounds("uBB", boundsB, center.lng, center.lat);
      setBounds("uBPA", phaseA.b, center.lng, center.lat);
      setBounds("uBPB", phaseB.b, center.lng, center.lat);
      gl.uniform1f(loc["uFA"]!, ta.forecast ? 1 : 0);
      gl.uniform1f(loc["uFB"]!, (tb ?? ta).forecast ? 1 : 0);
      gl.uniform1f(loc["uW"]!, blend);
      const softOn = paced && tb !== null && ta.forecast && tb.forecast;
      gl.uniform1f(loc["uSoft"]!, softOn ? SOFT_PEAK * Math.sin(Math.PI * blend) : 0);
      gl.uniform1f(loc["uPhys"]!, (natural || (hybrid && A.source !== "radar")) && tb !== null ? 1 : 0);
      gl.uniform1f(loc["uNoPhase"]!, props.current.intensityOnly ? 1 : 0);
      gl.uniform1f(loc["uPW"]!, phaseB === phaseA ? 0 : w);
      gl.uniform1f(loc["uHasB"]!, tb ? 1 : 0);
      gl.uniform1f(loc["uFactor"]!, factor);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, (ROWS + 1) * 2);

      // Abbild für Flocken und Tropfen: folgt dem überwiegenden Bild, nicht jedem Einzelbild.
      if (props.current.maskStore) {
        const second = tb !== null && blend >= 0.5;
        const field = second ? tb! : ta;
        const fb = second ? boundsB : boundsA;
        const ph = second ? phaseB : phaseA;
        const key = [
          second ? B!.url : A.url, ph.t === field ? "" : second ? B!.phaseUrl : A.phaseUrl,
          fb.minLat.toFixed(2), fb.minLon.toFixed(2), factor.toFixed(1),
          map.getZoom(), size.x, size.y, center.lat.toFixed(4), center.lng.toFixed(4),
        ].join("|");
        if (key !== maskKey) {
          maskKey = key;
          publishMask(field, fb, ph.t, ph.b, factor, size);
        }
      }
    }

    const schedule = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => { raf = 0; draw(); });
    };

    const onLost = (e: Event) => { e.preventDefault(); };
    const onRestored = () => {
      cache.clear();
      loading.clear();
      if (init()) stepsChanged();
      else props.current.onFailure();
    };
    cv.addEventListener("webglcontextlost", onLost);
    cv.addEventListener("webglcontextrestored", onRestored);

    if (!init()) {
      cv.remove();
      props.current.onFailure();
      return;
    }
    map.on("moveend resize", schedule);
    attachCanvasZoomAnim(map, cv, schedule);
    const off = playhead.subscribe(() => {
      meter.draws.push(performance.now());
      if (meter.draws.length > 180) meter.draws.shift();
      draw();
    });
    // Wechsel der Variante: Texturen passend zur neuen Darstellung neu aufbauen
    // («Fliessend» braucht das weiche Feld, «Hybrid» das Speicherfenster).
    const modeChanged = () => {
      const needSoft = !props.current.hybrid;
      for (const [url, e] of cache) {
        if (e === "failed" || !e.forecast || e.soft || !needSoft) continue;
        gl?.deleteTexture(e.tex);
        cache.delete(url);
      }
      stepsChanged();
    };
    api.current = { draw, stepsChanged, modeChanged };
    if (stats) {
      stats.current = () => {
        let bytes = 0;
        let textures = 0;
        for (const e of cache.values()) if (e !== "failed") { textures++; bytes += e.w * e.h * 4; }
        const rate = frameRate(meter.draws);
        const loads = meter.loads;
        return {
          textures, peak: meter.peak, megabytes: Math.round(bytes / 104857.6) / 10, fps: rate.fps, slow: rate.slow,
          loadMs: loads.length > 0 ? Math.round(loads.reduce((a, b) => a + b, 0) / loads.length) : 0,
          waits: meter.waits, firstMs: meter.first === null ? null : Math.round(meter.first),
          total: new Set(stepUrls.flat().filter(Boolean)).size,
        };
      };
    }
    stepsChanged();

    return () => {
      disposed = true;
      for (const wk of workers) wk.terminate();
      workers.length = 0;
      jobs.clear();
      off();
      api.current = null;
      gate.current = null;
      if (stats) stats.current = null;
      if (raf) cancelAnimationFrame(raf);
      timers.forEach(clearTimeout);
      map.off("moveend resize", schedule);
      detachCanvasZoomAnim(cv);
      cv.removeEventListener("webglcontextlost", onLost);
      cv.removeEventListener("webglcontextrestored", onRestored);
      props.current.maskStore?.clear(owner);
      for (const e of cache.values()) if (e !== "failed") gl?.deleteTexture(e.tex);
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
      cv.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, playhead]);

  useEffect(() => { api.current?.stepsChanged(); }, [steps]);
  useEffect(() => { api.current?.draw(); }, [scale, opacity, maskStore, original, holdMs, natural, intensityOnly, sequence]);
  const wasHybrid = useRef(hybrid);
  useEffect(() => {
    if (wasHybrid.current === hybrid) return;
    wasHybrid.current = hybrid;
    api.current?.modeChanged();
  }, [hybrid]);

  return null;
}
