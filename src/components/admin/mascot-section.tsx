import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Check, Download, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { brandLogoQuery, saveBrandLogo } from '@/lib/site-content.functions';
import { LOGO_MOTIFS, logoMotif } from '@/lib/brand-logo-assets';
import lockup from '@/assets/oberthurgauer-wetter-logo-schriftzug.png.asset.json';
import { storedLogoSettings, type LogoSettings } from '@/lib/brand-logo';

export function MascotSection({ password }: { password: string }) {
  const query = useQuery(brandLogoQuery());
  const client = useQueryClient();
  const save = useServerFn(saveBrandLogo);
  const [draft, setDraft] = useState<LogoSettings | null>(null);
  const [downloadError, setDownloadError] = useState('');
  const settings = draft ?? storedLogoSettings(query.data);
  const motif = logoMotif(settings.active);
  const mutation = useMutation({
    mutationFn: () => save({ data: { password, content: settings } }),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ['site', 'logo'] }); setDraft(null); },
  });
  async function download(url: string, id: string) {
    try {
      setDownloadError('');
      const response = await fetch(url);
      if (!response.ok) throw new Error();
      const objectUrl = URL.createObjectURL(await response.blob());
      const link = document.createElement('a'); link.href = objectUrl; link.download = `oberthurgauer-wetter-${id}.png`; link.click();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch { setDownloadError('Das Bild konnte nicht heruntergeladen werden. Bitte erneut versuchen.'); }
  }
  return <section aria-label="Maskottchen und Logo" className="space-y-5 border-t border-border pt-6">
    <h2 className="font-display text-xl font-semibold">Maskottchen & Logo</h2>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {LOGO_MOTIFS.map(item => <article key={item.id} className={`min-w-0 rounded-lg border bg-card p-3 ${settings.active === item.id ? 'border-primary ring-1 ring-primary' : 'border-border'}`}>
        <Button variant="ghost" aria-label={`${item.name} auswählen`} aria-pressed={settings.active === item.id} className="h-auto w-full flex-col gap-2 whitespace-normal px-0 py-2" onClick={() => { setDraft({ ...settings, active: item.id }); mutation.reset(); }}>
          <img src={item.url} alt={item.name} className="aspect-square w-full object-contain" loading="lazy" />
          <span className="text-center text-sm">{item.name}</span>
        </Button>
        <Button variant="outline" size="sm" className="mt-2 w-full" onClick={() => void download(item.url, item.id)}><Download className="size-4" />PNG</Button>
      </article>)}
    </div>
    <div className="weather-blue weather-header flex items-center gap-3 rounded-lg p-4" aria-label="Logo-Vorschau">
      <img src={motif.url} alt="Ausgewähltes Logo" className={`size-16 shrink-0 object-contain${settings.animated && settings.active !== 'original' ? ' mascot-float' : ''}`} />
      <div className="min-w-0"><p className="font-display text-lg font-semibold">Oberthurgauer Wetter</p><p className="text-sm text-brand-gold">Dein Wetter. Ganz nah.</p></div>
    </div>
    <div className="flex flex-wrap items-center gap-3"><Button variant="outline" size="sm" onClick={() => void download(lockup.url, 'logo-mit-schriftzug')}><Download className="size-4" />Logo mit Titel und Untertitel (PNG)</Button><p className="text-xs text-muted-foreground">Original-Logo auf Blau, z. B. für E-Mails und Briefe.</p></div>
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-center gap-3"><Switch id="mascot-animation" checked={settings.animated} disabled={settings.active === 'original'} onCheckedChange={animated => { setDraft({ ...settings, animated }); mutation.reset(); }} /><Label htmlFor="mascot-animation">Sanft bewegen</Label></div>
      <Button disabled={query.isPending || query.isError || mutation.isPending || !draft} onClick={() => mutation.mutate()}><Save className="size-4" />{mutation.isPending ? 'Wird gespeichert …' : 'Logo übernehmen'}</Button>
    </div>
    {mutation.isSuccess && <p role="status" className="flex items-center gap-2 text-sm"><Check className="size-4" />Logo übernommen.</p>}
    {query.isError && <div role="alert" className="text-sm text-destructive">Logoauswahl konnte nicht geladen werden. <Button variant="outline" size="sm" onClick={() => void query.refetch()}>Erneut laden</Button></div>}
    {mutation.isError && <p role="alert" className="text-sm text-destructive">{mutation.error.message}</p>}
    {downloadError && <p role="alert" className="text-sm text-destructive">{downloadError}</p>}
  </section>;
}