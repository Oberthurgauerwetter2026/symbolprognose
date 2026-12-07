import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Check, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { WhiteChristmasTile } from '@/components/site/white-christmas-tile';
import { WHITE_CHRISTMAS_DEFINITION, whiteChristmasSchema, type WhiteChristmas } from '@/lib/white-christmas';
import { saveWhiteChristmas, whiteChristmasQuery } from '@/lib/site-content.functions';

const clamp = (value: string) => Math.min(100, Math.max(0, Math.round(Number(value) || 0)));

export default function WhiteChristmasEditor({ password }: { password: string }) {
  const query = useQuery(whiteChristmasQuery());
  const client = useQueryClient();
  const [content, setContent] = useState<WhiteChristmas | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { if (query.data && content === null) setContent(query.data); }, [query.data, content]);
  const save = useServerFn(saveWhiteChristmas);
  const mutation = useMutation({
    mutationFn: (value: WhiteChristmas) => save({ data: { password, content: value } }),
    onSuccess: async result => { setContent(result.content); await client.invalidateQueries({ queryKey: ['site', 'weihnachten'] }); },
    onError: () => setError('Die Kachel konnte nicht gespeichert werden.'),
  });
  if (query.isError) return <p role="alert">Die Kachel konnte nicht geladen werden.</p>;
  if (!content) return <p>Wird geladen …</p>;
  const change = (patch: Partial<WhiteChristmas>) => { mutation.reset(); setError(''); setContent({ ...content, ...patch }); };
  function submit() {
    if (!content) return;
    const parsed = whiteChristmasSchema.safeParse(content);
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? 'Bitte die Eingaben prüfen.'); return; }
    mutation.mutate(parsed.data);
  }
  return <section className="space-y-5 rounded-lg border border-border bg-card p-4 sm:p-5">
    <div><h2 className="text-base font-semibold">Weisse Weihnachten</h2><p className="mt-1 text-sm text-muted-foreground">Kachel mit der Schneewahrscheinlichkeit auf der Startseite. Nach den Festtagen einfach ausschalten; die Werte bleiben gespeichert.</p></div>
    <div className="flex items-center gap-3"><Switch id="xmas-active" checked={content.active} onCheckedChange={active => change({ active })} /><Label htmlFor="xmas-active">Kachel auf der Startseite anzeigen</Label></div>
    <p className="text-sm leading-relaxed text-muted-foreground"><span className="font-medium">Weisse Weihnachten: </span>{WHITE_CHRISTMAS_DEFINITION}</p>
    <div className="grid grid-cols-2 gap-4">
      <div className="space-y-1.5"><Label htmlFor="xmas-lake">Am See (%)</Label><Input id="xmas-lake" type="number" inputMode="numeric" min={0} max={100} step={5} value={content.lake} onChange={e => change({ lake: clamp(e.target.value) })} /></div>
      <div className="space-y-1.5"><Label htmlFor="xmas-hills">Auf den Anhöhen (%)</Label><Input id="xmas-hills" type="number" inputMode="numeric" min={0} max={100} step={5} value={content.hills} onChange={e => change({ hills: clamp(e.target.value) })} /></div>
    </div>
    <div className="space-y-1.5"><Label htmlFor="xmas-text">Kurze Einschätzung (freiwillig)</Label><Textarea id="xmas-text" rows={3} maxLength={400} value={content.text} onChange={e => change({ text: e.target.value })} /><p className="text-xs text-muted-foreground">{content.text.length} / 400 Zeichen · Der Stand wird beim Speichern auf heute gesetzt.</p></div>
    <div><p className="mb-2 text-sm font-medium">Vorschau</p><div className="max-w-md"><WhiteChristmasTile content={content} /></div></div>
    <div className="flex flex-wrap items-center gap-3">
      <Button onClick={submit} disabled={mutation.isPending}><Save />{mutation.isPending ? 'Speichert …' : 'Speichern und veröffentlichen'}</Button>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : mutation.isSuccess && <p role="status" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground"><Check className="size-4" />Gespeichert und veröffentlicht.</p>}
    </div>
  </section>;
}
