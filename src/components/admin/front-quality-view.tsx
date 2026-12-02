import { useMemo, useState, type ReactNode } from "react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { FrontQualityData } from "@/lib/front-quality.functions";
import {
  FRONT_TYPES, TARGET, TOLERANCES, TYPE_LABEL, archiveCounts, countable, longTermReady, pool, ratio, series, termLabel, versionList,
  type Role, type Tolerance,
} from "@/lib/front-quality";

const pct = (v: number | null) => (v === null ? "–" : `${(v * 100).toFixed(0)} %`);
const km = (v: number | null) => (v === null ? "–" : `${Math.round(v)} km`);
const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("de-CH", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "–");
const hoursAgo = (iso: string | null | undefined) => (iso ? (Date.now() - Date.parse(iso)) / 3_600_000 : null);

function Card({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "ok" | "warn" | "bad" }) {
  const color = tone === "ok" ? "text-emerald-500" : tone === "warn" ? "text-amber-500" : tone === "bad" ? "text-destructive" : "";
  return <div className="rounded-lg border border-border bg-card p-4">
    <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{label}</dt>
    <dd className={`mt-1 text-2xl font-semibold tabular-nums ${color}`}>{value}</dd>
    {sub ? <dd className="mt-0.5 text-xs text-muted-foreground">{sub}</dd> : null}
  </div>;
}
function Section({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return <section className="space-y-3 border-t border-border pt-6">
    <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">{title}</h2>
    {note ? <p className="max-w-3xl text-sm text-muted-foreground">{note}</p> : null}
    {children}
  </section>;
}
function Choice<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1">
    <span className="mr-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">{label}</span>
    {options.map((o) => <button key={String(o.value)} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}
      className={`rounded-md border px-2.5 py-1 text-sm tabular-nums ${o.value === value ? "border-accent bg-accent text-accent-foreground" : "border-border bg-card hover:bg-muted"}`}>{o.label}</button>)}
  </div>;
}
const th = "py-1.5 pr-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground";
const td = "border-t border-border py-1.5 pr-3 tabular-nums";

function runTone(run: FrontQualityData["runs"]["map"]): { text: string; tone: "ok" | "warn" | "bad" } {
  if (!run) return { text: "kein Lauf bekannt", tone: "warn" };
  if (run.status !== "completed") return { text: "läuft", tone: "warn" };
  return run.conclusion === "success" ? { text: "erfolgreich", tone: "ok" } : { text: "fehlgeschlagen", tone: "bad" };
}

