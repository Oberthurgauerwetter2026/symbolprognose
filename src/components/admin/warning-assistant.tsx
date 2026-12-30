import { useWarningAssistant } from '@/hooks/use-warning-assistant';
import { assistHazardLabel } from '@/lib/warning-assistant';
import { formatRange, getHazard, LEVELS } from '@/lib/warnings-config';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { ChevronDown } from 'lucide-react';
import { groupAssistantSignals } from './warning-assistant-groups';

const period = (s: { from: number; to: number }) => formatRange(new Date(s.from).toISOString(), new Date(s.to).toISOString());
export function WarningAssistant({ password }: { password: string }) {
  const query = useWarningAssistant(password), data = query.data;
  const groups = groupAssistantSignals(data?.signals ?? []);
  return <section aria-label="Warnhinweis-Assistent" className="rounded-lg border border-border bg-card p-4 sm:p-5">
    <div className="flex items-center justify-between gap-3"><h2 className="text-base font-semibold">Lagehinweise · nächste 72 Stunden</h2>
      <Button variant="ghost" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>{query.isFetching ? 'Prüft …' : 'Neu prüfen'}</Button></div>
    <p className="mt-1 text-xs text-muted-foreground">Nur Entscheidungshilfe · keine automatische Warnung</p>
    {query.isPending && <p role="status" className="mt-3 text-sm">Messungen und Modelle werden geprüft …</p>}
    {query.isError && <p role="status" className="mt-3 text-sm text-destructive">Lageprüfung nicht verfügbar · keine Entwarnung möglich</p>}
    {data && <>
      {groups.length > 0 ? <ul className="mt-4 space-y-2">{groups.map(group => {
        const s = group.representative, Icon = getHazard(group.hazard).icon;
        const color = s.level ? LEVELS[s.level].color : undefined;
        const label = assistHazardLabel(group.hazard);
        return <li key={group.hazard}>
          <Collapsible className="rounded-md border border-border bg-background/40">
            <CollapsibleTrigger asChild>
              <button type="button" aria-label={`${label}: Details anzeigen`} className="group grid w-full grid-cols-[2.75rem_minmax(0,1fr)_auto] items-start gap-3 rounded-md p-3 text-left outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
                <span className="flex flex-col items-center gap-1 text-muted-foreground" style={{ color }}>
                  <Icon aria-hidden="true" className="h-8 w-8" />
                  <span className="text-[10px] font-semibold whitespace-nowrap">{s.level ? `Stufe ${s.level}` : 'Hinweis'}</span>
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{s.value}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">{s.place} · {period(s)}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">{group.models.join(' · ')}</span>
                </span>
                <ChevronDown aria-hidden="true" className="mt-2 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <ul className="mx-3 mb-3 divide-y divide-border border-t border-border">{group.signals.map((finding, index) => <li key={index} className="py-3 text-sm">
                <p><strong>{finding.model}</strong> · {finding.value} · {finding.level ? `Stufe ${finding.level}` : 'Hinweis'}</p>
                <p className="mt-1 text-xs text-muted-foreground">{finding.place} · {period(finding)}</p>
                {finding.evidence && <p className="mt-1 text-xs text-muted-foreground">{finding.evidence}</p>}
              </li>)}</ul>
            </CollapsibleContent>
          </Collapsible>
        </li>;
      })}</ul> : <p role="status" className="mt-3 text-sm">{data.errors.length ? 'Keine Signale in verfügbaren Daten · Beurteilung eingeschränkt' : 'Keine Gefahrensignale in geprüften Daten'}</p>}
      <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>Stand {new Date(data.checkedAt).toLocaleTimeString('de-CH', { timeZone: 'Europe/Zurich', hour: '2-digit', minute: '2-digit' })}</span>
        {data.errors.length > 0 && <span role="status">Beurteilung eingeschränkt</span>}
      </div>
      <Collapsible className="mt-2">
        <CollapsibleTrigger asChild><Button variant="ghost" size="sm" className="h-auto px-0 py-2 text-xs text-muted-foreground">Datengrundlage & Hinweise</Button></CollapsibleTrigger>
        <CollapsibleContent className="space-y-1 pt-1 text-xs text-muted-foreground">
          <p>{data.coverage.join(' · ') || 'Keine Modellabdeckung'}</p>
          <p>Luftfrost allein bestimmt keine Warnstufe; Nebel beweist kein Glatteis.</p>
        </CollapsibleContent>
      </Collapsible>
    </>}
  </section>;
}
