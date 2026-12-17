import type { MouseEvent } from 'react';
import { Share2 } from 'lucide-react';
import { toast } from 'sonner';
import { SITE_URL } from '@/lib/site-url';

/** Teilen über das Menü des Geräts; wo es fehlt, wird die Adresse kopiert. Geteilt wird immer die Hauptadresse der Wetterseite. */
export function ShareButton({ path, title, copiedMessage = 'Link kopiert', className = '' }: { path: string; title: string; copiedMessage?: string; className?: string }) {
  async function share(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    const url = `${SITE_URL}${path}`;
    try {
      if (typeof navigator.share === 'function') { await navigator.share({ title, url }); return; }
      await navigator.clipboard.writeText(url);
      toast(copiedMessage);
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') return;
      toast('Teilen ist auf diesem Gerät nicht möglich.');
    }
  }
  return <button type="button" aria-label={`«${title}» teilen`} title="Teilen" onClick={share}
    className={`inline-flex size-8 shrink-0 items-center justify-center rounded-full transition-colors ${className}`}>
    <Share2 className="size-4" aria-hidden />
  </button>;
}
