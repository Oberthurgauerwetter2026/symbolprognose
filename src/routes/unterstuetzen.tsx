import { createFileRoute } from '@tanstack/react-router';
import { SupportPage } from '@/components/region-extras';
import { canonicalLink, ogUrl } from '@/lib/seo';
import { twintLinkQuery } from '@/lib/site-content.functions';

export const Route = createFileRoute('/unterstuetzen')({
  staticData: { sitemap: true },
  // Ohne zu warten: der Link darf die Seite nie aufhalten.
  loader: ({ context }) => { void context.queryClient.prefetchQuery(twintLinkQuery()); },
  head: () => ({ meta: [
    ogUrl('/unterstuetzen'),
    { title: 'Unterstützen · Oberthurgauer Wetter' },
    { name: 'description', content: 'Unterstütze das regionale Wetterangebot von Oberthurgauer Wetter.' },
    { property: 'og:title', content: 'Oberthurgauer Wetter unterstützen' },
    { property: 'og:description', content: 'Danke für deinen Beitrag zu unserem Wetterangebot für die Region.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' },
  ], links: [canonicalLink('/unterstuetzen')] }),
  component: SupportPage,
});