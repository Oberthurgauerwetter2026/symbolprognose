import { createFileRoute } from '@tanstack/react-router';
import { ExtraPage } from '@/components/region-extras';

export const Route = createFileRoute('/unterstuetzen')({
  head: () => ({ meta: [
    { title: 'Unterstützen · Oberthurgauer Wetter' },
    { name: 'description', content: 'Unterstütze das regionale Wetterangebot von Oberthurgauer Wetter.' },
    { property: 'og:title', content: 'Oberthurgauer Wetter unterstützen' },
    { property: 'og:description', content: 'Danke für deinen Beitrag zu unserem Wetterangebot für die Region.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  component: () => <ExtraPage kind="unterstuetzen" />,
});