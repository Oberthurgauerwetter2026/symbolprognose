import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Heart, Copy, Check, Smartphone } from 'lucide-react';
import { PublicWeatherLayout } from '@/components/public-weather-layout';
import { Button } from '@/components/ui/button';
import twint from '@/assets/twint.png.asset.json';
import { twintLinkQuery } from '@/lib/site-content.functions';

export function SupportPage() {
  return <PublicWeatherLayout title="Oberthurgauer Wetter unterstützen">
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
      <header className="mb-10 max-w-2xl"><Heart className="mb-5 size-8 text-accent" /><h2 className="text-2xl font-semibold">Danke für deine Unterstützung.</h2><p className="mt-4 leading-relaxed text-muted-foreground">Mit deinem Beitrag unterstützt du Oberthurgauer Wetter und das Wetterangebot für unsere Region.</p></header>
      <div className="grid gap-8 border-y border-border py-8 sm:grid-cols-2">
        <TwintSection />
        <BankDetails />
      </div>
    </div>
  </PublicWeatherLayout>;
}

/** Spendencode; mit hinterlegtem Zahlungslink führt ein Tipp direkt in die TWINT-App. */
function TwintSection() {
  const { data } = useQuery(twintLinkQuery());
  const link = data?.link ?? null;
  const image = <img src={twint.url} alt="TWINT-Spenden-QR-Code für Oberthurgauer Wetter" width={361} height={600} className="w-60 max-w-full rounded-md" />;
  return <section>
    <h3 className="mb-5 text-lg font-semibold">TWINT</h3>
    {link ? <>
      <a href={link} target="_blank" rel="noopener noreferrer" aria-label="Mit TWINT spenden" className="inline-block rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">{image}</a>
      <div className="mt-5"><Button asChild><a href={link} target="_blank" rel="noopener noreferrer"><Smartphone />Mit TWINT spenden</a></Button></div>
      <p className="mt-3 max-w-xs text-sm text-muted-foreground">Auf dem Handy öffnet sich die TWINT-App; den Betrag wählst du dort selbst. Am Computer den Code mit der TWINT-App scannen.</p>
    </> : image}
  </section>;
}

function BankDetails() {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(false);
  return <section><h3 className="text-lg font-semibold">Banküberweisung</h3><dl className="mt-5 space-y-4"><div><dt className="text-xs text-muted-foreground">IBAN</dt><dd className="mt-1 break-words text-lg font-semibold tabular-nums">CH07 8080 8007 8607 3331 4</dd></div><div><dt className="text-xs text-muted-foreground">Betreff</dt><dd className="mt-1">Spende Oberthurgauer Wetter</dd></div></dl><Button variant="secondary" className="mt-5" onClick={async () => { try { await navigator.clipboard.writeText('CH0780808007860733314'); setCopied(true); setError(false); } catch { setError(true); } }}>{copied ? <Check /> : <Copy />}{copied ? 'IBAN kopiert' : 'IBAN kopieren'}</Button>{error && <p role="status" className="mt-3 text-sm">Bitte die IBAN markieren und kopieren.</p>}</section>;
}
