import { createFileRoute, notFound, type ErrorComponentProps } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { NewsPostView, SiteMessage } from '@/components/site/site-pages';
import { newsPostQuery } from '@/lib/site-content.functions';

export const Route = createFileRoute('/news/$slug')({
  loader: async ({ context, params }) => {
    if (!/^[a-z0-9-]{1,80}$/.test(params.slug)) throw notFound();
    const article = await context.queryClient.fetchQuery(newsPostQuery(params.slug));
    if (!article) throw notFound();
    return article;
  },
  head: ({ loaderData }) => {
    const title = loaderData ? `${loaderData.title} · News · Oberthurgauer Wetter` : 'News · Oberthurgauer Wetter';
    const description = loaderData?.summary || 'Neues von Oberthurgauer Wetter.';
    return { meta: [
      { title }, { name: 'description', content: description },
      { property: 'og:title', content: title }, { property: 'og:description', content: description },
      { property: 'og:type', content: 'article' }, { name: 'twitter:card', content: loaderData?.cover_url ? 'summary_large_image' : 'summary' },
      ...(loaderData?.cover_url ? [{ property: 'og:image', content: loaderData.cover_url }, { name: 'twitter:image', content: loaderData.cover_url }] : []),
      ...(loaderData ? [] : [{ name: 'robots', content: 'noindex' }]),
    ] };
  },
  component: Page,
  errorComponent: PageError,
  notFoundComponent: () => <SiteMessage title="News">Diesen Beitrag gibt es nicht (mehr).</SiteMessage>,
});

function Page() {
  const { slug } = Route.useParams();
  const { data } = useQuery({ ...newsPostQuery(slug), initialData: Route.useLoaderData() });
  return data ? <NewsPostView post={data} /> : <SiteMessage title="News">Diesen Beitrag gibt es nicht (mehr).</SiteMessage>;
}

function PageError({ error }: ErrorComponentProps) {
  console.error(error);
  return <SiteMessage title="News">Dieser Beitrag ist momentan nicht erreichbar. Bitte später nochmals versuchen.</SiteMessage>;
}
