import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronDown, CloudOff, CloudRain, CloudSnow, Download, Maximize2, Minimize2, Save, Snowflake } from "lucide-react";
import { DashboardLayout } from "@/components/dashboard-layout";
import { hasStoredAdminLogin } from "@/components/admin/use-admin-session";
import { useAnalyses } from "@/components/snowcast/section-chart";
import { SnowProfile, type Cursor, type ProfileLayers } from "@/components/snowcast/snow-profile";
import { SnowTimeline } from "@/components/snowcast/snow-timeline";
import { PRESET_ROUTES, haversineKm, sampleRoute, type LatLon } from "@/lib/snowcast";
import { loadSection, loadTerrain } from "@/lib/snowcast-data";
import { SC, blendHour, dirName, fmtM, hourPreview, probeAt, sectionSummary, type SummaryIcon } from "@/lib/snowcast-view";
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
const DEFAULT_LAYERS: ProfileLayers = { temp: true, iso: true, wind: true, precip: true, freezing: true, band: true };
const LAYER_LABELS: [keyof ProfileLayers, string][] = [["temp", "Temperatur"], ["iso", "Isothermen"], ["wind", "Wind"], ["precip", "Niederschlag"], ["freezing", "Nullgradgrenze"], ["band", "Unsicherheit"]];
const SUMMARY_ICON: Record<SummaryIcon, typeof Snowflake> = { dry: CloudOff, snow: Snowflake, sleet: CloudSnow, rain: CloudRain, mixed: CloudSnow };

