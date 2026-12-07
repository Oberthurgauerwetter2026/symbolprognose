import { Mountain, Snowflake, Waves } from 'lucide-react';
import { logoMotif } from '@/lib/brand-logo-assets';
import { WHITE_CHRISTMAS_DEFINITION, whiteChristmasStand, type WhiteChristmas } from '@/lib/white-christmas';

/** Stille Flocken im Hintergrund: feste Plätze, damit Server und Browser dasselbe zeichnen. */
const FLAKES = [
  'right-3 top-2 size-9 rotate-12 text-foreground/10',
  'right-16 top-9 size-4 -rotate-12 text-foreground/15',
  'left-1/2 top-1 size-5 rotate-45 text-foreground/[0.07]',
  '-bottom-3 -left-3 size-16 -rotate-12 text-foreground/[0.06]',
  'bottom-3 right-1/3 size-4 rotate-12 text-foreground/10',
];

/** Schneewahrscheinlichkeit für Weihnachten; dieselbe Ansicht dient der Vorschau in der Redaktion. */
export function WhiteChristmasTile({ content, className = '' }: { content: WhiteChristmas; className?: string }) {
  const stand = whiteChristmasStand(content.updated);
  const cells = [
    { icon: <Waves aria-hidden />, name: 'Am See', hint: 'um 400 m', value: content.lake },
    { icon: <Mountain aria-hidden />, name: 'Auf den Anhöhen', hint: 'ab 550 m', value: content.hills },
  ];
  return <section aria-label="Schneewahrscheinlichkeit an Weihnachten" data-testid="white-christmas" className={`weather-dark relative isolate overflow-hidden rounded-md border border-border bg-card p-3 text-foreground ${className}`}>
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-linear-to-b from-foreground/[0.07] to-transparent" />
    {FLAKES.map(flake => <Snowflake key={flake} aria-hidden strokeWidth={1.5} className={`pointer-events-none absolute -z-10 ${flake}`} />)}
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3">
      <img src={logoMotif('christmas').url} alt="" width={122} height={105} loading="lazy" decoding="async" className="h-14 w-auto shrink-0" />
      <div className="min-w-0">
        <h2 className="flex min-w-0 items-center gap-1.5 text-base font-semibold"><span className="min-w-0 truncate">Weisse Weihnachten?</span><Snowflake aria-hidden className="size-4 shrink-0 text-foreground/70" /></h2>
        <p className="truncate text-xs text-muted-foreground">Schneewahrscheinlichkeit{stand ? ` · ${stand}` : ''}</p>
      </div>
    </div>
    <dl className="mt-3 grid grid-cols-2 gap-2">
      {cells.map(cell => <div key={cell.name} className="min-w-0 rounded-xl border border-foreground/10 bg-foreground/[0.05] px-2 py-3 text-center">
        <dt className="flex items-center justify-center gap-1.5 text-xs font-medium text-muted-foreground [&>svg]:size-4 [&>svg]:shrink-0">{cell.icon}<span className="min-w-0 truncate">{cell.name}</span></dt>
        <dd className="mt-1 flex items-center justify-center gap-1.5 font-display text-3xl font-semibold tabular-nums"><Snowflake aria-hidden strokeWidth={1.75} className="size-4 shrink-0 text-foreground/45" />{cell.value} %</dd>
        <dd className="mt-0.5 text-[11px] text-muted-foreground">{cell.hint}</dd>
      </div>)}
    </dl>
    {content.text && <p className="mt-3 whitespace-pre-line break-words px-1 text-sm leading-relaxed">{content.text}</p>}
    <p className="mt-3 px-1 text-[11px] leading-relaxed text-muted-foreground">{WHITE_CHRISTMAS_DEFINITION}</p>
  </section>;
}
