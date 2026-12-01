import { createFileRoute, type ErrorComponentProps } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { ContactView, SiteMessage } from '@/components/site/site-pages';
import { pageTextQuery } from '@/lib/site-content.functions';
import { canonicalLink, ogUrl } from '@/lib/seo';

export const Route = createFileRoute('/kontakt')({
  staticData: { sitemap: true },
  loader: ({ context }) => context.queryClient.fetchQuery(pageTextQuery('kontakt')),
  head: () => ({ meta: [
    ogUrl('/kontakt'),
    { title: 'Kontakt · Oberthurgauer Wetter' },
    { name: 'description', content: 'Fragen, Anregungen oder Wetterbeobachtungen an Oberthurgauer Wetter senden.' },
    { property: 'og:title', content: 'Kontakt · Oberthurgauer Wetter' },
    { property: 'og:description', content: 'Fragen, Anregungen oder Wetterbeobachtungen an Oberthurgauer Wetter senden.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' },
  ], links: [canonicalLink('/kontakt')] }),
  component: Page,
  errorComponent: PageError,
  notFoundComponent: () => <SiteMessage title="Kontakt">Diese Seite gibt es nicht.</SiteMessage>,
});

function Page() {
  // Loader-Daten als Startwert: der Zwischenspeicher reist nicht mit in den Browser.
  const { data } = useQuery({ ...pageTextQuery('kontakt'), initialData: Route.useLoaderData() });
  return <ContactView intro={data.text} />;
}

function PageError({ error }: ErrorComponentProps) {
  console.error(error);
  return <SiteMessage title="Kontakt">Diese Seite ist momentan nicht erreichbar. Bitte später nochmals versuchen.</SiteMessage>;
}
