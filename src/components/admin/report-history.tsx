import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { History } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { WeatherReportArticle } from '@/components/weather-report-view';
import { getWeatherReportVersions } from '@/lib/weather-report.functions';
import { reportTime } from '@/lib/weather-report';
import type { ReportVersion } from '@/lib/report-versions';

export function ReportHistory({ password, busy, onAdopt, onRestore }: { password: string; busy: boolean; onAdopt: (version: ReportVersion) => boolean; onRestore: (version: ReportVersion) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<ReportVersion | null>(null);
  const read = useServerFn(getWeatherReportVersions);
  const query = useQuery({ queryKey: ['admin', 'report-versions'], queryFn: () => read({ data: { password } }), enabled: open, staleTime: 0 });
  function adopt(version: ReportVersion) { if (onAdopt(version)) setSelected(null); }
  async function restore(version: ReportVersion) { if (await onRestore(version)) setSelected(null); }
  function actions(version: ReportVersion) {
    return <div className="flex flex-wrap gap-2">
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => adopt(version)}>Übernehmen</Button>
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void restore(version)}>Zurücksetzen</Button>
    </div>;
  }
  return <section className="mb-6 rounded-xl border border-border bg-card text-card-foreground">
    <button type="button" aria-expanded={open} aria-controls="report-history-list" onClick={() => setOpen(value => !value)} className="flex w-full items-center gap-2 px-4 py-3 text-left font-semibold"><History className="size-5" />Frühere Versionen</button>
    {open && <div id="report-history-list" className="space-y-3 border-t border-border p-4">
      <p className="text-sm text-muted-foreground">Die letzten drei Veröffentlichungen vor dem aktuellen Bericht. Übernehmen lädt den Text ins Formular, Zurücksetzen veröffentlicht ihn nach Bestätigung.</p>
      {query.isPending && <p role="status">Versionen werden geladen …</p>}
      {query.isError && <div role="alert"><p>Die Versionen konnten nicht geladen werden.</p><Button type="button" variant="outline" onClick={() => void query.refetch()}>Erneut versuchen</Button></div>}
      {query.data?.length === 0 && <p className="text-sm text-muted-foreground">Noch keine früheren Versionen. Sie werden ab jetzt beim Veröffentlichen automatisch gesichert.</p>}
      {query.data?.map(version => <article key={version.id} aria-label={`Version vom ${reportTime(version.published_at)}`} className="space-y-3 rounded-lg border border-border p-3">
        <div><p className="text-xs text-muted-foreground">{reportTime(version.published_at)}</p><h3 className="mt-1 break-words font-semibold">{version.content.title}</h3></div>
        <div className="flex flex-wrap gap-2"><Button type="button" size="sm" variant="outline" onClick={() => setSelected(version)}>Anschauen</Button>{actions(version)}</div>
      </article>)}
    </div>}
    <Dialog open={selected !== null} onOpenChange={value => { if (!value) setSelected(null); }}>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] max-w-3xl overflow-y-auto">
        <DialogTitle>Frühere Version</DialogTitle>
        <DialogDescription>{selected && reportTime(selected.published_at)} · Gespeicherter Text ohne damalige Druckkarte.</DialogDescription>
        {selected && <><WeatherReportArticle report={{ ...selected.content, published_at: selected.published_at }} unavailable={false} historical />{actions(selected)}</>}
      </DialogContent>
    </Dialog>
  </section>;
}
