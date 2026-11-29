import { createFileRoute } from '@tanstack/react-router';
import { ExtraPage } from '@/components/region-extras';

export const Route = createFileRoute('/wissenswertes')({
  head: () => ({ meta: [
    { title: 'Wissenswertes · Oberthurgauer Wetter' },
    { name: 'description', content: 'Wetterwissen und regionale Wetterphänomene im Oberthurgau.' },
    { property: 'og:title', content: 'Wissenswertes · Oberthurgauer Wetter' },
    { property: 'og:description', content: 'Unser Wetter verstehen: Wissen und regionale Phänomene.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  component: () => <ExtraPage kind="wissen" />,
});