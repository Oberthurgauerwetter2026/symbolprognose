import { createFileRoute, type ErrorComponentProps } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { ArticleListView, SiteMessage } from '@/components/site/site-pages';
import { articleCardsQuery } from '@/lib/site-content.functions';
import { canonicalLink, ogUrl } from '@/lib/seo';

export const Route = createFileRoute('/wissenswertes/')({
  staticData: { sitemap: true },
  loader: ({ context }) => context.queryClient.fetchQuery(articleCardsQuery()),
  head: () => ({ meta: [
    ogUrl('/wissenswertes'),
    { title: 'Wissenswertes · Oberthurgauer Wetter' },
    { name: 'description', content: 'Wetterwissen aus der Region: Gewitter, Föhn, Bise, Nebel und mehr – verständlich erklärt.' },
    { property: 'og:title', content: 'Wissenswertes · Oberthurgauer Wetter' },
    { property: 'og:description', content: 'Wetterwissen aus der Region: Gewitter, Föhn, Bise, Nebel und mehr – verständlich erklärt.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' },
  ], links: [canonicalLink('/wissenswertes')] }),
  component: Page,
  errorComponent: PageError,
  notFoundComponent: () => <SiteMessage title="Wissenswertes">Diese Seite gibt es nicht.</SiteMessage>,
});

function Page() {
  // Loader-Daten als Startwert: der Zwischenspeicher reist nicht mit in den Browser.
  const { data } = useQuery({ ...articleCardsQuery(), initialData: Route.useLoaderData() });
  return <ArticleListView articles={data} />;
}

function PageError({ error }: ErrorComponentProps) {
  console.error(error);
  return <SiteMessage title="Wissenswertes">Diese Seite ist momentan nicht erreichbar. Bitte später nochmals versuchen.</SiteMessage>;
}
