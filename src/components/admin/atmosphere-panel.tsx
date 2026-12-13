import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { AIR_PLACES, HUMIDITY_STOPS, SPEED_STOPS, airObservations, compass, dewpoint, airFromNow, humidityRgb, loadAtmosphere, okta, speedRgb, thetaE, thetaW, zeroHeights, type AirHour } from '@/lib/atmosphere';
import { airProfile, bulkShear, heightAtPressure, helicity, liftParcel, mixedParcel, precipitableWater, stormMotion, surfaceParcel } from '@/lib/convection';
import { getLayerStations, getSunStations } from '@/lib/current-conditions.functions';
import { tempRgb } from '@/lib/snowcast-view';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { airTime, DECKS, HODOGRAPH_BANDS, Hodograph, LevelTable, SkewT, Sounding, TimeHeight } from './atmosphere-charts';
import { WindLevels } from './wind-levels';

const text = (n: number | null | undefined, unit: string, digits = 1) => n == null ? 'nicht verfügbar' : `${n.toFixed(digits)} ${unit}`;
const card = 'rounded-lg border border-border bg-card p-3 sm:p-5';
function Facts({ items }: { items: [string, string][] }) {
  return <dl className="grid grid-cols-2 gap-4 border-t border-border pt-4 sm:grid-cols-4">{items.map(([title, value]) => <div key={title}><dt className="text-xs text-muted-foreground">{title}</dt><dd className="mt-1 font-semibold">{value}</dd></div>)}</dl>;
}
function Scale({ label, stops, tone, unit }: { label: string; stops: number[]; tone: (v: number) => number[]; unit: string }) {
  return <div aria-label={label} className="mb-2 flex flex-wrap gap-2 text-xs">{stops.map(v => <span key={v} className="inline-flex items-center gap-1"><span className="inline-block h-3 w-5 rounded-sm" style={{ background: `rgb(${tone(v).join(',')})` }} />{v} {unit}</span>)}</div>;
}

/** Everything derived from one model hour; nothing here is measured. */
function analyse(hour: AirHour) {
  const profile = airProfile(hour), storm = stormMotion(profile);
  const level = (p: number | null | undefined) => { if (p == null) return 'nicht vorhanden'; const z = heightAtPressure(profile, p); return `${Math.round(p)} hPa${z === null ? '' : ` · ${Math.round(z / 10) * 10} m`}`; };
  const strongest = hour.levels.reduce<AirHour['levels'][number] | null>((best, l) => l.ws !== null && (best === null || l.ws > best.ws!) ? l : best, null);
  return { profile, storm, level, strongest, surfaceParcel: liftParcel(profile, surfaceParcel(profile)), mixed: liftParcel(profile, mixedParcel(profile)), water: precipitableWater(profile), shear1: bulkShear(profile, 1000), shear6: bulkShear(profile, 6000), srh1: helicity(profile, 1000, storm), srh3: helicity(profile, 3000, storm) };
}