/** Läuft weich auf die gewählte Stunde zu; grosse Sprünge und «Bewegung reduzieren» wechseln sofort. */
function useEasedIndex(target: number, ms = 520) {
  const [pos, setPos] = useState(target);
  const ref = useRef(target);
  useEffect(() => {
    const from = ref.current;
    if (Math.abs(target - from) > 2.5 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { ref.current = target; setPos(target); return; }
    let raf = 0; const t0 = performance.now();
    const step = (now: number) => {
      const f = Math.min(1, (now - t0) / ms), e = f < 0.5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2, v = from + (target - from) * e;
      ref.current = v; setPos(v);
      if (f < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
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

  useEffect(() => {
    setEditor(hasStoredAdminLogin());
    try {
      const s = JSON.parse(localStorage.getItem(STORE) ?? localStorage.getItem(STORE_OLD) ?? "null");
      if (s?.layers) setLayers({ ...DEFAULT_LAYERS, ...s.layers });
      if (Array.isArray(s?.saved)) setSaved(s.saved);
    } catch { /* ignore */ }
  }, []);
  const persist = (next: { layers?: ProfileLayers; saved?: typeof saved }) =>
    localStorage.setItem(STORE, JSON.stringify({ layers: next.layers ?? layers, saved: next.saved ?? saved }));
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setFull(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);

  const samples = useMemo(() => sampleRoute(points, points.length > 3 || haversineKm(points[0]!, points.at(-1)!) > 100 ? 8 : 3), [points]);
  const marks = useMemo(() => {
    let acc = 0; return points.map((p, i) => { if (i) acc += haversineKm(points[i - 1]!, p); return { km: acc, name: p.name ?? `P${i + 1}` }; });
  }, [points]);
  const key = samples.map((s) => `${s.lat.toFixed(3)},${s.lon.toFixed(3)}`).join(";");
  const q = useQuery({ queryKey: ["snowcast", key], queryFn: () => loadSection(samples), staleTime: 15 * 60_000, placeholderData: keepPreviousData });
  const terrainQ = useQuery({ queryKey: ["snowcast-terrain", key], queryFn: () => loadTerrain(points), staleTime: Infinity, retry: 1 });
  const hours = q.data?.hours ?? [];
  const nowIdx = useMemo(() => { const n = Date.now(); const i = hours.findIndex((h) => new Date(h.time).getTime() > n); return Math.max(0, i - 1); }, [hours]);
  useEffect(() => { setHourIdx(nowIdx); }, [nowIdx]);
  useEffect(() => {
    if (!playing || !hours.length) return;
    const t = setInterval(() => setHourIdx((i) => (i + 1) % hours.length), 1100); return () => clearInterval(t);
  }, [playing, hours.length]);
  const previews = useMemo(() => hours.map((h) => hourPreview(h)), [hours]);
  const pos = useEasedIndex(Math.min(hourIdx, Math.max(0, hours.length - 1)));
  // Zwischenzustand zweier Modellstunden: Linien und Felder wandern, statt zu springen
  const hour = useMemo(() => {
    const i0 = Math.floor(pos), a = hours[i0];
    return a ? blendHour(a, hours[i0 + 1] ?? a, pos - i0) : undefined;
  }, [hours, pos]);
  const an = useAnalyses(hour);
  const view = useMemo(() => (hour ? hourPreview(hour, an) : null), [hour, an]);
  const summary = view ? sectionSummary(view) : null;
  const Icon = summary ? SUMMARY_ICON[summary.icon] : Snowflake;
  const w2 = hour?.columns[Math.floor(hour.columns.length / 2)]?.levels.reduce<{ z: number; ws: number; wd: number } | null>((b, l) => (!b || Math.abs(l.z - 2000) < Math.abs(b.z - 2000) ? l : b), null);
  const spot = hour && cursor ? probeAt(hour, an, cursor.km, null) : null;
  const sameRoute = hour?.columns.length === samples.length;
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
  const chip = "rounded-full px-3 py-1.5 text-xs font-medium transition-colors";

  const stage = (
    <div className={full ? "weather-detail snowcast sc-shell fixed inset-0 z-[3000] flex flex-col gap-3 p-3 sm:p-5" : "space-y-4"}>
      <div className={`sc-stage relative overflow-hidden rounded-2xl ${full ? "min-h-0 flex-1" : "grid lg:grid-cols-[minmax(260px,30%)_minmax(0,1fr)]"}`}>
        {!full && <div className="weather-light relative h-56 lg:h-auto">
          <div className="absolute inset-0">
            <Suspense fallback={<div className="h-full animate-pulse bg-muted" />}>
              <RouteMap points={points} samples={samples} fitKey={fitKey} editable onChange={(p) => { setPoints(p); setPresetId("custom"); }}
                cursor={sameRoute && spot ? { lat: spot.lat, lon: spot.lon } : null} onHover={(km) => setCursor(km == null ? null : { km, z: null })} />
            </Suspense>
          </div>
        </div>}
        <div id="snowcast-chart" className={`relative min-w-0 p-2 sm:p-3 ${full ? "h-full" : ""}`}>
          <button onClick={() => setFull((f) => !f)} aria-label={full ? "Vollbild schliessen" : "Höhenprofil im Vollbild"} className="sc-glass absolute right-3 top-3 z-20 inline-flex h-9 w-9 items-center justify-center rounded-full text-foreground">
            {full ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
          {!hour && <div className="flex h-[320px] items-center justify-center text-sm text-muted-foreground">{q.error ? (q.error as Error).message : "Modelldaten werden geladen …"}</div>}
          {hour && <div key={hour.columns.length + ":" + (hour.columns[0]?.sample.lat ?? 0) + ":" + (hour.columns.at(-1)?.sample.lon ?? 0)} className={`sc-in transition-opacity duration-300 ${full ? "h-full" : ""} ${q.isPlaceholderData ? "opacity-40" : ""}`}>
            <SnowProfile hour={hour} marks={sameRoute ? marks : []} terrain={sameRoute ? terrainQ.data ?? null : null} layers={layers} cursor={cursor} onCursor={setCursor} fill={full} />
          </div>}
        </div>
      </div>
      <SnowTimeline hours={hours} previews={previews} idx={Math.min(hourIdx, Math.max(0, hours.length - 1))} pos={pos} nowIdx={nowIdx} playing={playing} onToggle={() => setPlaying((p) => !p)} onChange={(i) => { setPlaying(false); setHourIdx(i); }} />
    </div>
  );

  return (
    <DashboardLayout title="Bodensee SnowCast" subtitle="Vertikalschnitt & Schneefallgrenze · Expertenrubrik">
      <div className="snowcast mx-auto w-full max-w-[1500px] px-3 py-4 sm:px-4 sm:py-5">
        <div className="sc-shell space-y-6 rounded-3xl p-4 sm:space-y-8 sm:p-7">
          {/* Lage und Kennzahlen */}
          <header className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end lg:gap-10">
            <div className="flex min-w-0 items-start gap-4">
              <div className="sc-glass flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-[var(--sc-ice)]"><Icon className="h-7 w-7" strokeWidth={1.6} /></div>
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
          </header>

          {/* Strecke und Ebenen */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 max-w-full">
              <select aria-label="Strecke" className="sc-glass w-full max-w-full appearance-none truncate rounded-full py-2 pl-4 pr-9 text-sm font-medium text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring" value={presetId} onChange={(e) => {
                const id = e.target.value; setPresetId(id);
                const p = PRESET_ROUTES.find((r) => r.id === id)?.points ?? saved.find((s) => `s:${s.name}` === id)?.points;
                if (p) { setPoints(p); setFitKey(id + Date.now()); }
              }}>
                {PRESET_ROUTES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                {saved.map((s) => <option key={s.name} value={`s:${s.name}`}>★ {s.name}</option>)}
                {presetId === "custom" && <option value="custom">Eigene Strecke</option>}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            </div>
            <div className="flex flex-wrap gap-1.5 lg:ml-auto" role="group" aria-label="Wetterebenen">
              {LAYER_LABELS.map(([k, label]) => <button key={k} aria-pressed={layers[k]} onClick={() => toggle(k)} className={`${chip} ${layers[k] ? "bg-[var(--sc-ice)]/20 text-foreground ring-1 ring-inset ring-[var(--sc-ice)]/45" : "bg-foreground/6 text-muted-foreground hover:bg-foreground/12"}`}>{label}</button>)}
            </div>
          </div>

          {/* Karte und Profil auf einer gemeinsamen Fläche; im Vollbild über der ganzen Seite */}
          {full ? createPortal(stage, document.body) : stage}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
            <span className="min-w-0 flex-1 basis-64">Klick in die Karte fügt einen Punkt hinzu, Punkte lassen sich ziehen, Doppelklick entfernt einen Punkt.</span>
            <button className={`${chip} bg-foreground/8 text-foreground hover:bg-foreground/14`} onClick={() => { setPoints(points.slice(0, 2)); setPresetId("custom"); }}>Nur Start/Ende</button>
            <button className={`${chip} inline-flex items-center gap-1.5 bg-foreground/8 text-foreground hover:bg-foreground/14`} onClick={() => {
              const name = prompt("Name der Strecke?"); if (!name) return;
              const n = [...saved.filter((s) => s.name !== name), { name, points }]; setSaved(n); persist({ saved: n }); setPresetId(`s:${name}`);
            }}><Save className="h-3 w-3" />Strecke speichern</button>
            {editor && <button onClick={exportImage} className={`${chip} inline-flex items-center gap-1.5 bg-foreground/8 text-foreground hover:bg-foreground/14`}><Download className="h-3 w-3" />Bild</button>}
          </div>

          <details className="group text-sm">
            <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium text-foreground [&::-webkit-details-marker]:hidden">
              <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />Legende und Datenquellen
            </summary>
            <div className="mt-4 grid gap-x-8 gap-y-3 text-xs text-muted-foreground sm:grid-cols-2 lg:grid-cols-3">
              <div className="flex items-center gap-3"><span className="h-0.5 w-8 shrink-0 rounded-full bg-[var(--sc-white)] shadow-[0_0_8px_1px_var(--sc-ice)]" />Schneefallgrenze (Modellschätzung, berücksichtigt Verdunstungskühlung)</div>
              <div className="flex items-center gap-3"><span className="h-2.5 w-8 shrink-0 rounded-full bg-[var(--sc-ice)] opacity-35" />Unsicherheit der Schneefallgrenze</div>
              <div className="flex items-center gap-3"><span className="w-8 shrink-0 border-t-2 border-dashed border-[var(--sc-teal)]" />Nullgradgrenze</div>
              <div className="flex items-center gap-3"><span className="sc-temp-scale h-2.5 w-8 shrink-0 rounded-full" />Lufttemperatur: kalt blau, um 0 °C eisgrau, mild sandfarben; feine Linien alle 5 °C</div>
              <div className="flex items-center gap-3"><span className="w-8 shrink-0 text-center text-foreground">↗ 45</span>Windrichtung und -stärke in km/h auf 1'000, 2'000 und 3'000 m</div>
              <div className="flex items-center gap-3"><span className="w-8 shrink-0 text-center text-foreground">• ❘</span>Fallende Flocken und Tropfen, wo das Modell Niederschlag rechnet; weisse Kante = Schnee bis zum Boden</div>
            </div>
            <p className="mt-4 text-[11px] leading-snug text-muted-foreground">
              Höhen: {q.data?.upperModel ?? "ICON-D2 (DWD)"}, Boden: {q.data?.surfaceModel ?? "ICON-CH1 (MeteoSchweiz)"}. Zwischen zwei Modellstunden blendet die Anzeige nur für den Übergang über. Daten: Open-Meteo, Karte © swisstopo.
            </p>
          </details>
        </div>
      </div>
    </DashboardLayout>
  );
}
