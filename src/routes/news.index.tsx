import { createFileRoute, type ErrorComponentProps } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { NewsListView, SiteMessage } from '@/components/site/site-pages';
import { newsCardsQuery } from '@/lib/site-content.functions';
import { canonicalLink, ogUrl } from '@/lib/seo';

export const Route = createFileRoute('/news/')({
  staticData: { sitemap: true },
  loader: ({ context }) => context.queryClient.fetchQuery(newsCardsQuery()),
  head: () => ({ meta: [
    ogUrl('/news'),
    { title: 'News · Oberthurgauer Wetter' },
    { name: 'description', content: 'Neues von Oberthurgauer Wetter: Rückblicke, besondere Wetterlagen und Neuerungen auf der Wetterseite.' },
    { property: 'og:title', content: 'News · Oberthurgauer Wetter' },
    { property: 'og:description', content: 'Neues von Oberthurgauer Wetter: Rückblicke, besondere Wetterlagen und Neuerungen auf der Wetterseite.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' },
  ], links: [canonicalLink('/news')] }),
  component: Page,
  errorComponent: PageError,
  notFoundComponent: () => <SiteMessage title="News">Diese Seite gibt es nicht.</SiteMessage>,
});

function Page() {
  // Loader-Daten als Startwert: der Zwischenspeicher reist nicht mit in den Browser.
  const { data } = useQuery({ ...newsCardsQuery(), initialData: Route.useLoaderData() });
  return <NewsListView posts={data} />;
}

function PageError({ error }: ErrorComponentProps) {
  console.error(error);
  return <SiteMessage title="News">Diese Seite ist momentan nicht erreichbar. Bitte später nochmals versuchen.</SiteMessage>;
}