export default function AtmospherePanel() {
  const [place, setPlace] = useState<string>('guettingen'), [index, setIndex] = useState(0), [now, setNow] = useState(() => Date.now()), [view, setView] = useState('wind'), [playing, setPlaying] = useState(false), [pace, setPace] = useState(500);
  const selected = AIR_PLACES.find(p => p.id === place) ?? AIR_PLACES[0];
  const q = useQuery({ queryKey: ['admin', 'atmosphere', place], queryFn: () => loadAtmosphere(selected), staleTime: 30 * 60000, retry: false });
  useEffect(() => { const update = () => setNow(Date.now()); const id = setInterval(update, 60000); document.addEventListener('visibilitychange', update); return () => { clearInterval(id); document.removeEventListener('visibilitychange', update); }; }, []);
  const measurements = useQuery({ queryKey: ['admin', 'atmosphere-observations'], queryFn: async () => { const [column, names] = await Promise.all([getLayerStations(), getSunStations()]); return { stations: column.stations, names }; }, staleTime: 5 * 60000, refetchInterval: 5 * 60000, retry: false });
  const observed = airObservations(measurements.data?.stations ?? [], selected, now);
  const hours = useMemo(() => airFromNow(q.data?.hours ?? [], now), [q.data, now]), at = Math.min(index, hours.length - 1), picked = hours[at];
  const a = useMemo(() => picked ? analyse(picked) : null, [picked]);
  const count = hours.length;
  useEffect(() => { if (!playing || count < 2) return; const id = setInterval(() => setIndex(i => (Math.min(i, count - 1) + 1) % count), pace); return () => clearInterval(id); }, [playing, pace, count]);
  const step = (by: number) => { setPlaying(false); setIndex((at + by + count) % count); };
  const l850 = picked?.levels.find(l => l.p === 850), s = picked?.surface, sb = a?.surfaceParcel, ml = a?.mixed;
  const speed = (ms: number | null | undefined) => ms == null ? 'nicht verfügbar' : `${ms.toFixed(1)} m/s (${Math.round(ms * 1.944)} kn)`;
  const section = (mode: 'temp' | 'wind' | 'moist', title: string, legend: ReactNode) => <section className={card}>
    <h2 className="text-lg font-semibold">{title} · nächste 48 Stunden</h2>{legend}
    <TimeHeight hours={hours} index={at} onPick={setIndex} mode={mode} />
  </section>;
  return <div className="space-y-5">
    <div className="flex flex-wrap items-end gap-3">
      <label className="grid gap-1 text-sm">Standort<select aria-label="Standort" className="h-10 rounded-md border border-input bg-background px-3 text-foreground" value={place} onChange={e => { setPlace(e.target.value); setIndex(0); }}>{AIR_PLACES.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <Button variant="outline" onClick={() => { setNow(Date.now()); setIndex(0); }}>Jetzt</Button>
      <Button variant="ghost" disabled={q.isFetching} onClick={() => { void q.refetch(); void measurements.refetch(); }}>Daten aktualisieren</Button>
    </div>
    <p className="text-sm text-muted-foreground">Modellprofil für {selected.name}, kein gemessener Radiosondenaufstieg. Auch «Jetzt» stammt aus ICON-D2; Bodenstationen messen nicht die gesamte Atmosphäre.</p>
    <section aria-label="Letzte Stationsmessungen" className={card}>
      <h2 className="text-lg font-semibold">Letzte Messungen in der Umgebung</h2>
      <p className="text-sm text-muted-foreground">Boden- und Bergstationen bis 50 km: Temperatur, Feuchte und daraus berechneter Taupunkt. Kein gemessener Höhenaufstieg; die Diagramme bleiben unveränderte Modellprofile. Messungen älter als 45 Minuten werden nicht als aktuell gezeigt.</p>
      {measurements.isPending ? <p role="status">Messungen werden geladen …</p> : !observed.length ? <p role="status">Keine aktuellen, vollständigen Stationsmessungen verfügbar.</p> : <details className="mt-3">
        <summary className="cursor-pointer text-sm font-medium">{observed.length} aktuelle Stationen · nächster Messpunkt: {airTime(observed[0]!.station.t)} · vor {Math.floor((now - observed[0]!.station.t) / 60000)} Min.</summary>
        <ul className="mt-3 space-y-2 text-sm">{observed.map(({ station: st, distance }) => <li key={st.id} className="border-t border-border pt-2"><strong>{measurements.data?.names.find(n => n.id === st.id)?.name ?? `Station bei ${st.lat.toFixed(3)} / ${st.lon.toFixed(3)}`}</strong> · {Math.round(st.altitude)} m · {distance.toFixed(1)} km<br />Gemessen {airTime(st.t)} · vor {Math.floor((now - st.t) / 60000)} Min. · T {text(st.temperature, '°C')} · Td {text(dewpoint(st.temperature!, st.humidity), '°C')} · Feuchte {Math.round(st.humidity)} %</li>)}</ul>
      </details>}
    </section>
    <p data-testid="atmosphere-data-status" className="text-sm text-muted-foreground">Modell: ICON-D2 · {q.data ? `Daten abgerufen ${airTime(q.data.fetched)}` : 'Daten noch nicht verfügbar'}. Der Abrufzeitpunkt ist nicht der Modelllauf: dessen Startzeit ist hier nicht bestätigt. Gewählter Zustand: {picked ? airTime(picked.time) : 'nicht verfügbar'}. Wind und Höhenstruktur stammen aus dem Modell, nicht aus diesen Stationsmessungen.</p>
    {q.isPending ? <p role="status">Atmosphäre wird geladen …</p> : q.isError ? <p role="alert">{q.error.message} Bitte später erneut versuchen.</p> : !picked || !a ? <p role="alert">Der Modelllauf deckt die aktuelle Zeit nicht mehr ab. Bitte Daten aktualisieren.</p> : <>
      <Tabs value={view} onValueChange={setView}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="wind">Wind</TabsTrigger><TabsTrigger value="moist">Wolken & Feuchte</TabsTrigger><TabsTrigger value="temp">Temperatur</TabsTrigger><TabsTrigger value="sounding">Sounding & Konvektion</TabsTrigger>
        </TabsList>
        <TabsContent value="wind" className="space-y-5">
          <section className={card}>
            <h2 className="text-lg font-semibold">Wind über das ganze Höhenprofil · {airTime(picked.time)}</h2>
            <p className="mb-3 text-sm text-muted-foreground">Die Luftsäule über {selected.name}, von Süden her gesehen: Boden unten, Norden hinten, Osten rechts. Die Teilchen ziehen auf jeder Höhe in der echten Windrichtung, umso schneller, je stärker der Wind; zwischen den Druckflächen ist der Wind interpoliert. Mit Scrollrad, Zweifinger-Geste oder «+» lässt sich die Höhe aufziehen: Dann erscheinen die Zwischenhöhen des Modells (z. B. 800 und 900 hPa) mit eigenen Werten; mit «≈» markierte Werte sind dazwischen interpoliert. Farbe: Stärke · Pfeil rechts: Richtung auf der Karte (Norden oben).</p>
            <WindLevels profile={a.profile} hasSurface={Boolean(s)} />
            <Facts items={[['Böen am Boden', text(s?.gust, 'km/h', 0)], ['Stärkster Wind der Säule', a.strongest ? `${Math.round(a.strongest.ws!)} km/h auf ${a.strongest.p} hPa${a.strongest.wd === null ? '' : ` aus ${compass(a.strongest.wd)}`}` : 'nicht verfügbar'], ['Scherung 0–1 km', speed(a.shear1)], ['Scherung 0–6 km', speed(a.shear6)]]} />
          </section>
          {section('wind', 'Wind im Zeit-Höhen-Schnitt', <><p className="mb-2 text-sm text-muted-foreground">Farbe: Windgeschwindigkeit · Windfiedern in Knoten, alle drei Stunden</p><Scale label="Windfarbskala" stops={SPEED_STOPS.slice(0, 7).map(x => x[0])} tone={speedRgb} unit="km/h" /></>)}
        </TabsContent>
        <TabsContent value="moist" className="space-y-5">
          {section('moist', 'Wolken und Feuchte', <><p className="mb-2 text-sm text-muted-foreground">Helle Flächen: Wolken auf ihrer Höhe, je dicker, desto dichter bedeckt · dezente Farbe dahinter: relative Feuchte · gestrichelte Linien: Grenzen zwischen tiefen, mittelhohen und hohen Wolken · blaue Punkte: 0 °C · Säulen unten: Bedeckung je Stockwerk in Achteln (voll = 8/8), darunter Niederschlag je Stunde</p><Scale label="Feuchtefarbskala" stops={HUMIDITY_STOPS.slice(0, 6).map(x => x[0])} tone={humidityRgb} unit="%" /></>)}
          <section className={card}>
            <h2 className="text-lg font-semibold">Wolken und Wasserdampf · {airTime(picked.time)}</h2>
            <ul data-testid="air-cloud-now" className="my-4 grid gap-2">{DECKS.map(d => { const cover = s?.[d.key] ?? null; return <li key={d.key} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_3.5rem] items-center gap-3 text-sm">
              <span><span className="font-medium">{d.label}</span><span className="block text-xs text-muted-foreground">{d.range}</span></span>
              <span data-okta={okta(cover) ?? ''} className="grid h-5 grid-cols-8 gap-0.5">{Array.from({ length: 8 }, (_, i) => <span key={i} className={`rounded-xs ${i < (okta(cover) ?? 0) ? 'bg-slate-200' : 'bg-slate-800'}`} />)}</span>
              <span className="text-right font-semibold">{cover === null ? '–' : `${okta(cover)}/8`}<span className="block text-xs font-normal text-muted-foreground">{cover === null ? '' : `${Math.round(cover)} %`}</span></span>
            </li>; })}</ul>
            <Facts items={[['Niederschlag (Stunde davor)', text(s?.precip, 'mm')], ['Ausfällbares Wasser', text(a.water, 'mm')], ['Wolkenbasis eines Bodenpakets', a.level(sb?.lcl)], ['Feuchte auf 850 hPa', text(l850?.rh, '%', 0)], ['Taupunkt am Boden', text(s?.td, '°C')]]} />
            <p className="mt-3 text-xs text-muted-foreground">Die Bewölkung je Höhe leitet der Datenanbieter aus der Modellfeuchte ab; sie ist ein Hinweis, kein Wolkennachweis. Das ausfällbare Wasser umfasst die Säule bis 200 hPa.</p>
          </section>
        </TabsContent>
        <TabsContent value="temp" className="space-y-5">
          {section('temp', 'Temperatur im Zeit-Höhen-Schnitt', <><p className="mb-2 text-sm text-muted-foreground">Farbe: Temperatur · Schraffur: T − Td unter 2 K · weisse Punkte: 0 °C · helle Punkte: −10 °C · Windfiedern in Knoten</p><Scale label="Temperaturfarbskala" stops={[-40, -20, -10, 0, 10, 20]} tone={tempRgb} unit="°C" /></>)}
          <section className={card}><h2 className="text-lg font-semibold">Luftmasse · {airTime(picked.time)}</h2><p className="text-sm text-muted-foreground">Rot: Temperatur · Blau: Taupunkt · Violett gestrichelt: θw (pseudopotentielle Feuchttemperatur) jeder Höhe. Temperaturachse gerade, nicht geneigt.</p><Sounding hour={picked} /><Facts items={airMass(picked)} /></section>
        </TabsContent>
        <TabsContent value="sounding" className="space-y-5">
          <section className={card}>
            <h2 className="text-lg font-semibold">Skew-T · {airTime(picked.time)}</h2>
            <p className="text-sm text-muted-foreground">Rot: Temperatur · Blau: Taupunkt · Gelb gestrichelt: vom Boden gehobenes Luftpaket · rote Fläche: Auftrieb (CAPE) · blaue Fläche: Sperre (CIN) · feine Linien: Isothermen, Trocken- (orange) und Feuchtadiabaten (grün).{s ? '' : ' Für diese Stunde fehlen Bodenwerte; das Paket startet auf der untersten Druckfläche.'}</p>
            <SkewT profile={a.profile} parcel={sb ?? null} />
            <Facts items={[['CAPE Bodenpaket', text(sb?.cape, 'J/kg', 0)], ['CIN Bodenpaket', sb?.cin == null ? 'keine freie Konvektion' : text(sb.cin, 'J/kg', 0)], ['CAPE Mischungsschicht 50 hPa', text(ml?.cape, 'J/kg', 0)], ['CAPE laut ICON-D2', text(s?.cape, 'J/kg', 0)], ['Lifted Index', text(sb?.lifted, 'K')], ['Kondensationsniveau (HKN)', a.level(sb?.lcl)], ['Freie Konvektion (NFK)', a.level(sb?.lfc)], ['Gleichgewichtsniveau (GGN)', a.level(sb?.el)], ['Ausfällbares Wasser', text(a.water, 'mm')], ...airMass(picked).slice(1)]} />
          </section>
          <section className={card}>
            <h2 className="text-lg font-semibold">Hodograph und Scherung · {airTime(picked.time)}</h2>
            <div className="grid gap-4 sm:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] sm:items-center">
              <Hodograph profile={a.profile} storm={a.storm} />
              <div>
                <ul className="mb-3 flex flex-wrap gap-3 text-xs">{HODOGRAPH_BANDS.map(b => <li key={b.label} className="inline-flex items-center gap-1"><span className="inline-block h-1 w-5 rounded-sm" style={{ background: b.tone }} />{b.label} über Boden</li>)}<li>✕ geschätzte Zugrichtung</li></ul>
                <dl className="grid grid-cols-2 gap-4">{([['Scherung 0–1 km', speed(a.shear1)], ['Scherung 0–6 km', speed(a.shear6)], ['Helizität 0–1 km', text(a.srh1, 'm²/s²', 0)], ['Helizität 0–3 km', text(a.srh3, 'm²/s²', 0)]] as const).map(([title, value]) => <div key={title}><dt className="text-xs text-muted-foreground">{title}</dt><dd className="mt-1 font-semibold">{value}</dd></div>)}</dl>
              </div>
            </div>
          </section>
          <details className={card}><summary className="cursor-pointer font-medium">Druckflächen und Einzelwerte</summary><LevelTable hour={picked} /></details>
        </TabsContent>
      </Tabs>
      <section aria-label="Zeitsteuerung" data-testid="air-timebar" className="sticky bottom-2 z-20 rounded-lg border border-border bg-card/95 p-3 shadow-lg backdrop-blur">
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3">
          <div className="flex items-center gap-1">
            <Button size="icon" variant="ghost" aria-label="Eine Stunde zurück" onClick={() => step(-1)}><SkipBack className="size-4" /></Button>
            <Button size="icon" aria-label={playing ? 'Anhalten' : 'Abspielen'} onClick={() => setPlaying(v => !v)}>{playing ? <Pause className="size-4" /> : <Play className="size-4" />}</Button>
            <Button size="icon" variant="ghost" aria-label="Eine Stunde vor" onClick={() => step(1)}><SkipForward className="size-4" /></Button>
          </div>
          <div className="min-w-0">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span data-testid="air-time-label" className="truncate font-semibold">{at === 0 ? `Jetzt · ${airTime(picked.time)}` : `${airTime(picked.time)} · +${Math.round((picked.time - hours[0]!.time) / 3600000)} h`}</span>
              <select aria-label="Abspieltempo" className="h-8 shrink-0 rounded-md border border-input bg-background px-2 text-xs text-foreground" value={pace} onChange={e => setPace(Number(e.target.value))}><option value={900}>langsam</option><option value={500}>normal</option><option value={220}>schnell</option></select>
            </div>
            <input aria-label="Zeitpunkt" className="mt-1 block w-full" type="range" min="0" max={count - 1} step="1" value={at} onChange={e => { setPlaying(false); setIndex(Number(e.target.value)); }} />
            <div aria-hidden className="relative h-4 text-[11px] text-muted-foreground">{hours.map((h, i) => i % 12 === 0 && i < count - 9 ? <span key={h.time} className="absolute -translate-x-1/2 first:translate-x-0" style={{ left: `${i / (count - 1) * 100}%` }}>{i === 0 ? 'Jetzt' : `+${i} h`}</span> : null)}<span className="absolute right-0">+{count - 1} h</span></div>
          </div>
        </div>
      </section>
      {hours.at(-1)!.time < now + 47 * 3600000 ? <p className="text-xs text-muted-foreground">Dieser Modelllauf reicht nur bis {airTime(hours.at(-1)!.time)}; fehlende Stunden werden nicht ergänzt.</p> : null}
      <p className="text-xs text-muted-foreground">Quelle: DWD ICON-D2 (2,2 km), bereitgestellt durch Open-Meteo · abgerufen {airTime(q.data!.fetched)}. Taupunkt aus relativer Feuchte; θe nach Bolton, θw wie in der Bodendruckanalyse. Paketkennzahlen (CAPE, CIN, Niveaus, Lifted Index), ausfällbares Wasser, Scherung und Helizität sind hier aus höchstens 14 Druckflächen und den Bodenwerten des Modells berechnet, mit virtueller Temperatur und der Zugrichtung nach Bunkers; feine Sperrschichten zwischen den Flächen fehlen, deshalb können sie vom CAPE des Modells abweichen. Fehlende Druckflächen bleiben ohne Wert; die Grafiken interpolieren zwischen vorhandenen Flächen. Scrollrad und Zweifinger-Geste zoomen; «Ansicht zurücksetzen» stellt das ganze Diagramm wieder her.</p>
    </>}
  </div>;
}

function airMass(hour: AirHour): [string, string][] {
  const l = hour.levels.find(x => x.p === 850), w = l ? thetaW(l.t, l.rh, 850) : null;
  return [['T auf 850 hPa', text(l?.t, '°C')], ['θe auf 850 hPa', text(l ? thetaE(l.t, l.rh, 850) : null, 'K')], ['θw auf 850 hPa', text(w === null ? null : w - 273.15, '°C')], ['Nullgradgrenzen', zeroHeights(hour.levels).map(z => `${Math.round(z)} m`).join(' · ') || 'keine im Profil']];
}
