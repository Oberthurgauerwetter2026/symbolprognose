import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { ChristmasFlight } from '@/components/site/christmas-flight';
import { christmasFlightSchema, type ChristmasFlightSettings } from '@/lib/christmas-flight';
import { christmasFlightQuery, saveChristmasFlight } from '@/lib/site-content.functions';
export default function ChristmasFlightEditor({ password }: { password: string }) {
  const query = useQuery(christmasFlightQuery());
  const client = useQueryClient();
  const [content, setContent] = useState<ChristmasFlightSettings | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { if (query.data && content === null) setContent(query.data); }, [query.data, content]);
  const save = useServerFn(saveChristmasFlight);
  const mutation = useMutation({ mutationFn: (value: ChristmasFlightSettings) => save({ data: { password, content: value } }), onSuccess: () => client.invalidateQueries({ queryKey: ['site', 'christmas-flight'] }), onError: () => setError('Die Weihnachtsanimation konnte nicht gespeichert werden.') });
  if (query.isError) return <p role="alert">Die Weihnachtsanimation konnte nicht geladen werden.</p>;
  if (!content) return <p>Weihnachtsanimation wird geladen …</p>;
  const change = (patch: Partial<ChristmasFlightSettings>) => { mutation.reset(); setError(''); setContent({ ...content, ...patch }); };
  return <section className="space-y-4 rounded-lg border border-border bg-card p-4 sm:p-5">
    <h2 className="text-base font-semibold">Weihnachtsmann mit Schlitten</h2>
    <p className="text-sm text-muted-foreground">Goldener Schlitten mit Rentieren und Schneeflockenschweif. Auf dem Handy über dem aktuellen Wetter, am Computer in der Regionskarte. Nur vom 24. bis einschliesslich 26. Dezember (Schweizer Zeit).</p>
    <div className="flex items-center gap-3"><Switch id="christmas-flight-active" checked={content.active} onCheckedChange={active => change({ active })} /><Label htmlFor="christmas-flight-active">Weihnachtsanimation eingeschaltet</Label></div>
    <div className="max-w-40 space-y-1"><Label htmlFor="christmas-flight-year">Weihnachtsjahr</Label><Input id="christmas-flight-year" type="number" min={2026} max={9999} value={content.year} onChange={e => change({ year: Number(e.target.value) })} /></div>
    <p className="text-sm text-muted-foreground">Nächstes Jahr hier das Jahr ändern, einschalten und speichern. Nach dem 26. Dezember verschwindet das Gespann automatisch.</p>
    <div className="christmas-flight-preview relative h-28 overflow-hidden rounded-lg"><ChristmasFlight settings={content} preview /></div>
    <Button disabled={mutation.isPending} onClick={() => { const parsed = christmasFlightSchema.safeParse(content); if (!parsed.success) { setError('Bitte ein gültiges Jahr ab 2026 eingeben.'); return; } mutation.mutate(parsed.data); }}>{mutation.isPending ? 'Speichert …' : 'Weihnachtsanimation speichern'}</Button>
    {error && <p role="alert">{error}</p>}{mutation.isSuccess && <p role="status">Weihnachtsanimation gespeichert und veröffentlicht.</p>}
  </section>;
}
