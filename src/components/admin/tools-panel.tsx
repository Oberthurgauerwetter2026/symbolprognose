import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { defaultToolsLayout, GROUP_NAMES, moveTool, TOOL_GROUPS, TOOL_NAMES, type ToolGroup, type ToolId, type ToolsLayout } from "@/lib/admin-tools";
import { getToolsLayout, saveToolsLayout } from "@/lib/admin-tools.functions";
import { Link } from "@tanstack/react-router";
import { Activity, ArrowDown, ArrowUp, ChevronDown, Layers, LayoutGrid, Settings2, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ClientErrorsSection, PipelineHealthSection } from "./warnings-panel";
import { VisitStatsSection } from "./visit-stats";
import { StationsSection } from "./stations-section";
import { RainCorrectionSection } from "./rain-correction-section";
import { MascotSection } from "./mascot-section";
import { ModelsSection, MosmixStationsSection } from "./tools-sections";

export default function ToolsPanel({ password }: { password: string }) {
  const read = useServerFn(getToolsLayout), save = useServerFn(saveToolsLayout);
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["admin", "tools-layout"], queryFn: () => read({ data: { password } }), staleTime: 60_000 });
  const [layout, setLayout] = useState<ToolsLayout>(defaultToolsLayout);
  const [editing, setEditing] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [opened, setOpened] = useState<ToolId[]>([]);
  const [visited, setVisited] = useState<ToolId[]>([]);
  const [message, setMessage] = useState("");
  useEffect(() => { if (query.data && !dirty) setLayout(query.data); }, [query.data, dirty]);
  const mutation = useMutation({ mutationFn: save, onSuccess: (saved) => {
    qc.setQueryData(["admin", "tools-layout"], saved); setLayout(saved); setDirty(false); setEditing(false); setMessage("Anordnung gespeichert.");
    void qc.invalidateQueries({ queryKey: ["admin", "tools-layout"] });
  } });
  const change = (next: ToolsLayout) => { setLayout(next); setDirty(true); setMessage(""); };
  const tool = (id: ToolId) => {
    switch (id) {
      case "layout": return (<section className="space-y-3 rounded-lg border border-border bg-card p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Gestaltung</h2>
        <p className="text-sm text-muted-foreground">Anordnung der Kacheln auf Handy und Desktop sowie die Navigation der Kopfzeile festlegen. Die Webseite ändert sich erst mit «Veröffentlichen».</p>
        <Button asChild variant="outline"><Link to="/admin/anordnung"><LayoutGrid />Kacheln und Navigation</Link></Button>
      </section>);
      case "mascot": return (<MascotSection password={password} />);
      case "stations": return (<StationsSection password={password} />);
      case "rain": return (<RainCorrectionSection password={password} />);
      case "rankings": return (<section className="space-y-3 rounded-lg border border-border bg-card p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Ranglisten</h2>
        <p className="text-sm text-muted-foreground">Höchst- und Tiefsttemperaturen, stärkste Windböen und Niederschlagssummen aller Stationen für heute, gestern und den Monat. Nur hier in der Redaktion erreichbar, auf der Webseite nicht verlinkt.</p>
        <Button asChild variant="outline"><Link to="/admin/ranglisten"><Trophy />Ranglisten öffnen</Link></Button>
      </section>);
      case "fronts": return (<section className="space-y-3 rounded-lg border border-border bg-card p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Frontenanalyse</h2>
        <p className="text-sm text-muted-foreground">Qualitätskontrolle der Fronten auf der Bodendruckkarte: Archiv der DWD-Bodenanalysen, Trefferquote, Fehlfronten, Lageabweichung und Status des automatischen Kartenlaufs. Nur hier in der Redaktion erreichbar.</p>
        <Button asChild variant="outline"><Link to="/admin/fronten"><Activity />Qualitätskontrolle öffnen</Link></Button>
      </section>);
      case "atmosphere": return (<section className="space-y-3 rounded-lg border border-border bg-card p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Atmosphärenanalyse</h2>
        <p className="text-sm text-muted-foreground">Temperatur, Taupunkt und Wind über Güttingen und Umgebung: Momentaufnahme und Zeit-Höhen-Schnitt der nächsten 48 Stunden, mit θe und θw auf 850 hPa. Nur für die Redaktion.</p>
        <Button asChild variant="outline"><Link to="/admin/sounding"><Layers />Atmosphärenanalyse öffnen</Link></Button>
      </section>);
      case "visits": return (<VisitStatsSection password={password} />);
      case "pipeline": return (<PipelineHealthSection password={password} />);
      case "errors": return (<ClientErrorsSection password={password} />);
      case "models": return (<ModelsSection />);
      case "mosmix": return (<MosmixStationsSection />);
    }
  };
  return (
    <div className="mx-auto max-w-4xl space-y-4 px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-lg font-semibold">Werkzeuge</h2><p className="text-sm text-muted-foreground">Nach Themen gegliedert. Werkzeug zum Öffnen antippen.</p></div>
        <Button variant="outline" disabled={query.isPending || !!query.error || mutation.isPending} onClick={() => { setEditing(!editing); setMessage(""); }}><Settings2 />{editing ? "Anordnung schliessen" : "Anordnen"}</Button>
      </div>
      {query.isPending && <p role="status" className="text-sm text-muted-foreground">Anordnung wird geladen …</p>}
      {query.error && <div role="alert" className="text-sm text-destructive">Anordnung konnte nicht geladen werden. <Button variant="link" onClick={() => void query.refetch()}>Erneut versuchen</Button></div>}
      {editing && <div className="rounded-lg border border-border bg-card p-4 space-y-3">
        <p className="text-sm text-muted-foreground">Mit den Pfeilen sortieren oder eine andere Gruppe wählen. Gilt auf allen Geräten, nicht für die öffentliche Webseite.</p>
        <div className="flex flex-wrap gap-2">
          <Button disabled={!dirty || mutation.isPending} onClick={() => mutation.mutate({ data: { password, layout } })}>{mutation.isPending ? "Speichern …" : "Anordnung speichern"}</Button>
          <Button variant="outline" disabled={mutation.isPending} onClick={() => { setLayout(query.data ?? defaultToolsLayout()); setDirty(false); setEditing(false); }}>Abbrechen</Button>
          <Button variant="ghost" disabled={mutation.isPending} onClick={() => change(defaultToolsLayout())}>Standardanordnung</Button>
        </div>
      </div>}
      {dirty && !editing && <p role="status" className="text-sm text-muted-foreground">Ungespeicherte Anordnung – unter «Anordnen» speichern oder abbrechen.</p>}
      {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
      {mutation.error && <p role="alert" className="text-sm text-destructive">{mutation.error.message}</p>}
      {TOOL_GROUPS.map(group => <details key={group} open className="group rounded-lg border border-border bg-card">
        <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-4 [&::-webkit-details-marker]:hidden"><ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180" /><h3 className="flex-1 font-semibold">{GROUP_NAMES[group]}</h3><span className="text-xs text-muted-foreground">{layout[group].length}</span></summary>
        <div className="border-t border-border px-3 py-2">
          {!layout[group].length && <p className="p-3 text-sm text-muted-foreground">Keine Werkzeuge in dieser Gruppe.</p>}
          {layout[group].map((id, index) => <div key={id} data-testid={`tool-${id}`} className="border-b border-border last:border-0">
            <div className="flex flex-wrap items-center gap-2 py-2">
              <button className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-2 text-left text-sm font-medium hover:bg-muted" aria-expanded={opened.includes(id)} onClick={() => { setVisited(list => list.includes(id) ? list : [...list, id]); setOpened(list => list.includes(id) ? list.filter(item => item !== id) : [...list, id]); }}><ChevronDown className={`size-4 shrink-0 transition-transform ${opened.includes(id) ? "rotate-180" : ""}`} />{TOOL_NAMES[id]}</button>
              {editing && <div className="flex w-full items-center gap-1 sm:w-auto">
                <Button size="icon" variant="ghost" aria-label={`${TOOL_NAMES[id]} nach oben`} disabled={index === 0 || mutation.isPending} onClick={() => change(moveTool(layout, id, group, -1))}><ArrowUp /></Button>
                <Button size="icon" variant="ghost" aria-label={`${TOOL_NAMES[id]} nach unten`} disabled={index === layout[group].length - 1 || mutation.isPending} onClick={() => change(moveTool(layout, id, group, 1))}><ArrowDown /></Button>
                <select aria-label={`Gruppe für ${TOOL_NAMES[id]}`} value={group} disabled={mutation.isPending} onChange={e => change(moveTool(layout, id, e.target.value as ToolGroup))} className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs sm:w-44">{TOOL_GROUPS.map(target => <option key={target} value={target}>{GROUP_NAMES[target]}</option>)}</select>
              </div>}
            </div>
            {visited.includes(id) && <div hidden={!opened.includes(id)} className="pb-3">{tool(id)}</div>}
          </div>)}
        </div>
      </details>)}
    </div>
  );
}
