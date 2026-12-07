import { Mountain, Waves } from 'lucide-react';
import { logoMotif } from '@/lib/brand-logo-assets';
import { whiteChristmasStand, type WhiteChristmas } from '@/lib/white-christmas';

/** Schneewahrscheinlichkeit für Weihnachten; dieselbe Ansicht dient der Vorschau in der Redaktion. */
export function WhiteChristmasTile({ content, className = '' }: { content: WhiteChristmas; className?: string }) {
  const stand = whiteChristmasStand(content.updated);
  const cells = [
    { icon: <Waves aria-hidden />, name: 'Am See', hint: 'um 400 m', value: content.lake },
    { icon: <Mountain aria-hidden />, name: 'Auf den Anhöhen', hint: 'ab 550 m', value: content.hills },
  ];
  return <section aria-label="Schneewahrscheinlichkeit an Weihnachten" data-testid="white-christmas" className={`weather-dark overflow-hidden rounded-md border border-border bg-card text-foreground ${className}`}>
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 border-b border-border px-3 py-2">
      <img src={logoMotif('christmas').url} alt="" width={122} height={105} loading="lazy" decoding="async" className="h-11 w-auto shrink-0" />
      <div className="min-w-0">
        <h2 className="truncate text-sm font-semibold">Weisse Weihnachten?</h2>
        <p className="truncate text-xs text-muted-foreground">Schneewahrscheinlichkeit{stand ? ` · ${stand}` : ''}</p>
      </div>
    </div>
    <dl className="grid grid-cols-2 divide-x divide-border">
      {cells.map(cell => <div key={cell.name} className="min-w-0 px-3 py-3 text-center">
        <dt className="flex items-center justify-center gap-1.5 text-xs font-medium text-muted-foreground [&>svg]:size-4 [&>svg]:shrink-0"> {cell.icon}<span className="min-w-0 truncate">{cell.name}</span></dt>
        <dd className="mt-1 font-display text-3xl font-semibold tabular-nums">{cell.value} %</dd>
        <dd className="text-[11px] text-muted-foreground">{cell.hint}</dd>
      </div>)}
    </dl>
    {content.text && <p className="whitespace-pre-line break-words border-t border-border px-3 py-2.5 text-sm leading-relaxed">{content.text}</p>}
  </section>;
}
