import { createFileRoute, type ErrorComponentProps } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { GuestbookView, SiteMessage } from '@/components/site/site-pages';
import { guestbookQuery } from '@/lib/site-content.functions';
import { canonicalLink, ogUrl } from '@/lib/seo';

export const Route = createFileRoute('/gaestebuch')({
  staticData: { sitemap: true },
  loader: ({ context }) => context.queryClient.fetchQuery(guestbookQuery()),
  head: () => ({ meta: [
    ogUrl('/gaestebuch'),
    { title: 'Gästebuch · Oberthurgauer Wetter' },
    { name: 'description', content: 'Grüsse und Rückmeldungen an Oberthurgauer Wetter – und Platz für deinen eigenen Eintrag.' },
    { property: 'og:title', content: 'Gästebuch · Oberthurgauer Wetter' },
    { property: 'og:description', content: 'Grüsse und Rückmeldungen an Oberthurgauer Wetter – und Platz für deinen eigenen Eintrag.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' },
  ], links: [canonicalLink('/gaestebuch')] }),
  component: Page,
  errorComponent: PageError,
  notFoundComponent: () => <SiteMessage title="Gästebuch">Diese Seite gibt es nicht.</SiteMessage>,
});

function Page() {
  // Loader-Daten als Startwert: der Zwischenspeicher reist nicht mit in den Browser.
  const { data } = useQuery({ ...guestbookQuery(), initialData: Route.useLoaderData() });
  return <GuestbookView entries={data} />;
}

function PageError({ error }: ErrorComponentProps) {
  console.error(error);
  return <SiteMessage title="Gästebuch">Diese Seite ist momentan nicht erreichbar. Bitte später nochmals versuchen.</SiteMessage>;
}
