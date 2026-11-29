import { createFileRoute } from '@tanstack/react-router';
import { ExtraPage } from '@/components/region-extras';

export const Route = createFileRoute('/galerie')({
  head: () => ({ meta: [
    { title: 'Galerie · Oberthurgauer Wetter' },
    { name: 'description', content: 'Wetter-Impressionen und Fotografien aus unserer Region.' },
    { property: 'og:title', content: 'Galerie · Oberthurgauer Wetter' },
    { property: 'og:description', content: 'Unsere Region in Wetterbildern.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  component: () => <ExtraPage kind="galerie" />,
});