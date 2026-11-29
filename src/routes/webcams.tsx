import { createFileRoute } from '@tanstack/react-router';
import { ExtraPage } from '@/components/region-extras';

export const Route = createFileRoute('/webcams')({
  head: () => ({ meta: [
    { title: 'Webcams aus der Region · Oberthurgauer Wetter' },
    { name: 'description', content: 'Webcams und Wetterblicke aus dem Oberthurgau und rund um den Bodensee.' },
    { property: 'og:title', content: 'Webcams aus der Region · Oberthurgauer Wetter' },
    { property: 'og:description', content: 'Wetterblicke aus unserer Region.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  component: () => <ExtraPage kind="webcams" />,
});