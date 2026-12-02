import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getFogRunner, getWebcamFog, resumeFogRunner } from '@/lib/webcam-fog.functions';
import { FOG_MAX_AGE } from '@/lib/webcam-fog';

const LABELS = { sunny: 'Sonnig', clear: 'Freie Sicht, heiter', fog: 'Nebel / Hochnebel', cloudy: 'Bewölkt', unknown: 'Nicht eindeutig' };
export function WebcamFogStatus({ password }: { password: string }) {
  const load = useServerFn(getWebcamFog), runner = useServerFn(getFogRunner), resume = useServerFn(resumeFogRunner);
  const client = useQueryClient();
  const observations = useQuery({ queryKey: ['overview-webcam-fog'], queryFn: () => load(), refetchInterval: 60_000 });
  const state = useQuery({ queryKey: ['admin', 'fog-runner'], queryFn: () => runner({ data: { password } }), refetchInterval: 60_000 });
  const mutation = useMutation({ mutationFn: () => resume({ data: { password } }), onSuccess: () => client.invalidateQueries({ queryKey: ['admin', 'fog-runner'] }) });
  return <div className="space-y-2 border-t border-border pt-4">
    <h3 className="font-semibold">Nebelcheck</h3>
    {state.data?.last_run && <p className="text-xs text-muted-foreground">Letzter Check: {new Date(state.data.last_run).toLocaleString('de-CH')}</p>}
    {state.data?.last_error && <p className="text-sm text-destructive">{state.data.last_error}</p>}
    {state.data?.paused && <Button variant="outline" onClick={() => mutation.mutate()} disabled={mutation.isPending}><Play />Bewusst fortsetzen</Button>}
    {(state.isError || mutation.isError) && <p className="text-sm text-destructive">Nebelcheck momentan nicht verfügbar.</p>}
    {!observations.data?.length && <p className="text-sm text-muted-foreground">Noch keine Bildauswertung vorhanden.</p>}
    <ul className="space-y-2">{observations.data?.map(row => {
      const t = Date.parse(row.image_time ?? ''), stale = !Number.isFinite(t) || Date.now() - t > FOG_MAX_AGE || t > Date.now();
      return <li key={row.key} className="text-sm"><span className="font-medium">{row.name}: </span>{stale ? 'Nicht aktuell' : LABELS[row.status]}
        <span className="text-muted-foreground"> · {Math.round(row.confidence * 100)} %</span>
        {row.image_time && <span className="text-muted-foreground"> · Bild {new Date(row.image_time).toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' })}</span>}
        <p className="text-xs text-muted-foreground">{row.reason}</p>
      </li>;
    })}</ul>
  </div>;
}