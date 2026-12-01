import { createFileRoute, type ErrorComponentProps } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { ImprintView, SiteMessage } from '@/components/site/site-pages';
import { pageTextQuery } from '@/lib/site-content.functions';
import { canonicalLink, ogUrl } from '@/lib/seo';

export const Route = createFileRoute('/impressum')({
  staticData: { sitemap: true },
  loader: ({ context }) => context.queryClient.fetchQuery(pageTextQuery('impressum')),
  head: () => ({ meta: [
    ogUrl('/impressum'),
    { title: 'Impressum · Oberthurgauer Wetter' },
    { name: 'description', content: 'Betreiber, rechtliche Hinweise und Datenschutz von Oberthurgauer Wetter.' },
    { property: 'og:title', content: 'Impressum · Oberthurgauer Wetter' },
    { property: 'og:description', content: 'Betreiber, rechtliche Hinweise und Datenschutz von Oberthurgauer Wetter.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' },
  ], links: [canonicalLink('/impressum')] }),
  component: Page,
  errorComponent: PageError,
  notFoundComponent: () => <SiteMessage title="Impressum">Diese Seite gibt es nicht.</SiteMessage>,
});

function Page() {
  // Loader-Daten als Startwert: der Zwischenspeicher reist nicht mit in den Browser.
  const { data } = useQuery({ ...pageTextQuery('impressum'), initialData: Route.useLoaderData() });
  return <ImprintView body={data.text} />;
}

function PageError({ error }: ErrorComponentProps) {
  console.error(error);
  return <SiteMessage title="Impressum">Diese Seite ist momentan nicht erreichbar. Bitte später nochmals versuchen.</SiteMessage>;
}