/** Internes Qualitätsdashboard der Frontenanalyse; `onImage` lädt ein Vergleichsbild nach. */
export function FrontQualityView({ data, onImage, onToggleProtect, storageSlot }: {
  data: FrontQualityData; onImage?: (term: string, version: string) => void;
  /** Wetterlage vor der automatischen Löschung schützen bzw. den Schutz aufheben. */
  onToggleProtect?: (regime: number) => void;
  /** Speicherabschnitt (Verbrauch, Fristen, Bereinigung). */
  storageSlot?: ReactNode;
}) {
  const rows = useMemo(() => data.index?.terms ?? [], [data.index]);
  const versions = useMemo(() => versionList(data.index?.versions ?? {}), [data.index]);
  const [version, setVersion] = useState<string | null>(null);
  const [tol, setTol] = useState<Tolerance>(200);
  const [role, setRole] = useState<Role | "all">("all");
  const active = version ?? versions[0] ?? "";
  const counts = archiveCounts(rows);
  const p = pool(rows, active, tol, role === "all" ? undefined : role);
  const fit = pool(rows, active, tol, "calibration"), check = pool(rows, active, tol, "validation");
  const ready = longTermReady(rows, active);
  const line = series(rows, active, tol).map((s) => ({ term: termLabel(s.term).slice(0, 5) + " " + s.term.slice(8, 10), Trefferquote: s.recall === null ? null : Math.round(s.recall * 100), Präzision: s.precision === null ? null : Math.round(s.precision * 100), Median: s.median === null ? null : Math.round(s.median) }));
  const mapRun = runTone(data.runs.map), archiveRun = runTone(data.runs.archive);
  const mapAge = hoursAgo(data.map?.generatedAt), archiveAge = hoursAgo(data.archive?.generated_at);
  const falseTotal = p.falseKm.displaced + p.falseKm.weak + p.falseKm.none;
  const uncertainty = rows.map((r) => r.chart.uncertainty_km).filter((v): v is number => v !== null);
  const matrixCols = [...FRONT_TYPES, "none"] as const;

  return <div className="space-y-8">
    <section className="space-y-3" aria-label="Archiv">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card label="Archivierte Referenzkarten" value={counts.charts} sub={`${counts.usable} georeferenziert · ${counts.withModel} mit Modellfeldern`} />
        <Card label="Zeitraum" value={`${counts.days} / ${TARGET.days} Tage`} sub={counts.first ? `${termLabel(counts.first)} bis ${termLabel(counts.last ?? counts.first)}` : "noch keine Termine"} />
        <Card label="Wetterlagen" value={counts.regimes} sub={`Kalibrierung ${fit.regimes} · unabhängige Prüfung ${check.regimes}`} />
        <Card label="Langzeitprüfung" value={ready ? "belastbar" : "im Aufbau"} tone={ready ? "ok" : "warn"} sub={ready ? "Mindestumfang erreicht" : `Ziel: ${TARGET.days} Tage, ${TARGET.terms} Termine, ${TARGET.regimes} Wetterlagen`} />
      </dl>
      {!ready && rows.length ? <p role="status" className="max-w-3xl rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
        Die Kennzahlen unten beruhen auf {p.terms} auswertbaren Terminen aus {p.regimes} Wetterlage{p.regimes === 1 ? "" : "n"}. Das ist keine Langzeitprüfung; Schwellen der Analyse werden auf dieser Grundlage nicht verändert.
      </p> : null}
    </section>

    <Section title="Betrieb">
      <dl className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <Card label="Automatischer Kartenlauf" value={data.map && !data.map.fronts.ok ? "ohne Fronten" : data.map?.consistent === false ? "Ersatzdaten" : mapRun.text} tone={data.map && !data.map.fronts.ok ? "bad" : data.map?.consistent === false ? "warn" : mapRun.tone}
          sub={<>{data.runs.map ? <>letzter Lauf {when(data.runs.map.createdAt)} · </> : null}
            {data.map ? <>{data.map.consistent === true ? `alle Ebenen aus ICON global, Lauf ${when(data.map.run)} · ` : data.map.consistent === false ? "Isobaren und Niederschlag ersatzweise von Open-Meteo · " : ""}Karte gültig {when(data.map.valid)}, {data.map.fronts.ok ? `${data.map.fronts.count ?? 0} Frontabschnitte, Version ${data.map.fronts.version ?? "?"}` : `ohne Fronten (${data.map.fronts.error ?? "Analyse fehlgeschlagen"})`}{mapAge !== null && mapAge > 30 ? " · älter als 30 h" : ""}</> : "Statusdatei des Kartenlaufs liegt noch nicht vor"}</>} />
        <Card label="Archivlauf" value={archiveRun.text} tone={data.archive?.errors.length ? "bad" : archiveRun.tone}
          sub={data.archive ? <>zuletzt {when(data.archive.generated_at)}{archiveAge !== null && archiveAge > 9 ? " · überfällig" : ""} · neu: {data.archive.processed.length ? data.archive.processed.map(termLabel).join(", ") : "keine"}{data.archive.errors.length ? ` · Fehler: ${data.archive.errors.join("; ")}` : ""}</> : "noch kein Archivlauf abgeschlossen"} />
        <Card label="DWD-Datenversorgung" value={!data.archive ? "unbekannt" : data.archive.charts.ok && data.archive.icon.ok !== false ? "in Ordnung" : "gestört"} tone={!data.archive ? "warn" : data.archive.charts.ok && data.archive.icon.ok !== false ? "ok" : "bad"}
          sub={data.archive ? <>Bodenanalysen: {data.archive.charts.listed} verfügbar, neueste {data.archive.charts.newest ? termLabel(data.archive.charts.newest) : "–"} · ICON global: {data.archive.icon.ok === null ? "nicht abgefragt" : data.archive.icon.ok ? "verfügbar" : "nicht verfügbar"}{data.archive.pending?.length ? ` · wartend: ${data.archive.pending.map(termLabel).join(", ")}` : ""}</> : "wird mit dem ersten Archivlauf geprüft"} />
      </dl>
    </Section>

    {storageSlot}

    {!data.index || !active ? <p className="text-sm text-muted-foreground">Das Archiv enthält noch keine Termine. Der Archivlauf startet viermal täglich; die ersten Kennzahlen erscheinen nach seinem ersten Durchgang.</p> : <>
      <Section title="Kennzahlen" note={<>Vergleich der eigenen Fronten mit der DWD-Bodenanalyse desselben Termins innerhalb des Kartenausschnitts. Die Referenzfronten werden automatisch aus der Karte gelesen; ihre Lage ist auf etwa {uncertainty.length ? Math.round(Math.max(...uncertainty)) : "–"} km genau.{p.resolved ? "" : " Die gewählte Toleranz liegt unter dem Doppelten dieser Unsicherheit und ist nicht sicher auflösbar."}</>}>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <Choice label="Toleranz" value={tol} onChange={setTol} options={TOLERANCES.map((t) => ({ value: t, label: `${t} km` }))} />
          <Choice label="Datensatz" value={role} onChange={setRole} options={[{ value: "all", label: "Alle" }, { value: "calibration", label: "Kalibrierung" }, { value: "validation", label: "Unabhängige Prüfung" }]} />
          {versions.length > 1 ? <Choice label="Version" value={active} onChange={setVersion} options={versions.map((v) => ({ value: v, label: v }))} /> : null}
        </div>
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Card label="Trefferquote (Recall)" value={pct(p.recall)} sub={`${p.refPoints} Referenzpunkte · Systeme ${pct(p.systemRecall)}`} />
          <Card label="Präzision" value={pct(p.precision)} sub={`${Math.round(p.ownKm).toLocaleString("de-CH")} km eigene Fronten · Systeme ${pct(p.systemPrecision)}`} />
          <Card label="Fehlfrontenquote" value={pct(p.falseShare)} sub="eigene Frontlänge ohne DWD-Gegenstück" />
          <Card label="F1-Wert" value={p.f1 === null ? "–" : p.f1.toFixed(2)} sub={`${p.terms} Termine · ${p.regimes} Wetterlagen`} />
          <Card label="Lageabweichung Median" value={km(p.median)} sub="gefundene Referenzpunkte bis 200 km" />
          <Card label="90. Perzentil" value={km(p.p90)} />
          <Card label="95. Perzentil" value={km(p.p95)} />
          <Card label="Fronttyp richtig" value={pct(p.typeAccuracy)} sub="Anteil der gefundenen Referenzpunkte" />
        </dl>
      </Section>

      <Section title="Nach Fronttyp" note="Okklusionen werden von der eigenen Analyse nicht gezeichnet; ihre Zeile zeigt, wie oft an einer DWD-Okklusion überhaupt eine eigene Front liegt.">
        <div className="overflow-x-auto"><table className="w-full min-w-[36rem] text-sm">
          <thead><tr><th className={th}>Typ (DWD)</th><th className={th}>Referenzpunkte</th><th className={th}>gefunden</th><th className={th}>davon gleicher Typ</th><th className={th}>eigene Punkte</th><th className={th}>Präzision</th></tr></thead>
          <tbody>{FRONT_TYPES.map((t) => <tr key={t}><td className={td}>{TYPE_LABEL[t]}</td><td className={td}>{p.byType[t].ref}</td><td className={td}>{pct(p.byType[t].recall)}</td><td className={td}>{pct(p.byType[t].sameType)}</td><td className={td}>{p.byType[t].own}</td><td className={td}>{pct(p.byType[t].precision)}</td></tr>)}</tbody>
        </table></div>
      </Section>

      <Section title="Verwechslungsmatrix" note="Zeilen: Typ in der DWD-Analyse. Spalten: Typ der nächstgelegenen eigenen Front innerhalb 200 km. Letzte Zeile: eigene Frontpunkte ohne DWD-Front.">
        <div className="overflow-x-auto"><table className="w-full min-w-[36rem] text-sm">
          <thead><tr><th className={th}>DWD ↓ / eigene →</th>{matrixCols.map((c) => <th key={c} className={th}>{c === "none" ? "nicht gefunden" : TYPE_LABEL[c]}</th>)}</tr></thead>
          <tbody>
            {FRONT_TYPES.map((r) => { const total = matrixCols.reduce((a, c) => a + (p.confusion[`${r}>${c}`] ?? 0), 0); return <tr key={r}><td className={td}>{TYPE_LABEL[r]}</td>{matrixCols.map((c) => { const n = p.confusion[`${r}>${c}`] ?? 0; return <td key={c} className={`${td} ${r === c ? "font-semibold" : ""}`}>{n}{total ? <span className="ml-1 text-xs text-muted-foreground">{pct(ratio(n, total))}</span> : null}</td>; })}</tr>; })}
            <tr><td className={td}>keine DWD-Front</td>{matrixCols.map((c) => <td key={c} className={td}>{c === "none" ? "" : p.confusion[`none>${c}`] ?? 0}</td>)}</tr>
          </tbody>
        </table></div>
      </Section>

      <Section title="Eigene Fronten ohne DWD-Gegenstück" note="Automatische Einordnung ganzer Frontensysteme bei 200 km; sie beschreibt, filtert aber nichts. Ob eine Front ohne Gegenstück falsch ist oder vom Analytiker bewusst weggelassen wurde, lässt sich automatisch nicht trennen.">
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Card label="Räumlich versetzt" value={`${p.falseKm.displaced.toLocaleString("de-CH")} km`} sub={`DWD-Front 200–400 km daneben · ${pct(ratio(p.falseKm.displaced, falseTotal))}`} />
          <Card label="Schwache Nebenfront" value={`${p.falseKm.weak.toLocaleString("de-CH")} km`} sub={`Gradient unter 1,46 K/100 km · ${pct(ratio(p.falseKm.weak, falseTotal))}`} />
          <Card label="Ohne Erklärung" value={`${p.falseKm.none.toLocaleString("de-CH")} km`} sub={`Fehlfront oder Analyseunterschied · ${pct(ratio(p.falseKm.none, falseTotal))}`} />
        </dl>
      </Section>

      <Section title="Zeitliche Konsistenz und Okklusionen">
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Card label="Neu entstandene Fronten gefunden" value={pct(p.temporal.newRecall)} sub={`${p.temporal.newRef} Referenzpunkte ohne Vorgänger vor 6 h`} />
          <Card label="Bestehende Fronten gefunden" value={pct(p.temporal.oldRecall)} />
          <Card label="Zu lange gehalten" value={pct(p.temporal.lingering)} sub="Anteil der Fehlfrontpunkte, wo die DWD-Front vor 6 h noch lag" />
          <Card label="Okklusionskandidaten" value={`${pct(p.occlusion.recall)} / ${pct(p.occlusion.precision)}`} sub={`Treffer / Präzision · ${p.occlusion.ref} DWD-Punkte, ${p.occlusion.candidates} Kandidaten · nicht gezeichnet`} />
        </dl>
      </Section>

      <Section title="Entwicklung über die Zeit">
        <div className="h-64 rounded-lg border border-border bg-card p-3" aria-label="Trefferquote und Präzision je Termin">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={line} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="term" tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} minTickGap={24} />
              <YAxis yAxisId="pct" domain={[0, 100]} unit=" %" tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
              <YAxis yAxisId="km" orientation="right" domain={[0, 200]} unit=" km" tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
              <Tooltip contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", color: "var(--foreground)", fontSize: 12 }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line yAxisId="pct" type="monotone" dataKey="Trefferquote" stroke="#38bdf8" strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />
              <Line yAxisId="pct" type="monotone" dataKey="Präzision" stroke="#f6c343" strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />
              <Line yAxisId="km" type="monotone" dataKey="Median" name="Median Lage" stroke="#a78bfa" strokeWidth={1.5} strokeDasharray="4 3" dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Section>

      <Section title="Algorithmusversionen im Vergleich" note="Jede Version wird auf denselben archivierten Feldern gerechnet. Die Kennung besteht aus der Versionsnummer und einem Kürzel der Parameter; eine geänderte Schwelle ergibt also immer eine neue Zeile.">
        <div className="overflow-x-auto"><table className="w-full min-w-[40rem] text-sm">
          <thead><tr><th className={th}>Version</th><th className={th}>seit</th><th className={th}>Termine</th><th className={th}>Trefferquote</th><th className={th}>Präzision</th><th className={th}>F1</th><th className={th}>Median</th><th className={th}>Typ richtig</th></tr></thead>
          <tbody>{versions.map((v) => { const q = pool(rows, v, tol, role === "all" ? undefined : role); return <tr key={v}><td className={td}>{v}</td><td className={td}>{when(data.index?.versions[v]?.first_seen)}</td><td className={td}>{q.terms}</td><td className={td}>{pct(q.recall)}</td><td className={td}>{pct(q.precision)}</td><td className={td}>{q.f1 === null ? "–" : q.f1.toFixed(2)}</td><td className={td}>{km(q.median)}</td><td className={td}>{pct(q.typeAccuracy)}</td></tr>; })}</tbody>
        </table></div>
      </Section>

      <Section title="Termine" note="Gezählt werden nur Termine mit brauchbarer Georeferenz, Modellanalyse (Vorhersagestunde 0) und beiden Vorzeiten (3 h und 6 h davor), so wie die Karte im Betrieb gerechnet wird.">
        <div className="overflow-x-auto"><table className="w-full min-w-[52rem] text-sm">
          <thead><tr><th className={th}>Termin</th><th className={th}>Wetterlage</th><th className={th}>Datensatz</th><th className={th}>Modell</th><th className={th}>Fronten</th><th className={th}>Trefferquote</th><th className={th}>Präzision</th><th className={th}>gezählt</th><th className={th}>Dateien</th><th className={th}></th></tr></thead>
          <tbody>{[...rows].reverse().map((r) => {
            const result = r.results[active], v = result?.validation, t = v?.tol[String(tol)];
            const counted = countable(r, active) !== null;
            const reason = !r.chart.georef.usable ? "Georeferenz unbrauchbar" : !r.model?.now ? "keine Modellfelder mehr" : r.model.now.step !== 0 ? "nur Vorhersage" : (result?.temporal_inputs.length ?? 0) < 2 ? "Vorzeiten fehlen" : !result ? "Version nicht gerechnet" : "";
            return <tr key={r.term}>
              <td className={td}>{termLabel(r.term)}</td>
              <td className={td}>{r.regime ? <>{`Nr. ${r.regime.id} · ${r.regime.type}`}{onToggleProtect ? <button type="button" aria-pressed={data.config.protected_regimes.includes(r.regime.id)} className="ml-2 underline underline-offset-2" onClick={() => onToggleProtect(r.regime!.id)}>{data.config.protected_regimes.includes(r.regime.id) ? "Schutz aufheben" : "schützen"}</button> : data.config.protected_regimes.includes(r.regime.id) ? " · geschützt" : ""}</> : "–"}</td>
              <td className={td}>{r.regime ? (r.regime.role === "calibration" ? "Kalibrierung" : "Prüfung") : "–"}</td>
              <td className={td}>{r.model?.now ? `${r.model.now.run.slice(6, 8)}. ${r.model.now.run.slice(8)} UTC +${r.model.now.step} h` : "–"}</td>
              <td className={td}>{result ? Object.values(result.fronts).reduce((a, b) => a + b, 0) : "–"}</td>
              <td className={td}>{v && t ? pct(ratio(t.ref_hit, v.n_ref)) : "–"}</td>
              <td className={td}>{v && t ? pct(ratio(t.own_hit, v.n_own)) : "–"}</td>
              <td className={td}>{counted ? "ja" : <span className="text-muted-foreground">nein{reason ? ` · ${reason}` : ""}</span>}</td>
              <td className={td}>{!r.kept ? "alle" : [r.kept.model ? "Felder" : "", r.kept.debug ? "Bilder" : "", r.kept.reference ? "DWD-Karte" : "", r.kept.geojson ? "Fronten" : ""].filter(Boolean).join(", ") || "nur Kennzahlen"}</td>
              <td className={td}>{v && onImage && r.kept?.debug !== false ? <button type="button" className="underline underline-offset-2" onClick={() => onImage(r.term, active)}>Vergleichsbild</button> : null}</td>
            </tr>;
          })}</tbody>
        </table></div>
        {data.index.total > rows.length ? <p className="text-xs text-muted-foreground">Angezeigt werden die letzten {rows.length} von {data.index.total} Terminen.</p> : null}
      </Section>
    </>}
    <p className="text-xs text-muted-foreground">Referenz: Deutscher Wetterdienst, Bodenanalysen (DWD Open Data). Modell: ICON global (DWD Open Data). Verfahren: Hewson (1998), Sansom &amp; Catto (2024).</p>
  </div>;
}
