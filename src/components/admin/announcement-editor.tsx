import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Check, PartyPopper, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { AnnouncementConfetti } from '@/components/site/announcement-confetti';
import { AnnouncementBody } from '@/components/site/announcement-popup';
import { announcementLive, announcementSchema, announcementTitle, installationAnnouncement, newYearAnnouncement, warningInfoAnnouncement, type Announcement } from '@/lib/announcement';
import { announcementQuery, saveAnnouncement } from '@/lib/site-content.functions';

/** UTC-Zeitpunkt ⇄ Eingabefeld in der Ortszeit des Geräts. */
function toLocalInput(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function fromLocalInput(value: string): string {
  const time = value ? new Date(value).getTime() : NaN;
  return Number.isFinite(time) ? new Date(time).toISOString() : '';
}

export default function AnnouncementEditor({ password }: { password: string }) {
  const query = useQuery(announcementQuery());
  const client = useQueryClient();
  const [content, setContent] = useState<Announcement | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { if (query.data && content === null) setContent(query.data); }, [query.data, content]);
  const save = useServerFn(saveAnnouncement);
  const mutation = useMutation({
    mutationFn: (value: Announcement) => save({ data: { password, content: value } }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['site', 'mitteilung'] }),
    onError: () => setError('Die Mitteilung konnte nicht gespeichert werden.'),
  });
  if (query.isError) return <p role="alert">Die Mitteilung konnte nicht geladen werden.</p>;
  if (!content) return <p>Wird geladen …</p>;
  const change = (patch: Partial<Announcement>) => { mutation.reset(); setError(''); setContent({ ...content, ...patch }); };
  const now = Date.now();
  const status = !content.active ? 'Ausgeschaltet – niemand sieht die Mitteilung.'
    : announcementLive(content, now) ? 'Wird nach dem Speichern sofort angezeigt.'
    : content.from && now < Date.parse(content.from) ? 'Erscheint automatisch ab dem gewählten Beginn.'
    : content.until && now >= Date.parse(content.until) ? 'Der Zeitraum ist abgelaufen – die Mitteilung erscheint nicht mehr.'
    : 'Titel oder Text fehlt.';
  return <div className="space-y-5">
    <header><h2 className="text-lg font-semibold">Mitteilung (Pop-up)</h2><p className="mt-1 text-sm text-muted-foreground">Erscheint in der Mitte der Startseite, bei jedem Besucher einmal. Wer sie schliesst, sieht sie nicht wieder – erst bei neuem Titel, Text oder Beginn.</p></header>
    <div className="space-y-2">
      <div className="flex items-center gap-3"><Switch id="announcement-installation" checked={content.installation} onCheckedChange={(enabled) => change(installationAnnouncement(content, enabled))} /><Label htmlFor="announcement-installation">App-Installation zusätzlich anzeigen</Label></div>
      <p className="text-sm text-muted-foreground">Der Installationshinweis erscheint unter deiner Mitteilung. Dein Titel und Text bleiben unverändert; veröffentlicht wird erst mit «Speichern».</p>
    </div>
    <div className="space-y-2">
      <div className="flex items-center gap-3"><Switch id="announcement-warning-info" checked={content.warningInfo} onCheckedChange={(enabled) => change(warningInfoAnnouncement(content, enabled))} /><Label htmlFor="announcement-warning-info">Hinweis zu Wetterwarnungen zusätzlich anzeigen</Label></div>
      <p className="text-sm text-muted-foreground">Vorbereitete Mitteilung zur Warnungsanmeldung auf Android und iPhone, mit Link zur Warnkarte. Dein eigener Text bleibt erhalten; der Zusatz erscheint erst nach dem Einschalten und Speichern innerhalb des gewählten Zeitraums.</p>
    </div>
    <div className="space-y-2">
      <Button type="button" variant="outline" onClick={() => change(newYearAnnouncement(content))}><PartyPopper aria-hidden />Neujahrsgruss als Vorlage</Button>
      <p className="text-sm text-muted-foreground">Setzt einen veränderbaren Neujahrstext und schaltet Konfettiregen ein. Dein Zeitraum und die Freigabe bleiben erhalten; veröffentlicht wird erst mit «Speichern».</p>
    </div>
    <div className="flex items-center gap-3"><Switch id="announcement-active" checked={content.active} onCheckedChange={(active) => change({ active })} /><Label htmlFor="announcement-active">Mitteilung eingeschaltet</Label></div>
    <div className="space-y-1"><Label htmlFor="announcement-title">Titel</Label><Input id="announcement-title" maxLength={120} value={content.title} onChange={(e) => change({ title: e.target.value })} /></div>
    <div className="space-y-1"><Label htmlFor="announcement-body">Text (Leerzeile = neuer Absatz)</Label><Textarea id="announcement-body" rows={7} maxLength={1500} value={content.body} onChange={(e) => change({ body: e.target.value })} /></div>
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1"><Label htmlFor="announcement-from">Anzeigen ab (leer = sofort)</Label><Input id="announcement-from" type="datetime-local" value={toLocalInput(content.from)} onChange={(e) => change({ from: fromLocalInput(e.target.value) })} /></div>
      <div className="space-y-1"><Label htmlFor="announcement-until">Anzeigen bis (leer = ohne Ende)</Label><Input id="announcement-until" type="datetime-local" value={toLocalInput(content.until)} onChange={(e) => change({ until: fromLocalInput(e.target.value) })} /></div>
    </div>
    <div className="flex items-center gap-3"><Switch id="announcement-share" checked={content.share} onCheckedChange={(share) => change({ share })} /><Label htmlFor="announcement-share">Teilen-Knopf anzeigen</Label></div>
    <div className="space-y-2">
      <div className="flex items-center gap-3"><Switch id="announcement-confetti" checked={content.confetti} onCheckedChange={(confetti) => change({ confetti })} /><Label htmlFor="announcement-confetti">Konfettiregen im Pop-up</Label></div>
      <p className="text-sm text-muted-foreground">Buntes Konfetti fällt beim Öffnen kurz durch das Fenster. Bei der Geräteeinstellung für reduzierte Bewegung bleibt es ausgeschaltet.</p>
    </div>
    <p role="status" className="text-sm text-muted-foreground">{status}</p>
    <section aria-label="Vorschau" className="space-y-2">
      <h3 className="text-sm font-semibold">Vorschau</h3>
      <div className="weather-detail relative isolate mx-auto grid max-w-lg gap-4 overflow-hidden rounded-lg border border-border bg-card p-6 text-card-foreground shadow-lg">
        {content.confetti && <AnnouncementConfetti />}
        <div className="relative z-10 space-y-4">
          <p className="font-display text-xl font-semibold">{announcementTitle({ ...content, title: content.title.trim(), body: content.body.trim() })}</p>
          <AnnouncementBody content={{ ...content, body: content.body.trim() }} />
        </div>
      </div>
    </section>
    <div className="flex flex-wrap gap-3">
      <Button disabled={mutation.isPending} onClick={() => { const parsed = announcementSchema.safeParse(content); if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? 'Angaben prüfen'); return; } setError(''); setContent(parsed.data); mutation.mutate(parsed.data); }}><Save />{mutation.isPending ? 'Speichert …' : 'Speichern'}</Button>
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {mutation.isSuccess && <p role="status" className="flex items-center gap-2 text-sm"><Check className="size-4" />Gespeichert und veröffentlicht.</p>}
  </div>;
}
