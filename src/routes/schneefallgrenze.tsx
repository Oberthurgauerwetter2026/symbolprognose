import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronDown, Info, Maximize2, Minimize2 } from "lucide-react";
import { DashboardLayout } from "@/components/dashboard-layout";
import { useAnalyses } from "@/components/snowcast/section-chart";
import { SnowProfile, type Cursor, type ProfileLayers } from "@/components/snowcast/snow-profile";
import { SnowTimeline } from "@/components/snowcast/snow-timeline";
import { PRESET_ROUTES, analyseColumn, columnStepKm, haversineKm, sampleStops, type LatLon } from "@/lib/snowcast";
import { SECTION_CACHE, TERRAIN_CACHE, cachedLoad, deviceStore } from "@/lib/snowcast-cache";
import { loadSection, loadTerrain } from "@/lib/snowcast-data";
import { applyObserved } from "@/lib/snowcast-observed";
import { getLayerStations } from "@/lib/current-conditions.functions";
import { HIGH_TOP, WET_MM, autoTop, blendHour, forecastFromNow, sectionTimeAt, groundPhase, hourPreview, phaseCss, placeOutlook, type Phase } from "@/lib/snowcast-view";
import { mobileProductHeight } from '@/lib/mobile-product-fit';
import { canonicalLink, ogUrl, logoShareMeta } from '@/lib/seo';

