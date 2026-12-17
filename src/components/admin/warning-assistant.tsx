import { useServerFn } from '@tanstack/react-start';
import { useQuery } from '@tanstack/react-query';
import { getWarningContext } from '@/lib/warning-assistant.functions';
import { readAssistantModels } from '@/lib/warning-assistant-models';
import { assessWarnings, assistHazardLabel } from '@/lib/warning-assistant';
import { formatRange } from '@/lib/warnings-config';
import { Button } from '@/components/ui/button';
export function useWarningAssistant(password: string) {
  const read = useServerFn(getWarningContext);
  return useQuery({ queryKey: ['admin', 'warning-assistant', password], staleTime: 5 * 60_000, gcTime: 10 * 60_000, refetchInterval: 10 * 60_000, retry: false,
    queryFn: async ({ signal }) => {
      const context = await read({ data: { password } });
      const forecast = await readAssistantModels(context.places, signal);
      // Empty entries preserve station identities when a model fails, for independent live assessment.
      const identity = context.places.map(place => ({ model: '', place, hours: [] }));
      return { signals: assessWarnings([...forecast.models, ...identity], context.readings, context.fog, Date.now(), context.soil),
        errors: [...context.errors, ...forecast.errors], coverage: forecast.coverage, checkedAt: Date.now() };
    },
  });
}
export function WarningAssistant({ password }: { password: string }) {
  const query = useWarningAssistant(password), data = query.data;
  return <section aria-label="Warnhinweis-Assistent" className="rounded-lg border border-border bg-card p-4 sm:p-5">
    <div className="flex items-center justify-between gap-3"><h2 className="text-base font-semibold">Lagehinweise · nächste 72 Stunden</h2>
      <Button variant="ghost" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>{query.isFetching ? 'Prüft …' : 'Neu prüfen'}</Button></div>
    <p className="mt-1 text-xs text-muted-foreground">Nur Entscheidungshilfe · keine automatische Warnung</p>
    {query.isPending && <p role="status" className="mt-3 text-sm">Messungen und Modelle werden geprüft …</p>}
    {query.isError && <p role="status" className="mt-3 text-sm text-destructive">Lageprüfung nicht verfügbar · keine Entwarnung möglich</p>}
    {data && <>
      {data.signals.length > 0 ? <ul className="mt-3 divide-y divide-border">{data.signals.map(s => <li key={`${s.model}-${s.hazard}`} className="py-2 text-sm">
        <p><strong>{s.model}:</strong> {assistHazardLabel(s.hazard)} · {s.value}{s.level ? ` · Stufe ${s.level}` : ' · Hinweis'}</p>
        <p className="text-xs text-muted-foreground">{s.place} · {formatRange(new Date(s.from).toISOString(), new Date(s.to).toISOString())}</p>
        {s.evidence && <p className="mt-0.5 text-xs text-muted-foreground">{s.evidence}</p>}
      </li>)}</ul> : <p role="status" className="mt-3 text-sm">{data.errors.length ? 'Keine Signale in verfügbaren Daten · Beurteilung eingeschränkt' : 'Keine Gefahrensignale in geprüften Daten'}</p>}
      <p className="mt-3 text-xs text-muted-foreground">{data.coverage.join(' · ') || 'Keine Modellabdeckung'} · Stand {new Date(data.checkedAt).toLocaleTimeString('de-CH', { timeZone: 'Europe/Zurich', hour: '2-digit', minute: '2-digit' })}</p>
      {data.errors.length > 0 && <p className="mt-1 text-xs text-destructive" role="status">Datenlücken: {data.errors.join(' · ')}</p>}
      <p className="mt-2 text-xs text-muted-foreground">Luftfrost allein bestimmt keine Warnstufe; Nebel beweist kein Glatteis.</p>
    </>}
  </section>;
}
