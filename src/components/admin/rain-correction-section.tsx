import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { deleteRainCorrection, getRainCorrections, setRainCorrection } from "@/lib/rain-admin.functions";
import { zurichDay } from "@/lib/station-extremes";

const mm = (value: number) => `${value.toLocaleString("de-CH", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mm`;
const dayLabel = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("de-CH", { timeZone: "UTC", weekday: "short", day: "numeric", month: "numeric", year: "numeric" });
const field = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

/** Redaktion: Tagessumme des Niederschlags einer Station von Hand festlegen, etwa bei verstopftem oder defektem Regenmesser. */
export function RainCorrectionSection({ password }: { password: string }) {
  const today = zurichDay(Date.now());
  const client = useQueryClient();
  const load = useServerFn(getRainCorrections), save = useServerFn(setRainCorrection), remove = useServerFn(deleteRainCorrection);
  const [stationId, setStationId] = useState("");
  const [day, setDay] = useState(today);
  const [amount, setAmount] = useState("");
  const query = useQuery({
    queryKey: ["admin", "rain", stationId, day],
    queryFn: () => load({ data: { password, ...(stationId ? { stationId, day } : {}) } }),
  });
  const done = async (message: string) => {
    toast.success(message);
    setAmount("");
    await Promise.all([client.invalidateQueries({ queryKey: ["admin", "rain"] }), client.invalidateQueries({ queryKey: ["station-sums"] }), client.invalidateQueries({ queryKey: ["station-series"] }), client.invalidateQueries({ queryKey: ["overview-stations"] })]);
  };
  const fail = (error: unknown) => toast.error(error instanceof Error && error.message ? error.message : "Das hat nicht geklappt.");
  const value = Number(amount.replace(",", "."));
  const valid = amount.trim() !== "" && Number.isFinite(value) && value >= 0 && value <= 500;
  const saving = useMutation({ mutationFn: () => save({ data: { password, stationId, day, value } }), onSuccess: (result) => done(`Korrektur gespeichert: ${mm(result.value)}`), onError: fail });
  const removing = useMutation({ mutationFn: (target: { stationId: string; day: string }) => remove({ data: { password, ...target } }), onSuccess: () => done("Korrektur entfernt"), onError: fail });
  const stations = query.data?.stations ?? [], list = query.data?.list ?? [];
  const info = query.data?.day && query.data.day.stationId === stationId && query.data.day.day === day ? query.data.day : null;
  return (
    <section className="space-y-4 rounded-lg border border-border bg-card p-5" aria-label="Regenkorrektur">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Regenkorrektur</h2>
      <p className="text-sm text-muted-foreground">
        Hat ein Regenmesser an einem Tag falsch gemessen, lässt sich hier die Tagessumme von Hand festlegen. Sie ersetzt den Messwert in den Summen,
        Ranglisten und Karten der Webseite. Die einzelnen 10-Minuten-Werte bleiben unverändert.
      </p>
      <form className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem_9rem_auto] sm:items-end" onSubmit={(event) => { event.preventDefault(); if (stationId && valid) saving.mutate(); }}>
        <div className="space-y-1.5">
          <Label htmlFor="rain-station">Station</Label>
          <select id="rain-station" className={field} value={stationId} onChange={(event) => setStationId(event.target.value)}>
            <option value="">Station wählen …</option>
            {stations.map((station) => <option key={station.id} value={station.id}>{station.name}</option>)}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rain-day">Tag</Label>
          <Input id="rain-day" type="date" value={day} max={today} min="2013-01-01" onChange={(event) => { if (event.target.value) setDay(event.target.value); }} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rain-amount">Tagessumme (mm)</Label>
          <Input id="rain-amount" inputMode="decimal" placeholder="z. B. 12.4" value={amount} onChange={(event) => setAmount(event.target.value)} />
        </div>
        <Button type="submit" disabled={!stationId || !valid || saving.isPending}><Check />Speichern</Button>
      </form>
      {stationId && (
        <p className="rounded-md bg-muted px-3 py-2 text-sm" role="status" data-testid="rain-day-info">
          {!info ? "Werte werden geladen …" : <>
            Gemessen am {dayLabel(day)}: <strong>{info.measured === null ? "kein Wert" : mm(info.measured)}</strong>
            {info.correction ? <> · gilt aktuell: <strong>{mm(info.correction.value)}</strong> ({info.correction.origin === "editor" ? "Korrektur der Redaktion" : "Korrektur aus dem Weather Hub"})</> : " · keine Korrektur"}
          </>}
        </p>
      )}
      {query.isError ? <p className="text-sm text-destructive">Die Korrekturen konnten nicht geladen werden.</p>
        : list.length > 0 && (
          <div>
            <h3 className="mb-1 text-sm font-medium">Erfasste Korrekturen</h3>
            <ul className="divide-y divide-border">
              {list.map((row) => (
                <li key={`${row.stationId}-${row.day}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2 text-sm">
                  <button type="button" className="min-w-0 text-left hover:underline" onClick={() => { setStationId(row.stationId); setDay(row.day); }}>
                    <span className="font-medium">{row.station}</span> · {dayLabel(row.day)} · <span className="tabular-nums">{mm(row.value)}</span>
                    {row.origin === "hub" && <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">Weather Hub</span>}
                  </button>
                  {row.origin === "editor"
                    ? <Button variant="ghost" size="sm" aria-label={`Korrektur ${row.station} ${dayLabel(row.day)} entfernen`} disabled={removing.isPending} onClick={() => removing.mutate({ stationId: row.stationId, day: row.day })}><Trash2 />Entfernen</Button>
                    : <span className="text-xs text-muted-foreground">überschreibbar</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
    </section>
  );
}
