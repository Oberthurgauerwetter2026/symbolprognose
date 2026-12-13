import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronDown, Info, CloudOff, CloudSnow, Download, Maximize2, Minimize2, Save, Snowflake, TrendingDown, type LucideIcon } from "lucide-react";
import { DashboardLayout } from "@/components/dashboard-layout";
import { hasStoredAdminLogin } from "@/components/admin/use-admin-session";
import { useAnalyses } from "@/components/snowcast/section-chart";
import { SnowProfile, type Cursor, type ProfileLayers } from "@/components/snowcast/snow-profile";
import { PHASE_ICON, SPEEDS, SnowTimeline } from "@/components/snowcast/snow-timeline";
import { PRESET_ROUTES, analyseColumn, columnStepKm, haversineKm, sampleStops, type LatLon } from "@/lib/snowcast";
import { SECTION_CACHE, TERRAIN_CACHE, cachedLoad, deviceStore } from "@/lib/snowcast-cache";
import { loadSection, loadTerrain } from "@/lib/snowcast-data";
import { applyObserved } from "@/lib/snowcast-observed";
import { getLayerStations } from "@/lib/current-conditions.functions";
import { AXIS_TOPS, HIGH_TOP, DRY_COLOR, SC, WET_MM, autoTop, blendHour, dirName, fmtM, groundPhase, hourPreview, kmStep, phaseCss, placeOutlook, pointAtKm, probeAt, routeSegments, sectionSummary, strongestDrop, type Phase, type SummaryIcon } from "@/lib/snowcast-view";
import { mobileProductHeight } from '@/lib/mobile-product-fit';
import { canonicalLink, ogUrl } from '@/lib/seo';

const RouteMap = lazy(() => import("@/components/snowcast/route-map"));

