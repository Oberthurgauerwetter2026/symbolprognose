import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { ArrowDown, ArrowUp, Check, ImagePlus, Plus, Save, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { partnersQuery, savePartners, uploadArticleImage } from '@/lib/site-content.functions';
import { partnersSchema, type Partner, type Partners } from '@/lib/partners';
import { shrinkImageSized } from '@/lib/image-shrink';

export default function PartnersEditor({ password }: { password: string }) {
  const query = useQuery(partnersQuery());
  const client = useQueryClient();
  const [content, setContent] = useState<Partners | null>(null);
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  useEffect(() => { if (query.data && content === null) setContent(query.data); }, [query.data, content]);
  const save = useServerFn(savePartners);
  const upload = useServerFn(uploadArticleImage);
  const mutation = useMutation({
    mutationFn: (value: Partners) => save({ data: { password, content: value } }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['site', 'partner'] }),
    onError: () => setError('Die Partner konnten nicht gespeichert werden.'),
  });
  if (query.isError) return <p role="alert">Die Partner konnten nicht geladen werden.</p>;
  if (!content) return <p>Wird geladen …</p>;
  const change = (patch: Partial<Partners>) => { mutation.reset(); setContent({ ...content, ...patch }); };
  const edit = (index: number, patch: Partial<Partner>) => change({ items: content.items.map((item, i) => i === index ? { ...item, ...patch } : item) });
  const move = (index: number, by: number) => {
    const next = [...content.items]; const target = index + by; const a = next[index]; const b = next[target];
    if (!a || !b) return;
    next[index] = b; next[target] = a; change({ items: next });
  };
  return <div className="space-y-5">
    <header><h2 className="text-lg font-semibold">Sponsoren & Stationspartner</h2><p className="mt-1 text-sm text-muted-foreground">Logos und Instagram erscheinen unten auf der Startseite.</p></header>
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1"><Label htmlFor="partners-title">Überschrift</Label><Input id="partners-title" value={content.title} onChange={(e) => change({ title: e.target.value })} /></div>
      <div className="space-y-1"><Label htmlFor="partners-instagram">Instagram-Adresse (leer = ausgeblendet)</Label><Input id="partners-instagram" type="url" value={content.instagram_url} onChange={(e) => change({ instagram_url: e.target.value })} /></div>
    </div>
    <ul className="space-y-3">{content.items.map((item, index) => <li key={index} className="grid gap-3 rounded-md border border-border bg-card p-4 sm:grid-cols-[8rem_minmax(0,1fr)]">
      <div className="weather-surface flex h-28 items-center justify-center rounded bg-background p-2">{item.image_url && <img src={item.image_url} alt={item.name} className="max-h-full max-w-full object-contain" />}</div>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <div className="space-y-1"><Label htmlFor={`partner-name-${index}`}>Name</Label><Input id={`partner-name-${index}`} value={item.name} onChange={(e) => edit(index, { name: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor={`partner-url-${index}`}>Webseite</Label><Input id={`partner-url-${index}`} type="url" value={item.url} onChange={(e) => edit(index, { url: e.target.value })} /></div>
        <div className="space-y-1 sm:col-span-2"><Label htmlFor={`partner-image-${index}`}>Logo-Adresse</Label><Input id={`partner-image-${index}`} value={item.image_url} onChange={(e) => edit(index, { image_url: e.target.value })} /></div>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button asChild variant="outline" disabled={uploading}><label><ImagePlus />Logo hochladen<input type="file" accept="image/*" className="sr-only" disabled={uploading} onChange={async (e) => {
            const file = e.target.files?.[0]; if (!file) return;
            e.target.value = ''; setUploading(true); setError('');
            try { const image = await shrinkImageSized(file, 1200, 0.9); const result = await upload({ data: { password, imageBase64: image.base64 } }); setContent((current) => current ? { ...current, items: current.items.map((p, i) => i === index ? { ...p, image_url: result.url } : p) } : current); mutation.reset(); }
            catch { setError('Das Logo konnte nicht hochgeladen werden.'); }
            finally { setUploading(false); }
          }} /></label></Button>
          <Button variant="outline" size="icon" title="Nach links" aria-label={`Partner ${index + 1} nach vorne`} disabled={uploading || index === 0} onClick={() => move(index, -1)}><ArrowUp /></Button>
          <Button variant="outline" size="icon" title="Nach rechts" aria-label={`Partner ${index + 1} nach hinten`} disabled={uploading || index === content.items.length - 1} onClick={() => move(index, 1)}><ArrowDown /></Button>
          <Button variant="outline" size="icon" title="Entfernen" aria-label={`Partner ${index + 1} entfernen`} disabled={uploading} onClick={() => change({ items: content.items.filter((_, i) => i !== index) })}><Trash2 /></Button>
        </div>
      </div>
    </li>)}</ul>
    <div className="flex flex-wrap gap-3">
      <Button variant="outline" disabled={uploading} onClick={() => change({ items: [...content.items, { name: '', url: '', image_url: '' }] })}><Plus />Partner hinzufügen</Button>
      <Button disabled={uploading || mutation.isPending} onClick={() => { const parsed = partnersSchema.safeParse(content); if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? 'Angaben prüfen'); return; } setError(''); mutation.mutate(parsed.data); }}><Save />{mutation.isPending ? 'Speichert …' : 'Speichern'}</Button>
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {mutation.isSuccess && <p role="status" className="flex items-center gap-2 text-sm"><Check className="size-4" />Gespeichert und veröffentlicht.</p>}
  </div>;
}