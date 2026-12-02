import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  CATEGORY_LABEL, MIN_DAYS, archiveConfigSchema, formatBytes, nextCleanup, steadyState, usageLevel,
  type ArchiveConfig, type StorageCategory, type StorageReport,
} from "@/lib/front-archive-config";

const CATEGORIES: StorageCategory[] = ["model", "debug", "reference", "geojson", "stats"];
const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("de-CH", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "–");
const th = "py-1.5 pr-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground";
const td = "border-t border-border py-1.5 pr-3 tabular-nums";

function Card({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "ok" | "warn" | "bad" }) {
  const color = tone === "ok" ? "text-emerald-500" : tone === "warn" ? "text-amber-500" : tone === "bad" ? "text-destructive" : "";
  return <div className="rounded-lg border border-border bg-card p-4">
    <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{label}</dt>
    <dd className={`mt-1 text-2xl font-semibold tabular-nums ${color}`}>{value}</dd>
    {sub ? <dd className="mt-0.5 text-xs text-muted-foreground">{sub}</dd> : null}
  </div>;
}

/** Speicher des Frontenarchivs: Verbrauch, Kosten, Fristen, Limit und manuelle Bereinigung. */
export function FrontStorageSection({ storage, config, terms, onSave, onCleanup, saving, cleaning, message }: {
  storage: StorageReport | null; config: ArchiveConfig; terms: number;
  onSave?: (config: ArchiveConfig) => void; onCleanup?: () => void; saving?: boolean; cleaning?: boolean; message?: string | null;
}) {
  const [draft, setDraft] = useState(config);
  useEffect(() => setDraft(config), [config]);
  const valid = archiveConfigSchema.safeParse(draft);
  const dirty = JSON.stringify(draft) !== JSON.stringify(config);
  const budget = config.budget_gb * 1024 ** 3;
  const total = storage?.total_bytes ?? 0;
  const level = storage ? usageLevel(total, budget) : "ok";
  const share = budget > 0 ? total / budget : 0;
  const steady = storage ? steadyState(storage, terms, config) : null;
  const deleted = storage?.last_cleanup ? Object.values(storage.last_cleanup.deleted).reduce((a, d) => ({ files: a.files + d.files, bytes: a.bytes + d.bytes }), { files: 0, bytes: 0 }) : null;
  const tariff = storage?.tariff ?? { usd_per_gb_month: 0.015, free_gb: 10, source: "Cloudflare R2 Standard" };
  const ceiling = (config.budget_gb * tariff.usd_per_gb_month).toFixed(3);
  const num = (v: string) => (v.trim() === "" ? NaN : Number(v));

  return <section className="space-y-3 border-t border-border pt-6" aria-label="Speicher des Archivs">
    <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Speicher des Archivs</h2>
    <p className="max-w-3xl text-sm text-muted-foreground">Alle Dateien liegen im Objektspeicher, in der Datenbank stehen nur diese Einstellungen. Einmal täglich um 03:50 UTC läuft die Bereinigung von selbst, auch wenn weder die Webseite noch dieses Dashboard geöffnet ist: Abgelaufenes wird gelöscht, Dateien ohne zugehörigen Termin ebenfalls. Kennzahlen bleiben dauerhaft erhalten.</p>
    {level !== "ok" ? <p role="alert" className={`max-w-3xl rounded-lg border p-3 text-sm ${level === "warn80" ? "border-amber-500/40 bg-amber-500/10" : "border-destructive/50 bg-destructive/10"}`}>
      {level === "warn80" ? "Das Archiv belegt über 80 % des Speicherlimits." : level === "warn90" ? "Das Archiv belegt über 90 % des Speicherlimits. Beim Erreichen des Limits werden die ältesten Bilder und Modellfelder ausserhalb der laufenden Prüfung vorzeitig gelöscht." : "Das Speicherlimit ist überschritten. Daten der laufenden 30-Tage-Prüfung werden dafür nicht gelöscht."}
    </p> : null}
    {storage?.archiving?.mode === "reduced" ? <p role="alert" className="max-w-3xl rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm">Das Archiv ist voll und enthält nichts Entbehrliches mehr{storage.archiving.since ? ` (seit ${when(storage.archiving.since)})` : ""}. Neue Termine werden deshalb nur noch mit Fronten und Kennzahlen archiviert, ohne Bilder, Referenzkarten und Modellfelder; die Prüfstatistik läuft weiter, die Wetterkarte ist nicht betroffen. Sobald Fristen ablaufen oder das Limit erhöht wird, wird wieder vollständig archiviert.</p> : null}
    {storage?.last_cleanup?.forced ? <p role="alert" className="max-w-3xl rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm">Um das Limit einzuhalten, musste die letzte Bereinigung auch Dateien geschützter Wetterlagen löschen. Daten der laufenden Prüfung blieben erhalten. Das Limit ist für die eingestellten Fristen zu klein.</p> : null}
    {storage?.last_cleanup?.lapsed_protection.length ? <p role="status" className="max-w-3xl rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">Das Limit für geschützte Wetterlagen reicht nicht für alle: {storage.last_cleanup.lapsed_protection.length} ältere Termine sind nicht mehr geschützt.</p> : null}
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Card label="Gesamter Speicherverbrauch" value={storage ? formatBytes(total) : "–"} tone={!storage ? undefined : level === "ok" ? "ok" : level === "warn80" ? "warn" : "bad"}
        sub={storage ? `${(share * 100).toFixed(1)} % von ${config.budget_gb} GB · gemessen ${when(storage.generated_at)}` : "wird beim ersten Archivlauf gemessen"} />
      <Card label="Wachstum pro Monat" value={storage?.growth_bytes_per_month != null ? formatBytes(storage.growth_bytes_per_month) : "–"}
        sub={steady !== null ? `erwarteter Dauerzustand mit diesen Fristen: ${formatBytes(steady)}` : "braucht mindestens drei Tage Verlauf"} />
      <Card label="Laufende Speicherkosten" value={storage?.cost_usd_per_month != null ? `${storage.cost_usd_per_month.toFixed(2)} USD / Monat` : "–"}
        sub={`${tariff.source}: ${tariff.usd_per_gb_month} USD je GB und Monat, die ersten ${tariff.free_gb} GB des ganzen Speichers frei${storage?.bucket_bytes != null ? ` · ganzer Speicher ${formatBytes(storage.bucket_bytes)}` : ""} · höchstens ${ceiling} USD beim vollen Limit`} />
      <Card label="Letzte Bereinigung" value={when(storage?.last_cleanup?.at)}
        sub={storage?.last_cleanup ? `${deleted?.files ?? 0} Dateien, ${formatBytes(deleted?.bytes ?? 0)} gelöscht${storage.last_cleanup.settings_read ? "" : " · Einstellungen nicht lesbar, nichts gelöscht"} · nächste ${when(nextCleanup(new Date()).toISOString())}` : `noch keine Bereinigung gelaufen · nächste ${when(nextCleanup(new Date()).toISOString())}`} />
    </dl>

    <form className="space-y-3 rounded-lg border border-border bg-card p-4" onSubmit={(e) => { e.preventDefault(); if (valid.success && onSave) onSave(valid.data); }}>
      <div className="overflow-x-auto"><table className="w-full min-w-[34rem] text-sm">
        <thead><tr><th className={th}>Kategorie</th><th className={th}>Dateien</th><th className={th}>Speicher</th><th className={th}>Aufbewahrung</th></tr></thead>
        <tbody>{CATEGORIES.map((c) => <tr key={c}>
          <td className={td}>{CATEGORY_LABEL[c]}</td>
          <td className={td}>{storage ? storage.by_category[c].files : "–"}</td>
          <td className={td}>{storage ? formatBytes(storage.by_category[c].bytes) : "–"}</td>
          <td className={td}>{c === "stats" ? "dauerhaft" : <label className="flex items-center gap-2">
            <Input type="number" inputMode="numeric" min={c === "geojson" ? 90 : MIN_DAYS} max={3650} step={1} className="h-8 w-24" aria-label={`Aufbewahrung ${CATEGORY_LABEL[c]} in Tagen`}
              value={Number.isFinite(draft.days[c]) ? draft.days[c] : ""} onChange={(e) => setDraft({ ...draft, days: { ...draft.days, [c]: num(e.target.value) } })} />
            <span className="text-muted-foreground">Tage</span>
          </label>}</td>
        </tr>)}</tbody>
      </table></div>
      <div className="flex flex-wrap items-end gap-4">
        <label className="space-y-1 text-sm"><span className="block text-xs font-medium uppercase tracking-wider text-muted-foreground">Gesamtspeicherlimit (GB)</span>
          <Input type="number" inputMode="decimal" min={0.5} max={50} step={0.5} className="h-9 w-28" value={Number.isFinite(draft.budget_gb) ? draft.budget_gb : ""} onChange={(e) => setDraft({ ...draft, budget_gb: num(e.target.value) })} /></label>
        <label className="space-y-1 text-sm"><span className="block text-xs font-medium uppercase tracking-wider text-muted-foreground">Davon für geschützte Wetterlagen (GB)</span>
          <Input type="number" inputMode="decimal" min={0} max={50} step={0.1} className="h-9 w-28" value={Number.isFinite(draft.protected_gb) ? draft.protected_gb : ""} onChange={(e) => setDraft({ ...draft, protected_gb: num(e.target.value) })} /></label>
        <Button type="submit" disabled={!onSave || !dirty || !valid.success || saving}>{saving ? "Speichert …" : "Einstellungen speichern"}</Button>
        <AlertDialog>
          <AlertDialogTrigger asChild><Button type="button" variant="outline" disabled={!onCleanup || cleaning}>{cleaning ? "Wird gestartet …" : "Jetzt bereinigen"}</Button></AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Archiv jetzt bereinigen?</AlertDialogTitle>
              <AlertDialogDescription>Alle Dateien, deren Aufbewahrungsfrist abgelaufen ist, werden endgültig gelöscht; ebenso Dateien ohne zugehörigen Termin. Geschützte Wetterlagen, die Daten der laufenden Prüfung und die Kennzahlen bleiben erhalten. Das lässt sich nicht rückgängig machen.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel>Abbrechen</AlertDialogCancel><AlertDialogAction onClick={() => onCleanup?.()}>Endgültig bereinigen</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
      {!valid.success ? <p role="alert" className="text-sm text-destructive">Fristen für Modellfelder, Bilder und Referenzkarten müssen mindestens {MIN_DAYS} Tage betragen (laufende 30-Tage-Prüfung), für Fronten mindestens 90 Tage; das Limit liegt zwischen 0,5 und 50 GB, der Schutzanteil darf es nicht übersteigen.</p> : null}
      {message ? <p role="status" className="text-sm text-muted-foreground">{message}</p> : null}
      {storage?.selftest ? <p className={`text-xs ${storage.selftest.ok ? "text-muted-foreground" : "text-destructive"}`}>Selbsttest der Löschfunktion mit eigenen Testdateien am {when(storage.selftest.at)}: {storage.selftest.ok ? `bestanden (${storage.selftest.checks.length} Prüfungen), das echte Archiv blieb unverändert` : `nicht bestanden – ${storage.selftest.checks.filter((c) => !c.ok).map((c) => c.name).join("; ")}`}.</p> : null}
      <p className="text-xs text-muted-foreground">Geschützte Wetterlagen: {config.protected_regimes.length ? config.protected_regimes.map((r) => `Nr. ${r}`).join(", ") : "keine"}. Schutz wird in der Terminliste unten gesetzt; geschützte Termine behalten Modellfelder, Bilder und Referenzkarte über die Frist hinaus, solange ihr Anteil am Limit reicht.</p>
    </form>
  </section>;
}