export const Route = createFileRoute("/vertikalschnitt")({
  staticData: { sitemap: true },
  ssr: false,
  component: SnowcastPage,
  head: () => ({
    meta: [
    ogUrl('/vertikalschnitt'),
      { title: "Bodensee SnowCast · Vertikalschnitt Thurgau · Oberthurgauer Wetter" },
      { name: "description", content: "Meteorologischer Vertikalschnitt durch die Atmosphäre über Thurgau und Bodensee: Temperatur, Feuchte, Wind und geschätzte Schneefallgrenze." },
      { property: "og:title", content: "Bodensee SnowCast · Vertikalschnitt" },
      { property: "og:description", content: "Wie tief sinkt die Schneefallgrenze im Thurgau? Vertikalschnitt mit ICON-Modelldaten." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ], links: [canonicalLink('/vertikalschnitt')],
  }),
});

const STORE = "snowcast-settings-v2", STORE_OLD = "snowcast-settings-v1";
const DEFAULT_LAYERS: ProfileLayers = { temp: true, iso: true, wind: true, precip: true, freezing: true, band: true, inv: true, cool: true };
/** Jede Ebene trägt die Farbe, in der sie im Profil gezeichnet ist. */
const LAYER_LABELS: [keyof ProfileLayers, string, string][] = [["temp", "Temperatur", "#b08c62"], ["iso", "Isothermen", SC.white], ["wind", "Wind", SC.white], ["precip", "Niederschlag", phaseCss("rain", 0.3)], ["freezing", "Nullgradgrenze", SC.teal], ["band", "Übergangszone", SC.ice], ["inv", "Inversionen", "#f2b56b"], ["cool", "Abkühlung", "#f0d3a8"]];
const SUMMARY_ICON: Record<SummaryIcon, LucideIcon> = { dry: CloudOff, snow: PHASE_ICON.snow, sleet: PHASE_ICON.sleet, rain: PHASE_ICON.rain, mixed: CloudSnow, freezing: PHASE_ICON.freezing };
const hm = (iso: string) => { const d = new Date(iso); return `${d.toLocaleDateString("de-CH", { weekday: "short" }).replace(".", "")} ${String(d.getHours()).padStart(2, "0")}`; };

const hourOf = (iso: string) => `${hm(iso)} Uhr`;
/** Zeitraster der Anzeige: Viertelstunden zwischen zwei Modellstunden (wie im Radar). */
const QUARTER = 0.25, STEP_MS = 300;
const PLACE_TEXT: Record<Phase | "dry", string> = { snow: "Schnee", sleet: "Schneeregen", freezing: "Gefrierender Regen", rain: "Regen", dry: "Trocken" };

/** Läuft weich auf die gewählte Stunde zu; grosse Sprünge und «Bewegung reduzieren» wechseln sofort. */
function useEasedIndex(target: number, ms = 520, linear = false) {
  const [pos, setPos] = useState(target);
  const ref = useRef(target);
  useEffect(() => {
    const from = ref.current;
    if (Math.abs(target - from) > 2.5 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { ref.current = target; setPos(target); return; }
    let raf = 0; const t0 = performance.now();
    const step = (now: number) => {
      const f = Math.min(1, (now - t0) / ms), e = linear ? f : f < 0.5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2, v = from + (target - from) * e;
      ref.current = v; setPos(v);
      if (f < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms, linear]);
  return pos;
}

function Figure({ label, value, unit, note }: { label: string; value: string; unit?: string; note?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">{label}</div>
      <div className="mt-1 flex items-baseline gap-1 font-display text-2xl font-semibold leading-none tabular-nums sm:text-3xl">{value}{unit && <span className="text-sm font-medium text-muted-foreground">{unit}</span>}</div>
      {note && <div className="mt-1 truncate text-xs text-muted-foreground">{note}</div>}
    </div>
  );
}

function SnowcastPage() {
  const [points, setPoints] = useState<LatLon[]>(PRESET_ROUTES[0]!.points);
  const [presetId, setPresetId] = useState("fwr");
  const [fitKey, setFitKey] = useState("fwr");
  const [hourIdx, setHourIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [layers, setLayers] = useState<ProfileLayers>(DEFAULT_LAYERS);
  const [saved, setSaved] = useState<{ name: string; points: LatLon[] }[]>([]);
  const [cursor, setCursor] = useState<Cursor | null>(null);
  const [full, setFull] = useState(false);
  const [editor, setEditor] = useState(false);
  const [axis, setAxis] = useState<number | "auto">("auto");
  const [speed, setSpeed] = useState(1);
  // Öffnet immer in der Standardansicht (Nutzerwunsch), die Wahl wird nicht gespeichert
  const [mode, setMode] = useState<"standard" | "expert">("standard");
  const expert = mode === "expert";
  const [info, setInfo] = useState(false);
  // Standardansicht: hohe Achse nur für die laufende Sitzung zuschaltbar
  const [high, setHigh] = useState(false);
  // Handy: Auswahl, Grafik und Zeitleiste passen zusammen auf den Bildschirm
  const fitRef = useRef<HTMLDivElement>(null);
  const [fitH, setFitH] = useState<number | null>(null);

  useEffect(() => {
    setEditor(hasStoredAdminLogin());
    try {
      const s = JSON.parse(localStorage.getItem(STORE) ?? localStorage.getItem(STORE_OLD) ?? "null");
      if (s?.layers) setLayers({ ...DEFAULT_LAYERS, ...s.layers });
      if (Array.isArray(s?.saved)) setSaved(s.saved);
      if (AXIS_TOPS.includes(s?.axis) || s?.axis === HIGH_TOP) setAxis(s.axis);
      if (SPEEDS.includes(s?.speed)) setSpeed(s.speed);
    } catch { /* ignore */ }
  }, []);
  const persist = (next: { layers?: ProfileLayers; saved?: typeof saved; axis?: number | "auto"; speed?: number }) =>
    localStorage.setItem(STORE, JSON.stringify({ layers: next.layers ?? layers, saved: next.saved ?? saved, axis: next.axis ?? axis, speed: next.speed ?? speed }));
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setFull(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);

  const samples = useMemo(() => sampleStops(points, columnStepKm(points)), [points]);
  const marks = useMemo(() => {
    let acc = 0; return points.map((p, i) => { if (i) acc += haversineKm(points[i - 1]!, p); return { km: acc, name: p.name ?? `P${i + 1}`, via: p.via === true }; }).filter((m) => !m.via).map(({ km, name }) => ({ km, name }));
  }, [points]);
  const key = samples.map((s) => `${s.lat.toFixed(3)},${s.lon.toFixed(3)}`).join(";");
  const q = useQuery({ queryKey: ["snowcast", key], queryFn: () => cachedLoad(deviceStore(), SECTION_CACHE, key, () => loadSection(samples)), staleTime: 15 * 60_000, placeholderData: keepPreviousData });
  const terrainQ = useQuery({ queryKey: ["snowcast-terrain", key], queryFn: () => cachedLoad(deviceStore(), TERRAIN_CACHE, key, () => loadTerrain(points)), staleTime: Infinity, retry: 1 });
  // Aktuelle Stationsmessungen aller Höhen: «Jetzt» zeigt die gemessene Lage, danach klingt der Abgleich ab
  const loadStations = useServerFn(getLayerStations);
  const stationsQ = useQuery({ queryKey: ["overview-layer-stations"], queryFn: () => loadStations(), staleTime: 5 * 60_000, refetchInterval: 5 * 60_000, retry: 1 });
  const observed = useMemo(() => applyObserved(q.data?.hours ?? [], stationsQ.data?.stations ?? [], Date.now()), [q.data, stationsQ.data]);
  const hours = observed.hours;
  const nowIdx = useMemo(() => { const n = Date.now(); const i = hours.findIndex((h) => new Date(h.time).getTime() > n); return Math.max(0, i - 1); }, [hours]);
  // «Jetzt» liegt auf der laufenden Viertelstunde, nicht auf der vollen Modellstunde
  const nowPos = useMemo(() => {
    const a = hours[nowIdx], b = hours[nowIdx + 1]; if (!a || !b) return nowIdx;
    const t0 = new Date(a.time).getTime(), f = (Date.now() - t0) / (new Date(b.time).getTime() - t0);
    return nowIdx + Math.max(0, Math.min(1 - QUARTER, Math.floor(f / QUARTER) * QUARTER));
  }, [hours, nowIdx]);
  useEffect(() => { setHourIdx(nowPos); }, [nowPos]);
  useEffect(() => {
    if (!playing || !hours.length) return;
    const t = setInterval(() => setHourIdx((i) => (i + QUARTER > hours.length - 1 ? 0 : i + QUARTER)), STEP_MS / speed); return () => clearInterval(t);
  }, [playing, hours.length, speed]);
  const allAn = useMemo(() => hours.map((h) => h.columns.map((c) => analyseColumn(c.levels, c.ground))), [hours]);
  const previews = useMemo(() => hours.map((h, i) => hourPreview(h, allAn[i]!)), [hours, allAn]);
  // Wo und wann die Schneefallgrenze innert drei Stunden am stärksten sinkt
  const drop = useMemo(() => strongestDrop(allAn.map((a) => a.map((c) => c.snowLine))), [allAn]);
  // Höhenachse: über die ganze Prognose fest, damit sie beim Abspielen nicht springt
  const top = useMemo(() => {
    if (!expert && high) return HIGH_TOP;
    if (axis !== "auto") return axis;
    const g = Math.max(0, ...(hours[0]?.columns.map((c) => c.ground) ?? []), ...(terrainQ.data?.map((p) => p.z) ?? []));
    const snowMax = previews.reduce<number | null>((m, p) => (p.snowMax != null && (m == null || p.snowMax > m) ? p.snowMax : m), null);
    return autoTop(g, snowMax);
  }, [axis, expert, high, hours, previews, terrainQ.data]);
  const pos = useEasedIndex(Math.min(hourIdx, Math.max(0, hours.length - 1)), playing ? STEP_MS / speed : 420, playing);
  // Zwischenzustand zweier Modellstunden: Linien und Felder wandern, statt zu springen
  const hour = useMemo(() => {
    const i0 = Math.floor(pos), a = hours[i0];
    return a ? blendHour(a, hours[i0 + 1] ?? a, pos - i0) : undefined;
  }, [hours, pos]);
  const an = useAnalyses(hour);
  const atNow = !playing && Math.abs(hourIdx - nowPos) < 1e-6;
  const view = useMemo(() => (hour ? hourPreview(hour, an) : null), [hour, an]);
  const summary = view ? sectionSummary(view) : null;
  const Icon = summary ? SUMMARY_ICON[summary.icon] : Snowflake;
  const w2 = hour?.columns[Math.floor(hour.columns.length / 2)]?.levels.reduce<{ z: number; ws: number; wd: number } | null>((b, l) => (!b || Math.abs(l.z - 2000) < Math.abs(b.z - 2000) ? l : b), null);
  const spot = hour && cursor ? probeAt(hour, an, cursor.km, null) : null;
  const sameRoute = hour?.columns.length === samples.length;
  const at = Math.min(hourIdx, Math.max(0, hours.length - 1)), idx = Math.floor(at + 1e-6), frac = at - idx;
  // Strecke auf der Karte in den Radarfarben der gewählten Stunde; trocken bleibt grau
  const segments = useMemo(() => {
    const h = hours[idx], a = allAn[idx];
    if (!h || !a || h.columns.length !== samples.length) return [];
    return routeSegments(points, samples, h.columns.map((c, i) => ((c.precip ?? 0) >= WET_MM ? phaseCss(groundPhase(a[i]!, c.ground, c.t2), c.precip ?? 0) : DRY_COLOR)));
  }, [hours, allAn, idx, points, samples]);
  const kmMarks = useMemo(() => {
    const total = samples.at(-1)?.km ?? 0, step = kmStep(total), out: { lat: number; lon: number; km: number }[] = [];
    for (let k = step; k < total - step * 0.35; k += step) { const [lat, lon] = pointAtKm(points, k); out.push({ lat, lon, km: k }); }
    return out;
  }, [points, samples]);
  const dropPlace = drop && sameRoute ? (() => { const km = samples[drop.col]?.km ?? 0; return marks.reduce((b, m) => (Math.abs(m.km - km) < Math.abs(b.km - km) ? m : b), marks[0]!); })() : null;
  // Je Ort: was nach der gewählten Stunde als Nächstes fällt, mit Uhrzeit (steht im Profil unter dem Ortsnamen)
  const noted = useMemo(() => {
    if (hours[0]?.columns.length !== samples.length) return marks;
    return marks.map((m) => {
      const col = samples.reduce((b, s, i) => (Math.abs(s.km - m.km) < Math.abs(samples[b]!.km - m.km) ? i : b), 0);
      const states = hours.map((h, i) => { const c = h.columns[col], a = allAn[i]?.[col]; return c && a && (c.precip ?? 0) >= WET_MM ? groundPhase(a, c.ground, c.t2) : null; });
      const o = placeOutlook(states, idx);
      return { ...m, next: o.kind !== "dry" && o.at != null && o.at > idx ? { kind: o.kind, when: `ab ${hourOf(hours[o.at]!.time)}` } : null };
    });
  }, [hours, allAn, samples, marks, idx]);
  const modeSwitch = (
    <div role="group" aria-label="Ansicht" className="flex h-10 shrink-0 rounded-md bg-accent/10 p-1">
      {(["standard", "expert"] as const).map((m) => <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)} className={`rounded-sm px-3 text-xs font-medium transition-colors ${mode === m ? "bg-accent text-accent-foreground shadow-sm" : "text-foreground hover:bg-accent/10"}`}>{m === "standard" ? "Standard" : "Experte"}</button>)}
    </div>
  );
  const toggle = (k: keyof ProfileLayers) => { const n = { ...layers, [k]: !layers[k] }; setLayers(n); persist({ layers: n }); };

  const exportImage = () => {
    const svg = document.querySelector<SVGSVGElement>("#snowcast-chart svg"), cv = document.querySelector<HTMLCanvasElement>("#snowcast-chart canvas"); if (!svg) return;
    const copy = svg.cloneNode(true) as SVGSVGElement;
    copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    const ns = "http://www.w3.org/2000/svg", bg = document.createElementNS(ns, "rect");
    bg.setAttribute("width", "100%"); bg.setAttribute("height", "100%"); bg.setAttribute("fill", SC.ink);
    copy.insertBefore(bg, copy.firstChild);
    if (cv) {
      const img = document.createElementNS(ns, "image");
      for (const [a, d] of [["x", "x"], ["y", "y"], ["width", "w"], ["height", "h"]] as const) img.setAttribute(a, cv.dataset[d] ?? "0");
      img.setAttribute("preserveAspectRatio", "none"); img.setAttribute("href", cv.toDataURL("image/png"));
      copy.insertBefore(img, bg.nextSibling);
    }
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: "image/svg+xml" })); a.download = `schneefallgrenze-${hour?.time ?? ""}.svg`; a.click();
  };
  const chip = "rounded-md px-3 py-1.5 text-xs font-medium transition-colors";

  const stage = (
    <div className={full ? "weather-detail snowcast sc-shell fixed inset-0 z-[3000] flex flex-col gap-3 p-3 sm:p-5" : "space-y-3"}>
      <div className={`sc-stage relative overflow-hidden rounded-md ${full ? "min-h-0 flex-1" : expert ? "grid lg:grid-cols-[minmax(220px,22%)_minmax(0,1fr)]" : ""}`}>
        {/* Karte nur zum Bearbeiten der Strecke in «Experte»; Besucher sehen keine Karte (Nutzerwunsch) */}
        {!full && expert && <div className="weather-light relative h-44 lg:h-auto">
          <div className="absolute inset-0">
            <Suspense fallback={<div className="h-full animate-pulse bg-muted" />}>
              <RouteMap points={points} samples={samples} fitKey={fitKey} editable onChange={(p) => { setPoints(p); setPresetId("custom"); }}
                segments={segments} kmMarks={kmMarks}
                cursor={sameRoute && spot ? { lat: spot.lat, lon: spot.lon } : null} onHover={(km) => setCursor(km == null ? null : { km, z: null })} />
            </Suspense>
          </div>
        </div>}
        <div id="snowcast-chart" className={`relative min-w-0 p-2 sm:p-3 ${full ? "h-full" : ""}`}>
          <button onClick={() => setFull((f) => !f)} aria-label={full ? "Vollbild schliessen" : "Höhenprofil im Vollbild"} className="sc-glass absolute right-3 top-3 z-20 inline-flex h-9 w-9 items-center justify-center rounded-md text-foreground">
            {full ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
          {hour && atNow && observed.info && !cursor && <div data-testid="snowcast-measured" className="sc-glass pointer-events-none absolute left-14 top-3 z-10 rounded-md px-2 py-1 text-[10.5px] font-semibold leading-none text-foreground">Gemessen {new Date(observed.info.at).toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit" })}</div>}
          {!hour && <div className="flex h-[320px] items-center justify-center text-sm text-muted-foreground">{q.error ? (q.error as Error).message : "Modelldaten werden geladen …"}</div>}
          {hour && <div key={hour.columns.length + ":" + (hour.columns[0]?.sample.lat ?? 0) + ":" + (hour.columns.at(-1)?.sample.lon ?? 0)} className={`sc-in transition-opacity duration-300 ${full ? "h-full" : ""} ${q.isPlaceholderData ? "opacity-40" : ""}`}>
            <SnowProfile hour={hour} marks={sameRoute ? noted : []} terrain={sameRoute ? terrainQ.data ?? null : null} layers={layers} cursor={cursor} onCursor={setCursor} top={top} fill={full} simple={!expert} height={expert ? null : fitH} />
          </div>}
        </div>
      </div>
      <SnowTimeline hours={hours} previews={previews} idx={idx} frac={frac} nowPos={nowPos} pos={pos} nowIdx={nowIdx} playing={playing} onToggle={() => setPlaying((p) => !p)} onNow={() => { setPlaying(false); setHourIdx(nowPos); }} atNow={atNow} onChange={(i) => { setPlaying(false); setHourIdx(i); }}
        speed={speed} onSpeed={(v) => { setSpeed(v); persist({ speed: v }); }} dropAt={expert ? drop?.to ?? null : null} simple={!expert} />
    </div>
  );
  const ready = hour != null;
  useEffect(() => {
    const el = fitRef.current;
    if (!el || expert || full) { setFitH(null); return; }
    const media = window.matchMedia("(max-width: 639px)");
    let frame = 0;
    const measure = () => {
      frame = 0;
      if (!media.matches) { setFitH(null); return; }
      const chart = el.querySelector<HTMLElement>("[data-snowcast-profile]"); if (!chart) return;
      // Die aufgeklappte Legende darf nach unten wachsen, ohne die Grafik zu stauchen
      const extra = el.querySelector<HTMLElement>('[data-testid="snowcast-info"]')?.getBoundingClientRect().height ?? 0;
      const box = el.getBoundingClientRect();
      const h = Math.min(480, mobileProductHeight(window.innerHeight, box.top + window.scrollY, box.height - (extra ? extra + 12 : 0), chart.getBoundingClientRect().height, 230));
      setFitH((prev) => (prev != null && Math.abs(prev - h) < 2 ? prev : h));
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const ro = new ResizeObserver(schedule); ro.observe(el);
    window.addEventListener("resize", schedule); media.addEventListener("change", schedule);
    schedule();
    return () => { cancelAnimationFrame(frame); ro.disconnect(); window.removeEventListener("resize", schedule); media.removeEventListener("change", schedule); };
  }, [expert, full, ready]);

  return (
    <DashboardLayout title="Bodensee SnowCast" subtitle="Wo schneit es? Schneefallgrenze entlang der Strecke">
      <div ref={fitRef} className="snowcast mx-auto w-full max-w-[1500px] px-3 py-4 sm:px-4 sm:py-5">
        <div className="space-y-3 sm:space-y-4">
          {/* Standard ohne Kopfzeile: Schneefallgrenze und Uhrzeit stehen in der Grafik und am Filmstreifen (Nutzerwunsch) */}
          {expert && <div className="flex justify-end">{modeSwitch}</div>}
          {expert && <header className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end lg:gap-10">
            <div className="flex min-w-0 items-start gap-4">
              <div className="sc-glass flex h-14 w-14 shrink-0 items-center justify-center rounded-md text-[var(--sc-ice)]"><Icon className="h-7 w-7" strokeWidth={1.6} /></div>
              <div className="min-w-0">
                <h2 data-testid="snowcast-summary" className="font-display text-xl font-semibold leading-tight sm:text-2xl">{summary?.title ?? (q.error ? "Keine Modelldaten" : "Modelldaten werden geladen …")}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{summary?.detail ?? (q.error ? (q.error as Error).message : "Einen Moment bitte.")}</p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-x-8 gap-y-5 sm:grid-cols-4">
              <Figure label="Schneefallgrenze" value={view?.snowMin == null ? "–" : view.allToGround ? "Boden" : fmtM(view.snowMin)} {...(view?.snowMin != null && !view.allToGround ? { unit: "m" } : {})} {...(view?.snowMax != null && !view.allToGround && fmtM(view.snowMax) !== fmtM(view.snowMin ?? 0) ? { note: `bis ${fmtM(view.snowMax)} m` } : {})} />
              <Figure label="Nullgradgrenze" value={view?.freezeMin == null ? "–" : fmtM(view.freezeMin)} {...(view?.freezeMin != null ? { unit: "m" } : {})} />
              <Figure label="Wind 2'000 m" value={w2 ? `${Math.round(w2.ws)}` : "–"} {...(w2 ? { unit: "km/h", note: `aus ${dirName(w2.wd)}` } : {})} />
              <Figure label="Niederschlag" value={view ? (view.precipMax >= 0.1 ? view.precipMax.toFixed(1) : "0") : "–"} {...(view ? { unit: "mm/h" } : {})} />
            </div>
          </header>}

          {expert && drop && hours[drop.from] && hours[drop.to] && <button data-testid="snowcast-drop" onClick={() => { setPlaying(false); setHourIdx(drop.to); }} className="sc-glass flex max-w-full items-center gap-2.5 rounded-md py-1.5 pl-2 pr-4 text-left text-xs text-foreground transition-colors hover:bg-foreground/12">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-[var(--sc-teal)] text-[var(--sc-ink)]"><TrendingDown className="h-4 w-4" /></span>
            <span className="min-w-0"><span className="font-semibold">Stärkstes Absinken der Schneefallgrenze:</span> {hm(hours[drop.from]!.time)}–{new Date(hours[drop.to]!.time).getHours().toString().padStart(2, "0")} Uhr, um {fmtM(drop.drop)} m{dropPlace ? ` bei ${dropPlace.name}` : ""}</span>
          </button>}

          {/* Strecke und Ebenen */}
          <div className={`flex items-center gap-2 ${expert ? "flex-wrap" : ""}`}>
            <div className={`relative min-w-0 max-w-full ${expert ? "" : "flex-1 sm:flex-none"}`}>
              <select aria-label="Strecke" className="h-10 w-full max-w-full appearance-none truncate rounded-md border border-border bg-card pl-3 pr-9 text-sm font-semibold text-card-foreground outline-hidden [&>option]:bg-white [&>option]:text-[#122d4d] focus-visible:ring-2 focus-visible:ring-ring" value={presetId} onChange={(e) => {
                const id = e.target.value; setPresetId(id);
                const p = PRESET_ROUTES.find((r) => r.id === id)?.points ?? saved.find((s) => `s:${s.name}` === id)?.points;
                if (p) { setPoints(p); setFitKey(id + Date.now()); }
              }}>
                {PRESET_ROUTES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                {expert && saved.map((s) => <option key={s.name} value={`s:${s.name}`}>★ {s.name}</option>)}
                {presetId === "custom" && <option value="custom">Eigene Strecke</option>}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white" />
            </div>
            {!expert && editor && <div className="ml-auto">{modeSwitch}</div>}
            {!expert && <button data-testid="snowcast-high" onClick={() => setHigh((v) => !v)} aria-pressed={high} aria-label="Höhe bis 5'000 m anzeigen" className={`${editor ? "" : "ml-auto "}inline-flex h-10 shrink-0 items-center justify-center rounded-md px-2.5 text-xs font-semibold tabular-nums transition-colors ${high ? "bg-foreground text-background" : "sc-glass text-foreground"}`}>5'000 m</button>}
            {!expert && <button onClick={() => setInfo((v) => !v)} aria-expanded={info} aria-label="Legende und Datenquellen" className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md transition-colors ${info ? "bg-accent text-accent-foreground" : "sc-glass text-foreground"}`}><Info className="h-4 w-4" /></button>}
            {expert && <div className="relative">
              <select aria-label="Höhenachse" className="sc-glass h-10 appearance-none rounded-md pl-3 pr-9 text-sm font-medium text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring" value={String(axis)} onChange={(e) => { const v = e.target.value === "auto" ? "auto" as const : +e.target.value; setAxis(v); persist({ axis: v }); }}>
                <option value="auto">Höhe: automatisch</option>
                {[...AXIS_TOPS, HIGH_TOP].map((t) => <option key={t} value={t}>bis {fmtM(t)} m</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            </div>}
            {expert && <div className="flex flex-wrap gap-1.5 lg:ml-auto" role="group" aria-label="Wetterebenen">
              {LAYER_LABELS.map(([k, label, color]) => <button key={k} aria-pressed={layers[k]} onClick={() => toggle(k)} style={layers[k] ? { boxShadow: `inset 0 0 0 1px ${color}`, background: `color-mix(in srgb, ${color} 18%, transparent)` } : undefined}
                className={`${chip} inline-flex items-center gap-1.5 ${layers[k] ? "text-foreground" : "bg-foreground/6 text-muted-foreground hover:bg-foreground/12"}`}>
                <span className="h-2 w-2 rounded-full" style={{ background: layers[k] ? color : "transparent", boxShadow: layers[k] ? `0 0 6px ${color}` : "inset 0 0 0 1px currentColor" }} />{label}</button>)}
            </div>}
          </div>

          {/* Karte und Profil auf einer gemeinsamen Fläche; im Vollbild über der ganzen Seite */}
          {full ? createPortal(stage, document.body) : stage}

          {!expert && info && <div data-testid="snowcast-info" className="space-y-2 text-xs text-muted-foreground">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <span className="flex items-center gap-2"><span className="h-0.5 w-7 shrink-0 rounded-full bg-[var(--sc-white)] shadow-[0_0_8px_1px_var(--sc-ice)]" />Schneefallgrenze</span>
              <span className="flex items-center gap-2"><span className="w-7 shrink-0 border-t-2 border-dashed border-[var(--sc-white)]" />mögliche Grenze, solange es trocken ist</span>
              <span className="flex items-center gap-2"><span className="h-2.5 w-7 shrink-0 rounded-full bg-linear-to-r from-[#e9b064] to-[#a4d8f8] opacity-70" />Farbflächen: unterhalb warm, oberhalb eisblau (Lage zur Schneefallgrenze, keine Temperatur)</span>
              <span className="flex items-center gap-2"><span className="sc-wind-scale h-2.5 w-7 shrink-0 rounded-full" />Windfarben: sehr kalt eisweiss, kalt hellblau, um 0 °C türkis, mild goldgelb, warm orange</span>
              {(["rain", "sleet", "snow"] as const).map((ph) => <span key={ph} className="flex items-center gap-2"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: phaseCss(ph, 0.3) }} />{PLACE_TEXT[ph]}</span>)}
            </div>
            <p>Windteilchen ziehen mit dem gerechneten Wind entlang der Strecke durch alle Höhen; nahe am Boden gleiten sie dem Gelände nach (keine gerechnete Auf- oder Abwindstärke). Ihre Farben folgen in jeder Höhe der lokalen Lufttemperatur gemäss Temperaturskala, unabhängig von den Schneefallgrenzenflächen; kein Nachweis von Kalt- oder Warmluftzufuhr. Querwind erscheint kaum. Mehr Flocken/Tropfen bedeuten stärkeren Niederschlag. Balken: stündlicher Höchstwert entlang der Strecke, keine Summe über alle Orte.</p>
            <p className="text-[11px] leading-snug">Modellschätzung aus {q.data?.upperModel ?? "ICON-D2 (DWD)"} und {q.data?.surfaceModel ?? "ICON-CH1 (MeteoSchweiz)"}; zwischen den Modellstunden fliessend in Viertelstunden. Bei «Jetzt» ist die Schneefallgrenze mit den aktuellen Messwerten der Stationen in der Ostschweiz (Tal bis Säntis) abgeglichen{observed.info ? ` (${observed.info.count} Stationen)` : ""}; dieser Abgleich klingt über drei Stunden ab, danach gilt das Modell. Daten: Open-Meteo, MeteoSchweiz, eigene Stationen.</p>
          </div>}

          {expert && <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
            <span className="min-w-0 flex-1 basis-64">Klick in die Karte fügt einen Punkt hinzu, Punkte lassen sich ziehen, Doppelklick entfernt einen Punkt.</span>
            <button className={`${chip} bg-foreground/8 text-foreground hover:bg-foreground/14`} onClick={() => { setPoints(points.slice(0, 2)); setPresetId("custom"); }}>Nur Start/Ende</button>
            <button className={`${chip} inline-flex items-center gap-1.5 bg-foreground/8 text-foreground hover:bg-foreground/14`} onClick={() => {
              const name = prompt("Name der Strecke?"); if (!name) return;
              const n = [...saved.filter((s) => s.name !== name), { name, points }]; setSaved(n); persist({ saved: n }); setPresetId(`s:${name}`);
            }}><Save className="h-3 w-3" />Strecke speichern</button>
            {editor && <button onClick={exportImage} className={`${chip} inline-flex items-center gap-1.5 bg-foreground/8 text-foreground hover:bg-foreground/14`}><Download className="h-3 w-3" />Bild</button>}
          </div>}

          {expert && <details className="group text-sm">
            <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium text-foreground [&::-webkit-details-marker]:hidden">
              <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />Legende und Datenquellen
            </summary>
            <div className="mt-4 grid gap-x-8 gap-y-3 text-xs text-muted-foreground sm:grid-cols-2 lg:grid-cols-3">
              <div className="flex items-center gap-3"><span className="h-0.5 w-8 shrink-0 rounded-full bg-[var(--sc-white)] shadow-[0_0_8px_1px_var(--sc-ice)]" />Schneefallgrenze, wo Niederschlag fällt (Modellschätzung aus der Feuchtkugeltemperatur)</div>
              <div className="flex items-center gap-3"><span className="w-8 shrink-0 border-t-2 border-dashed border-[var(--sc-white)]" />Mögliche Schneefallgrenze bei trockenem Wetter</div>
              <div className="flex items-center gap-3"><span className="h-2.5 w-8 shrink-0 rounded-full bg-[var(--sc-ice)] opacity-35" />Übergangszone zwischen Schnee und Regen</div>
              <div className="flex items-center gap-3"><span className="w-8 shrink-0 border-t-2 border-dashed border-[var(--sc-teal)]" />Nullgradgrenze</div>
              <div className="flex items-center gap-3"><span className="flex w-8 shrink-0 gap-0.5">{(["rain", "sleet", "snow", "freezing"] as const).map((ph) => <span key={ph} className="h-2.5 flex-1 rounded-sm" style={{ background: phaseCss(ph, 0.3) }} />)}</span>Regen, Schneeregen, Schnee, gefrierender Regen: Farben wie im Radar, auf Karte, Profil und Zeitleiste</div>
              <div className="flex items-center gap-3"><span className="sc-temp-scale h-2.5 w-8 shrink-0 rounded-full" />Lufttemperatur: kalt blau, um 0 °C eisgrau, mild sandfarben, warm terrakotta; feine Linien gleicher Temperatur. Windpixel in der helleren Fassung derselben Farbfolge (sehr kalt eisweiss, warm orange)</div>
              <div className="flex items-center gap-3"><span className="w-8 shrink-0 text-center text-foreground">↗ 45</span>Windrichtung und -stärke in km/h in drei Höhen; ziehende Windteilchen zeigen die Strömung entlang der Strecke in allen Höhen</div>
              <div className="flex items-center gap-3"><span className="h-2.5 w-8 shrink-0 rounded-full bg-[#f2b56b] opacity-60" />Inversion: wärmere Luft liegt über kälterer</div>
              <div className="flex items-center gap-3"><span className="h-2.5 w-8 shrink-0 rounded-full bg-[#7fd0ff] opacity-60" />Kaltluftsee: die Inversion beginnt am Boden</div>
              <div className="flex items-center gap-3"><span className="w-8 shrink-0 border-t-2 border-dotted border-[#f0d3a8]" />Abkühlung: so weit drückt Niederschlag die Schneefallgrenze durch Verdunstungskühlung unter die Grenze nach reiner Lufttemperatur</div>
              <div className="flex items-center gap-3"><span className="w-8 shrink-0 text-center font-semibold" style={{ color: phaseCss("snow", 0.1) }}>80 %</span>Schneeanteil am Ort, falls Niederschlag fällt (aus der Feuchtkugeltemperatur am Boden)</div>
              <div className="flex items-center gap-3"><span className="mx-auto h-0 w-0 shrink-0 border-x-[5px] border-t-[7px] border-x-transparent border-t-[var(--sc-teal)]" /><span>Zeitleiste: stärkstes Absinken der Schneefallgrenze innert drei Stunden</span></div>
            </div>
            <p className="mt-4 text-[11px] leading-snug text-muted-foreground">
              Höhen: {q.data?.upperModel ?? "ICON-D2 (DWD)"}, Boden: {q.data?.surfaceModel ?? "ICON-CH1 (MeteoSchweiz)"}. Zwischen zwei Modellstunden blendet die Anzeige nur für den Übergang über. Die ersten drei Stunden sind mit aktuellen Stationsmessungen abgeglichen (abklingend). Daten: Open-Meteo, Karte © swisstopo.
            </p>
          </details>}
        </div>
      </div>
    </DashboardLayout>
  );
}
