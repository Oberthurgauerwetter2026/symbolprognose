import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { ArrowUpRight, Camera, Heart, Copy, Check } from 'lucide-react';
import { PublicWeatherLayout } from '@/components/public-weather-layout';
import { Button } from '@/components/ui/button';
import twint from '@/assets/twint.png.asset.json';
import photo1 from '@/assets/region-galerie-1.jpg.asset.json';

export function RegionExtras({ onOpen, morph }: { onOpen: (path: string) => void; morph: string | null }) {
  return <section className="py-6" aria-label="Aus der Region">
    <h2 className="mb-4 text-lg font-semibold">Aus der Region</h2>
    <div className="grid grid-cols-2 gap-3 sm:gap-4">
      <Link to="/webcams" viewTransition onClick={() => onOpen('/webcams')} className={`weather-product p-4 sm:p-6${morph === '/webcams' ? ' morph-card' : ''}`}>
        <div className="mb-4 flex items-center justify-between text-accent"><Camera className="size-6" /><ArrowUpRight className="size-4" /></div>
        <h3 className="font-semibold">Webcams</h3><p className="mt-1 text-xs text-muted-foreground">Blicke in unsere Region</p>
      </Link>
      <Link to="/galerie" viewTransition onClick={() => onOpen('/galerie')} className={`weather-product${morph === '/galerie' ? ' morph-card' : ''}`}>
        <img src={photo1.url} alt="Quallenwolken über unserer Region" className="aspect-[2.8] w-full object-cover" loading="lazy" />
        <div className="p-4"><h3 className="flex items-center justify-between font-semibold">Galerie<ArrowUpRight className="size-4 text-accent" /></h3><p className="mt-1 text-xs text-muted-foreground">Wetter in Bildern</p></div>
      </Link>
    </div>
  </section>;
}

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

export function ExtrasFooter() {
  return <nav aria-label="Weitere Rubriken" className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-3 text-sm">
    <Link to="/webcams" className="hover:underline">Webcams</Link>
    <Link to="/galerie" className="hover:underline">Galerie</Link>
    <Link to="/wissenswertes" className="hover:underline">Wissenswertes</Link>
    <Link to="/unterstuetzen" className="inline-flex items-center gap-2 hover:underline"><Heart className="size-4" />Unterstützen</Link>
    <Link to="/foto-einsenden" className="hover:underline">Foto / Video einsenden</Link>
    <Link to="/kontakt" className="hover:underline">Kontakt</Link>
    <Link to="/impressum" className="hover:underline">Impressum</Link>
  </nav>;
}