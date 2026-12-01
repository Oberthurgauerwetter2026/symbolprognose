import { createFileRoute, notFound, type ErrorComponentProps } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { ArticleView, SiteMessage } from '@/components/site/site-pages';
import { articleQuery } from '@/lib/site-content.functions';
import { articleJsonLd, canonicalLink, ogUrl } from '@/lib/seo';

export const Route = createFileRoute('/wissenswertes/$slug')({
  staticData: { sitemap: true },
  loader: async ({ context, params }) => {
    if (!/^[a-z0-9-]{1,80}$/.test(params.slug)) throw notFound();
    const article = await context.queryClient.fetchQuery(articleQuery(params.slug));
    if (!article) throw notFound();
    return article;
  },
  head: ({ loaderData, params }) => {
    const title = loaderData ? `${loaderData.title} · Wissenswertes · Oberthurgauer Wetter` : 'Wissenswertes · Oberthurgauer Wetter';
    const description = loaderData?.summary || 'Wetterwissen aus der Region, verständlich erklärt.';
    return { meta: [
    ogUrl(`/wissenswertes/${params.slug}`),
      { title }, { name: 'description', content: description },
      { property: 'og:title', content: title }, { property: 'og:description', content: description },
      { property: 'og:type', content: 'article' }, { name: 'twitter:card', content: loaderData?.cover_url ? 'summary_large_image' : 'summary' },
      ...(loaderData?.cover_url ? [{ property: 'og:image', content: loaderData.cover_url }, { name: 'twitter:image', content: loaderData.cover_url }] : []),
      ...(loaderData ? [] : [{ name: 'robots', content: 'noindex' }]),
    ], links: [canonicalLink(`/wissenswertes/${params.slug}`)],
      scripts: loaderData ? [{ type: 'application/ld+json', children: articleJsonLd({ path: `/wissenswertes/${params.slug}`, type: 'Article', title: loaderData.title, summary: loaderData.summary, cover: loaderData.cover_url, updated: loaderData.updated_at }) }] : [] };
  },
  component: Page,
  errorComponent: PageError,
  notFoundComponent: () => <SiteMessage title="Wissenswertes">Diesen Artikel gibt es nicht (mehr).</SiteMessage>,
});

function Page() {
  const { slug } = Route.useParams();
  const { data } = useQuery({ ...articleQuery(slug), initialData: Route.useLoaderData() });
  return data ? <ArticleView article={data} /> : <SiteMessage title="Wissenswertes">Diesen Artikel gibt es nicht (mehr).</SiteMessage>;
}

function PageError({ error }: ErrorComponentProps) {
  console.error(error);
  return <SiteMessage title="Wissenswertes">Dieser Artikel ist momentan nicht erreichbar. Bitte später nochmals versuchen.</SiteMessage>;
}
