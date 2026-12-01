import { createFileRoute, type ErrorComponentProps } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { GalleryView, SiteMessage } from '@/components/site/site-pages';
import { galleryQuery } from '@/lib/site-content.functions';
import { canonicalLink, ogUrl } from '@/lib/seo';

export const Route = createFileRoute('/galerie')({
  staticData: { sitemap: true },
  loader: ({ context }) => context.queryClient.fetchQuery(galleryQuery()),
  head: () => ({ meta: [
    ogUrl('/galerie'),
    { title: 'Galerie · Oberthurgauer Wetter' },
    { name: 'description', content: 'Wetterfotos und Videos aus dem Oberthurgau, nach Jahren geordnet.' },
    { property: 'og:title', content: 'Galerie · Oberthurgauer Wetter' },
    { property: 'og:description', content: 'Wetterfotos und Videos aus dem Oberthurgau, nach Jahren geordnet.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' },
  ], links: [canonicalLink('/galerie')] }),
  component: Page,
  errorComponent: PageError,
  notFoundComponent: () => <SiteMessage title="Galerie">Diese Seite gibt es nicht.</SiteMessage>,
});

function Page() {
  // Loader-Daten als Startwert: der Zwischenspeicher reist nicht mit in den Browser.
  const { data } = useQuery({ ...galleryQuery(), initialData: Route.useLoaderData() });
  return <GalleryView items={data} />;
}

function PageError({ error }: ErrorComponentProps) {
  console.error(error);
  return <SiteMessage title="Galerie">Diese Seite ist momentan nicht erreichbar. Bitte später nochmals versuchen.</SiteMessage>;
}
