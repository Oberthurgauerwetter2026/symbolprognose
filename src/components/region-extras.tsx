import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { Heart, Copy, Check } from 'lucide-react';
import type { TileId } from '@/lib/tile-layout';
import { PublicWeatherLayout } from '@/components/public-weather-layout';
import { Button } from '@/components/ui/button';
import twint from '@/assets/twint.png.asset.json';

export function SupportPage() {
  return <PublicWeatherLayout title="Oberthurgauer Wetter unterstützen">
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
      <header className="mb-10 max-w-2xl"><Heart className="mb-5 size-8 text-accent" /><h2 className="text-2xl font-semibold">Danke für deine Unterstützung.</h2><p className="mt-4 leading-relaxed text-muted-foreground">Mit deinem Beitrag unterstützt du Oberthurgauer Wetter und das Wetterangebot für unsere Region.</p></header>
      <div className="grid gap-8 border-y border-border py-8 sm:grid-cols-2">
        <section><h3 className="mb-5 text-lg font-semibold">TWINT</h3><img src={twint.url} alt="TWINT-Spenden-QR-Code für Oberthurgauer Wetter" width={361} height={600} className="w-60 max-w-full rounded-md" /></section>
        <BankDetails />
      </div>
    </div>
  </PublicWeatherLayout>;
}

function BankDetails() {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(false);
  return <section><h3 className="text-lg font-semibold">Banküberweisung</h3><dl className="mt-5 space-y-4"><div><dt className="text-xs text-muted-foreground">IBAN</dt><dd className="mt-1 break-words text-lg font-semibold tabular-nums">CH07 8080 8007 8607 3331 4</dd></div><div><dt className="text-xs text-muted-foreground">Betreff</dt><dd className="mt-1">Spende Oberthurgauer Wetter</dd></div></dl><Button variant="secondary" className="mt-5" onClick={async () => { try { await navigator.clipboard.writeText('CH0780808007860733314'); setCopied(true); setError(false); } catch { setError(true); } }}>{copied ? <Check /> : <Copy />}{copied ? 'IBAN kopiert' : 'IBAN kopieren'}</Button>{error && <p role="status" className="mt-3 text-sm">Bitte die IBAN markieren und kopieren.</p>}</section>;
}

/** Fusszeile der Startseite: Rubriken, die nicht als Kachel sichtbar sind, plus das Impressum. */
export function ExtrasFooter({ links, className = '' }: { links: TileId[]; className?: string }) {
  const has = (id: TileId) => links.includes(id);
  return <nav aria-label="Weitere Rubriken" className={`mb-4 flex-wrap items-center gap-x-5 gap-y-3 text-sm ${className}`}>
    {has('webcams') && <Link to="/webcams" className="hover:underline">Webcams</Link>}
    {has('galerie') && <Link to="/galerie" className="hover:underline">Galerie</Link>}
    {has('news') && <Link to="/news" className="hover:underline">News</Link>}
    {has('wissenswertes') && <Link to="/wissenswertes" className="hover:underline">Wissenswertes</Link>}
    {has('gaestebuch') && <Link to="/gaestebuch" className="hover:underline">Gästebuch</Link>}
    {has('unterstuetzen') && <Link to="/unterstuetzen" className="inline-flex items-center gap-2 hover:underline"><Heart className="size-4" />Unterstützen</Link>}
    {has('foto') && <Link to="/foto-einsenden" className="hover:underline">Foto / Video einsenden</Link>}
    {has('kontakt') && <Link to="/kontakt" className="hover:underline">Kontakt</Link>}
    <Link to="/impressum" className="hover:underline">Impressum</Link>
  </nav>;
}
