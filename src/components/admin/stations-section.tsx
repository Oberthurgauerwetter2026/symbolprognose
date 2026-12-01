import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SITE_URL } from "@/lib/site-url";
import { pushLink } from "@/lib/station-ingest";
import { listAdminStations, type AdminStation } from "@/lib/stations-admin.functions";

function age(iso: string | null): { label: string; tone: string } {
  if (!iso) return { label: "noch keine Daten", tone: "bg-muted-foreground/40" };
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  const label = min < 60 ? `vor ${min} Min.` : min < 1440 ? `vor ${Math.floor(min / 60)} Std.` : `vor ${Math.floor(min / 1440)} Tg.`;
  return { label, tone: min <= 20 ? "bg-emerald-500" : min <= 60 ? "bg-amber-500" : "bg-red-500" };
}

function StationRow({ station }: { station: AdminStation }) {
  const state = age(station.measuredAt);
  const own = station.kind === "own";
  const copy = async () => {
    try { await navigator.clipboard.writeText(pushLink(SITE_URL, station.pushToken)); toast.success(`Sendeadresse für ${station.name} kopiert`); }
    catch { toast.error("Kopieren nicht möglich"); }
  };
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3">
      <div className="min-w-0">
        <p className="flex items-center gap-2 font-medium">
          <span className={`size-2.5 shrink-0 rounded-full ${state.tone}`} aria-hidden />
          <span className="truncate">{station.name}</span>
          {!own && <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-xs font-normal text-muted-foreground">MeteoSchweiz</span>}
        </p>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Letzter Wert {state.label}{station.temperature != null ? ` · ${station.temperature.toFixed(1)} °C` : ""} · {station.readings.toLocaleString("de-CH")} Messwerte übernommen
        </p>
      </div>
      {own && <Button variant="outline" size="sm" onClick={copy}><Copy />Sendeadresse kopieren</Button>}
    </li>
  );
}

export function StationsSection({ password }: { password: string }) {
  const load = useServerFn(listAdminStations);
  const query = useQuery({ queryKey: ["admin", "stations"], queryFn: () => load({ data: { password } }), refetchInterval: 60_000 });
  return (
    <section className="space-y-3 rounded-lg border border-border bg-card p-5">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Stationen</h2>
      <p className="text-sm text-muted-foreground">
        Die Messwerte werden laufend aus dem Weather Hub übernommen; an den Stationen muss dafür nichts geändert werden.
        Die Sendeadresse ist für später gedacht, wenn eine Meteobridge direkt hierher senden soll: zuerst nur an einer Station ausprobieren,
        denn ältere Geräte erreichen diese Adresse möglicherweise nicht.
      </p>
      {query.isPending ? <p className="text-sm text-muted-foreground">Stationen werden geladen …</p>
        : query.isError ? <p className="text-sm text-destructive">Die Stationen konnten nicht geladen werden.</p>
        : <ul className="divide-y divide-border">{query.data.map((station) => <StationRow key={station.id} station={station} />)}</ul>}
    </section>
  );
}
