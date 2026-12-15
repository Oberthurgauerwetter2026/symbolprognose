import { createFileRoute, type ErrorComponentProps } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { GalleryView, SiteMessage } from '@/components/site/site-pages';
import { galleryQuery } from '@/lib/site-content.functions';
import { canonicalLink, ogUrl } from '@/lib/seo';

export const Route = createFileRoute('/galerie')({
  staticData: { sitemap: true },
  // «bild» öffnet ein geteiltes Bild; alles andere wird übergangen.
  validateSearch: (search: Record<string, unknown>): { bild?: string } => {
    const id = search['bild'];
    return typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id) ? { bild: id } : {};
  },
  loader: ({ context }) => context.queryClient.fetchQuery(galleryQuery()),
  head: ({ loaderData, match }) => {
    // Ein geteiltes Bild zeigt sich selbst als Vorschau; sonst bleibt die allgemeine Galerie-Vorschau.
    const shared = match.search.bild ? loaderData?.find((item) => item.id === match.search.bild) : undefined;
    const picture = shared?.thumb_url ?? shared?.image_url ?? null;
    return { meta: [
    ogUrl('/galerie'),
    { title: 'Galerie · Oberthurgauer Wetter' },
    { name: 'description', content: 'Wetterfotos und Videos aus dem Oberthurgau, nach Jahren geordnet.' },
    { property: 'og:title', content: 'Galerie · Oberthurgauer Wetter' },
    { property: 'og:description', content: 'Wetterfotos und Videos aus dem Oberthurgau, nach Jahren geordnet.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: picture ? 'summary_large_image' : 'summary' },
    ...(picture ? [{ property: 'og:image', content: picture }, { name: 'twitter:image', content: picture }] : []),
  ], links: [canonicalLink('/galerie')] };
  },
  component: Page,
  errorComponent: PageError,
  notFoundComponent: () => <SiteMessage title="Galerie">Diese Seite gibt es nicht.</SiteMessage>,
});

function Page() {
  // Loader-Daten als Startwert: der Zwischenspeicher reist nicht mit in den Browser.
  const { data } = useQuery({ ...galleryQuery(), initialData: Route.useLoaderData() });
  return <GalleryView items={data} openId={Route.useSearch().bild} />;
}

function PageError({ error }: ErrorComponentProps) {
  console.error(error);
  return <SiteMessage title="Galerie">Diese Seite ist momentan nicht erreichbar. Bitte später nochmals versuchen.</SiteMessage>;
}