export const Route = createFileRoute("/schneefallgrenze")({
  staticData: { sitemap: true },
  ssr: false,
  component: SnowcastPage,
  head: () => ({
    meta: [
      ...logoShareMeta(),
    ogUrl('/schneefallgrenze'),
      { title: "Schneefallgrenze · Vertikalschnitt Thurgau · Oberthurgauer Wetter" },
      { name: "description", content: "Meteorologischer Vertikalschnitt durch die Atmosphäre über Thurgau und Bodensee: Temperatur, Feuchte, Wind und geschätzte Schneefallgrenze." },
      { property: "og:title", content: "Schneefallgrenze · Vertikalschnitt" },
      { property: "og:description", content: "Wie tief sinkt die Schneefallgrenze im Thurgau? Vertikalschnitt mit ICON-Modelldaten." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ], links: [canonicalLink('/schneefallgrenze')],
  }),
});

const DEFAULT_LAYERS: ProfileLayers = { temp: true, iso: true, wind: true, precip: true, freezing: true, band: true, inv: true, cool: true };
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

function SnowcastPage() {
  const [points, setPoints] = useState<LatLon[]>(PRESET_ROUTES[0]!.points);
  const [presetId, setPresetId] = useState("fwr");
  const [hourIdx, setHourIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [cursor, setCursor] = useState<Cursor | null>(null);
  const [full, setFull] = useState(false);
  const [info, setInfo] = useState(false);
  // Standardansicht: hohe Achse nur für die laufende Sitzung zuschaltbar
  const [high, setHigh] = useState(false);
  // Handy: Auswahl, Grafik und Zeitleiste passen zusammen auf den Bildschirm
  const fitRef = useRef<HTMLDivElement>(null);
  const [fitH, setFitH] = useState<number | null>(null);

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
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const timer = setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, []);
  const observed = useMemo(() => applyObserved(q.data?.hours ?? [], stationsQ.data?.stations ?? [], now), [q.data, stationsQ.data, now]);
  const hours = useMemo(() => forecastFromNow(observed.hours, now), [observed.hours, now]);
  const nowIdx = 0, nowPos = 0;
  useEffect(() => { setHourIdx(0); }, [q.data]);
  useEffect(() => {
    if (!playing || !hours.length) return;
    const t = setInterval(() => setHourIdx((i) => (i + QUARTER > hours.length - 1 ? 0 : i + QUARTER)), STEP_MS); return () => clearInterval(t);
  }, [playing, hours.length]);
  const allAn = useMemo(() => hours.map((h) => h.columns.map((c) => analyseColumn(c.levels, c.ground))), [hours]);
  const previews = useMemo(() => hours.map((h, i) => hourPreview(h, allAn[i]!)), [hours, allAn]);
  // Höhenachse: über die ganze Prognose fest, damit sie beim Abspielen nicht springt
  const top = useMemo(() => {
    if (high) return HIGH_TOP;
    const g = Math.max(0, ...(hours[0]?.columns.map((c) => c.ground) ?? []), ...(terrainQ.data?.map((p) => p.z) ?? []));
    const snowMax = previews.reduce<number | null>((m, p) => (p.snowMax != null && (m == null || p.snowMax > m) ? p.snowMax : m), null);
    return autoTop(g, snowMax);
  }, [high, hours, previews, terrainQ.data]);
  const pos = useEasedIndex(Math.min(hourIdx, Math.max(0, hours.length - 1)), playing ? STEP_MS : 420, playing);
  // Zwischenzustand zweier Modellstunden: Linien und Felder wandern, statt zu springen
  const hour = useMemo(() => {
    const i0 = Math.floor(pos), a = hours[i0];
    return a ? { ...blendHour(a, hours[i0 + 1] ?? a, pos - i0), time: new Date(sectionTimeAt(hours, pos)!).toISOString() } : undefined;
  }, [hours, pos]);
  const an = useAnalyses(hour);
  const atNow = !playing && Math.abs(hourIdx - nowPos) < 1e-6;
  const sameRoute = hour?.columns.length === samples.length;
  const at = Math.min(hourIdx, Math.max(0, hours.length - 1)), idx = Math.floor(at + 1e-6), frac = at - idx;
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
  const stage = (
    <div className={full ? "weather-detail snowcast sc-shell fixed inset-0 z-[3000] flex flex-col gap-3 p-3 sm:p-5" : "space-y-3"}>
      <div className={`sc-stage relative overflow-hidden rounded-md ${full ? "min-h-0 flex-1" : ""}`}>
        <div id="snowcast-chart" className={`relative min-w-0 p-2 sm:p-3 ${full ? "h-full" : ""}`}>
          <button onClick={() => setFull((f) => !f)} aria-label={full ? "Vollbild schliessen" : "Höhenprofil im Vollbild"} className="sc-glass absolute right-3 top-3 z-20 inline-flex h-9 w-9 items-center justify-center rounded-md text-foreground">
            {full ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
          {hour && atNow && observed.info && !cursor && <div data-testid="snowcast-measured" className="sc-glass pointer-events-none absolute left-14 top-3 z-10 rounded-md px-2 py-1 text-[10.5px] font-semibold leading-none text-foreground">Gemessen {new Date(observed.info.at).toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit" })}</div>}
          {!hour && <div className="flex h-[320px] items-center justify-center text-sm text-muted-foreground">{q.error ? (q.error as Error).message : "Modelldaten werden geladen …"}</div>}
          {hour && <div key={hour.columns.length + ":" + (hour.columns[0]?.sample.lat ?? 0) + ":" + (hour.columns.at(-1)?.sample.lon ?? 0)} className={`sc-in transition-opacity duration-300 ${full ? "h-full" : ""} ${q.isPlaceholderData ? "opacity-40" : ""}`}>
            <SnowProfile hour={hour} marks={sameRoute ? noted : []} terrain={sameRoute ? terrainQ.data ?? null : null} layers={DEFAULT_LAYERS} cursor={cursor} onCursor={setCursor} top={top} fill={full} simple height={fitH} />
          </div>}
        </div>
      </div>
      <SnowTimeline hours={hours} previews={previews} idx={idx} frac={frac} nowPos={nowPos} pos={pos} nowIdx={nowIdx} playing={playing} onToggle={() => setPlaying((p) => !p)} onNow={() => { setNow(Date.now()); setPlaying(false); setHourIdx(nowPos); }} atNow={atNow} onChange={(i) => { setPlaying(false); setHourIdx(i); }}
        speed={1} onSpeed={() => {}} dropAt={null} simple />
    </div>
  );
  const ready = hour != null;
  useEffect(() => {
    const el = fitRef.current;
    if (!el || full) { setFitH(null); return; }
    const media = window.matchMedia("(max-width: 639px)");
    let frame = 0;
    const measure = () => {
      frame = 0;
      if (!media.matches && window.innerWidth < 1024) { setFitH(null); return; }
      const chart = el.querySelector<HTMLElement>("[data-snowcast-profile]"); if (!chart) return;
      // Die aufgeklappte Legende darf nach unten wachsen, ohne die Grafik zu stauchen
      const extra = el.querySelector<HTMLElement>('[data-testid="snowcast-info"]')?.getBoundingClientRect().height ?? 0;
      const box = el.getBoundingClientRect();
      const h = media.matches
        ? Math.min(480, mobileProductHeight(window.innerHeight, box.top + window.scrollY, box.height - (extra ? extra + 12 : 0), chart.getBoundingClientRect().height, 230))
        : Math.max(420, Math.min(1400, window.innerHeight - (box.top + window.scrollY) - (box.height - chart.getBoundingClientRect().height - (extra ? extra + 12 : 0)) - 24));
      setFitH((prev) => (prev != null && Math.abs(prev - h) < 2 ? prev : h));
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const ro = new ResizeObserver(schedule); ro.observe(el);
    window.addEventListener("resize", schedule); media.addEventListener("change", schedule);
    schedule();
    return () => { cancelAnimationFrame(frame); ro.disconnect(); window.removeEventListener("resize", schedule); media.removeEventListener("change", schedule); };
  }, [full, ready]);

  return (
    <DashboardLayout title="Schneefallgrenze" subtitle="Wo schneit es? Schneefallgrenze entlang der Strecke">
      <div ref={fitRef} className="snowcast mx-auto w-full max-w-[1500px] px-3 py-4 sm:px-4 sm:py-5">
        <div className="space-y-3 sm:space-y-4">
          {/* Standard ohne Kopfzeile: Schneefallgrenze und Uhrzeit stehen in der Grafik und am Filmstreifen (Nutzerwunsch) */}
          {/* Feste Strecken und Höhenwahl */}
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 max-w-full flex-1 sm:flex-none">
              <select aria-label="Strecke" className="h-10 w-full max-w-full appearance-none truncate rounded-md border border-border bg-card pl-3 pr-9 text-sm font-semibold text-card-foreground outline-hidden [&>option]:bg-white [&>option]:text-[#122d4d] focus-visible:ring-2 focus-visible:ring-ring" value={presetId} onChange={(e) => {
                const id = e.target.value; setPresetId(id);
                const p = PRESET_ROUTES.find((r) => r.id === id)?.points;
                if (p) setPoints(p);
              }}>
                {PRESET_ROUTES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white" />
            </div>
            {<button data-testid="snowcast-high" onClick={() => setHigh((v) => !v)} aria-pressed={high} aria-label="Höhe bis 5'000 m anzeigen" className={`ml-auto inline-flex h-10 shrink-0 items-center justify-center rounded-md px-2.5 text-xs font-semibold tabular-nums transition-colors ${high ? "bg-foreground text-background" : "sc-glass text-foreground"}`}>5'000 m</button>}
            {<button onClick={() => setInfo((v) => !v)} aria-expanded={info} aria-label="Legende und Datenquellen" className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md transition-colors ${info ? "bg-accent text-accent-foreground" : "sc-glass text-foreground"}`}><Info className="h-4 w-4" /></button>}
          </div>

          {/* Profil, im Vollbild über der ganzen Seite */}
          {full ? createPortal(stage, document.body) : stage}

          {info && <div data-testid="snowcast-info" className="space-y-2 text-xs text-muted-foreground">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <span className="flex items-center gap-2"><span className="h-0.5 w-7 shrink-0 rounded-full bg-[var(--sc-white)] shadow-[0_0_8px_1px_var(--sc-ice)]" />Schneefallgrenze</span>
              <span className="flex items-center gap-2"><span className="w-7 shrink-0 border-t-2 border-dashed border-[var(--sc-white)]" />Mögliche Grenze bei Trockenheit</span>
              <span className="flex items-center gap-2"><span className="h-2.5 w-7 shrink-0 rounded-full bg-linear-to-r from-[#e9b064] to-[#a4d8f8] opacity-70" />Flächen: unten sandfarben, oben eisblau – keine Temperatur</span>
              <span className="flex items-center gap-2"><span className="sc-wind-scale h-2.5 w-7 shrink-0 rounded-full" />Windfarben: kalt eisweiss/blau → warm orange</span>
              {(["rain", "sleet", "snow"] as const).map((ph) => <span key={ph} className="flex items-center gap-2"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: phaseCss(ph, 0.3) }} />{PLACE_TEXT[ph]}</span>)}
            </div>
            <p>Windpixel: Strömung entlang der Strecke, Farbe nach Lufttemperatur; kein Auf-/Abwind oder Nachweis von Luftzufuhr. Querwind kaum sichtbar. Mehr Tropfen/Flocken = stärkerer Niederschlag. Balken = stündliches Maximum entlang der Strecke, keine Ortssumme.</p>
            <p className="text-[11px] leading-snug">Modell: {q.data?.upperModel ?? "ICON-D2 (DWD)"} + {q.data?.surfaceModel ?? "ICON-CH1 (MeteoSchweiz)"}. Messabgleich{observed.info ? ` (${observed.info.count} Stationen)` : ""} klingt über 3 Stunden ab. Daten: Open-Meteo, MeteoSchweiz, eigene Stationen.</p>
          </div>}

        </div>
      </div>
    </DashboardLayout>
  );
}
