import { Instagram } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Partners } from '@/lib/partners';

export function PartnersFooter({ content }: { content: Partners | null | undefined }) {
  if (!content || (!content.items.length && !content.instagram_url)) return null;
  return <section aria-label="Sponsoren und Stationspartner" className="border-t border-border py-6 sm:py-8">
    <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
      {content.title && <h2 className="text-lg font-semibold">{content.title}</h2>}
      {content.instagram_url && <Button asChild variant="secondary" size="sm"><a href={content.instagram_url} target="_blank" rel="noopener noreferrer"><Instagram className="size-4" />Instagram</a></Button>}
    </div>
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {content.items.map((item, index) => <li key={`${item.url}-${index}`}>
        <a href={item.url} target="_blank" rel="noopener noreferrer" aria-label={item.name} title={item.name} className="weather-surface flex h-28 items-center justify-center rounded-md bg-background p-3 ring-ring transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 sm:h-32">
          <img src={item.image_url} alt={item.name} loading="lazy" className="max-h-full max-w-full object-contain" />
        </a>
      </li>)}
    </ul>
  </section>;
}