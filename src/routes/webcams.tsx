import { createFileRoute, type ErrorComponentProps } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { WebcamsView, SiteMessage } from '@/components/site/site-pages';
import { webcamsQuery } from '@/lib/site-content.functions';
import { canonicalLink, ogUrl } from '@/lib/seo';

export const Route = createFileRoute('/webcams')({
  staticData: { sitemap: true },
  loader: ({ context }) => context.queryClient.fetchQuery(webcamsQuery()),
  head: () => ({ meta: [
    ogUrl('/webcams'),
    { title: 'Webcams aus der Region · Oberthurgauer Wetter' },
    { name: 'description', content: 'Aktuelle Webcam-Bilder aus dem Oberthurgau und vom Bodensee.' },
    { property: 'og:title', content: 'Webcams aus der Region · Oberthurgauer Wetter' },
    { property: 'og:description', content: 'Aktuelle Webcam-Bilder aus dem Oberthurgau und vom Bodensee.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' },
  ], links: [canonicalLink('/webcams')] }),
  component: Page,
  errorComponent: PageError,
  notFoundComponent: () => <SiteMessage title="Webcams aus der Region">Diese Seite gibt es nicht.</SiteMessage>,
});

function Page() {
  // Loader-Daten als Startwert: der Zwischenspeicher reist nicht mit in den Browser.
  const { data } = useQuery({ ...webcamsQuery(), initialData: Route.useLoaderData() });
  return <WebcamsView webcams={data} />;
}

function PageError({ error }: ErrorComponentProps) {
  console.error(error);
  return <SiteMessage title="Webcams aus der Region">Diese Seite ist momentan nicht erreichbar. Bitte später nochmals versuchen.</SiteMessage>;
}
