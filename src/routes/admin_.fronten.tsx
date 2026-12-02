import { createFileRoute, Link } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState } from 'react';
import { X } from 'lucide-react';
import { useAdminSession } from '@/components/admin/use-admin-session';
import { useAdminTheme } from '@/components/admin/use-admin-theme';
import { AdminThemeToggle } from '@/components/admin/theme-toggle';
import { FrontQualityView } from '@/components/admin/front-quality-view';
import { FrontStorageSection } from '@/components/admin/front-storage-section';
import { toggleProtected, type ArchiveConfig } from '@/lib/front-archive-config';
import { Button } from '@/components/ui/button';
import { getFrontCompareImage, getFrontQuality, runFrontArchiveCleanup, saveFrontArchiveConfig, type FrontQualityData } from '@/lib/front-quality.functions';
import { termLabel } from '@/lib/front-quality';

/** Qualitätskontrolle der Frontenanalyse: nur für die Redaktion, auf der Webseite nirgends verlinkt. */
export const Route = createFileRoute('/admin_/fronten')({
  staticData: { sitemap: false },
  ssr: false,
  head: () => ({ meta: [
    { title: 'Frontenanalyse · Qualitätskontrolle · Oberthurgauer Wetter' },
    { name: 'description', content: 'Interne Qualitätskontrolle der automatischen Frontenanalyse der Bodendruckkarte.' },
    { property: 'og:title', content: 'Frontenanalyse · Qualitätskontrolle' },
    { property: 'og:description', content: 'Interne Qualitätskontrolle der automatischen Frontenanalyse.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' },
    { name: 'robots', content: 'noindex, nofollow' },
  ] }),
  component: FrontQualityPage,
});

function Dashboard({ password }: { password: string }) {
  const load = useServerFn(getFrontQuality);
  const loadImage = useServerFn(getFrontCompareImage);
  const { data, isError, isPending } = useQuery({ queryKey: ['admin', 'front-quality'], queryFn: () => load({ data: { password } }), refetchInterval: 10 * 60_000 });
  const [picked, setPicked] = useState<{ term: string; version: string } | null>(null);
  const queryClient = useQueryClient();
  const saveConfig = useServerFn(saveFrontArchiveConfig);
  const startCleanup = useServerFn(runFrontArchiveCleanup);
  const [message, setMessage] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (config: ArchiveConfig) => saveConfig({ data: { password, config } }),
    onSuccess: ({ config }) => {
      queryClient.setQueryData<FrontQualityData>(['admin', 'front-quality'], (old) => (old ? { ...old, config } : old));
      setMessage('Gespeichert. Die Einstellungen gelten ab der nächsten Bereinigung.');
    },
    onError: () => setMessage('Die Einstellungen konnten nicht gespeichert werden.'),
  });
  const cleanup = useMutation({
    mutationFn: () => startCleanup({ data: { password } }),
    onSuccess: (result) => setMessage(result.ok ? 'Bereinigung gestartet. Das Ergebnis erscheint hier in einigen Minuten.' : (result.error ?? 'Die Bereinigung konnte nicht gestartet werden.')),
    onError: () => setMessage('Die Bereinigung konnte nicht gestartet werden.'),
  });
  const image = useQuery({
    queryKey: ['admin', 'front-compare', picked?.term, picked?.version], enabled: picked !== null, staleTime: Infinity,
    queryFn: () => loadImage({ data: { password, term: picked!.term, version: picked!.version, layer: 'compare' } }),
  });
  if (isError) return <p role="alert" className="text-sm text-destructive">Die Qualitätsdaten konnten nicht geladen werden.</p>;
  if (isPending) return <p role="status" className="text-sm text-muted-foreground">Qualitätsdaten werden geladen …</p>;
  return <>
    {picked ? <figure className="mb-8 rounded-lg border border-border bg-card p-3">
      <div className="mb-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <figcaption className="min-w-0 truncate text-sm font-medium">Vergleich {termLabel(picked.term)} · Linien: eigene Analyse, Punkte: DWD</figcaption>
        <Button variant="ghost" size="icon" aria-label="Vergleichsbild schliessen" onClick={() => setPicked(null)}><X /></Button>
      </div>
      {image.isPending ? <p role="status" className="text-sm text-muted-foreground">Bild wird geladen …</p>
        : image.data?.dataUrl ? <img src={image.data.dataUrl} alt={`Eigene Fronten und DWD-Bodenanalyse vom ${termLabel(picked.term)}`} className="block h-auto w-full rounded" />
        : <p className="text-sm text-muted-foreground">Für diesen Termin liegt kein Vergleichsbild vor.</p>}
    </figure> : null}
    <FrontQualityView data={data}
      onToggleProtect={(regime) => save.mutate(toggleProtected(data.config, regime))}
      storageSlot={<FrontStorageSection storage={data.storage} config={data.config} terms={data.index?.terms.filter((t) => t.kept?.reference !== false).length ?? 0}
        onSave={(config) => save.mutate(config)} onCleanup={() => cleanup.mutate()} saving={save.isPending} cleaning={cleanup.isPending} message={message} />}
      onImage={(term, version) => { setPicked({ term, version }); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
  </>;
}

function FrontQualityPage() {
  const { password, checking } = useAdminSession();
  const adminTheme = useAdminTheme();
  return <main className="min-h-svh bg-background text-foreground">
    <header className="border-b border-border bg-card px-4 py-4 sm:px-8">
      <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)_auto] items-center gap-4">
        <div className="min-w-0"><p className="text-xs font-semibold text-accent">Oberthurgauer Wetter · Redaktion</p><h1 className="mt-1 truncate text-2xl font-semibold">Frontenanalyse · Qualitätskontrolle</h1></div>
        <div className="flex shrink-0 items-center gap-2">
          <AdminThemeToggle theme={adminTheme.theme} toggle={adminTheme.toggle} />
          <Button asChild variant="ghost" size="icon" title="Zurück zur Redaktion" aria-label="Zurück zur Redaktion"><Link to="/admin" search={{ tab: 'werkzeuge' }}><X /></Link></Button>
        </div>
      </div>
    </header>
    <div className="mx-auto max-w-6xl px-3 py-4 sm:px-8 sm:py-6">
      {password ? <Dashboard password={password} />
        : checking ? <p role="status" className="text-sm text-muted-foreground">Anmeldung wird geprüft …</p>
        : <div className="space-y-3"><p className="text-sm text-muted-foreground">Die Qualitätskontrolle ist nur für die Redaktion sichtbar.</p><Button asChild variant="outline"><Link to="/admin" search={{ tab: 'werkzeuge' }}>Zur Anmeldung</Link></Button></div>}
    </div>
  </main>;
}
