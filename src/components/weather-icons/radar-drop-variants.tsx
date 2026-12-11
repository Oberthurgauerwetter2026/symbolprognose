import bases from '@/data/preview-bases.json';

const VARIANTS = [
  { name: 'Feine Nadel · Gewählt', width: 1, opacity: 0.78, edge: 0.45, shine: false },
  { name: 'A · Schlanke Träne', width: 0.42, opacity: 0.78, edge: 0.45, shine: false },
  { name: 'B · Weicher Tropfen', width: 0.6, opacity: 0.65, edge: 0.3, shine: false },
  { name: 'C · Lichttropfen', width: 0.48, opacity: 0.78, edge: 0.35, shine: true },
] as const;

/** Isolated artwork catalogue; the selected needle matches the radar renderer. */
export function RadarDropVariants() {
  return <section className="space-y-3" aria-label="Radar-Tropfenvarianten">
    <h2 className="text-lg font-semibold">Regentropfen im Radar · Varianten</h2>
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {VARIANTS.map((variant) => <article key={variant.name} className="space-y-2">
        <h3 className="text-sm font-semibold">{variant.name}</h3>
        {['Kartenrelief', 'Nachtblau'].map((background, index) => <div key={background} className={`${index ? 'weather-dark' : 'weather-surface'} relative aspect-[2/1] overflow-hidden rounded-md border border-border bg-background`}>
          {!index && <img src={bases.radar.base} alt="" className="absolute inset-0 size-full object-cover" />}
          <svg viewBox="0 0 320 160" className="absolute inset-0 size-full" aria-label={`${variant.name} auf ${background}`}>
            <style>{`
              @keyframes radar-drop-preview-fall { from { transform: translate(0,-20px); } to { transform: translate(-32px,178px); } }
              .radar-drop-preview-fall { animation: radar-drop-preview-fall 1s linear infinite; }
              @media (prefers-reduced-motion:reduce) { .radar-drop-preview-fall { animation:none; } }
            `}</style>
            {Array.from({ length: 36 }, (_, i) => <g key={i} transform={`translate(${14 + (i * 47) % 340} ${-10 + (i * 31) % 130})`}>
              <g className="radar-drop-preview-fall" style={{ animationDelay: `${-((i * 17) % 100) / 100}s`, animationDuration: `${0.86 + (i % 4) * 0.08}s` }}>
                <g transform={`rotate(10) scale(${variant.width} ${0.8 + (i % 3) * 0.1})`}>
                  {variant.name === 'Feine Nadel · Gewählt' ? <>
                    <path d="M0 -7 V2" fill="none" stroke="var(--wx-particle-drop-edge)" strokeOpacity="0.34" strokeWidth="1.05" strokeLinecap="round" />
                    <path d="M0 -7 V2" fill="none" stroke="var(--wx-particle-drop)" strokeOpacity="0.78" strokeWidth="0.45" strokeLinecap="round" />
                    <path d="M0 0.8 V2" fill="none" stroke="var(--wx-particle-drop)" strokeOpacity="0.78" strokeWidth="0.7" strokeLinecap="round" />
                  </> : <path d="M0 -6 C1.2 -3 3 0 3 2 A3 3 0 0 1 -3 2 C-3 0 -1.2 -3 0 -6Z" fill="var(--wx-particle-drop)" fillOpacity={variant.opacity} stroke="var(--wx-particle-drop-edge)" strokeOpacity="0.34" strokeWidth={variant.edge} />}
                  {variant.shine && <path d="M0 -3 Q1 0 1 2" fill="none" stroke="var(--wx-drop-hi)" strokeWidth="0.65" strokeLinecap="round" opacity="0.55" />}
                </g>
              </g>
            </g>)}
          </svg>
          <span className="absolute bottom-2 left-2 rounded-sm bg-background/90 px-2 py-1 text-[11px] text-foreground">{background}</span>
        </div>)}
      </article>)}
    </div>
  </section>;
}