import { createFileRoute } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { DashboardLayout } from '@/components/dashboard-layout';
import { WeatherReportArticle } from '@/components/weather-report-view';
import { weatherReportQuery } from '@/lib/weather-report.functions';
import { canonicalLink, ogUrl, logoShareMeta } from '@/lib/seo';

export const Route = createFileRoute('/wetterbericht')({
  staticData: { sitemap: true },
  loader: ({ context }) => context.queryClient.ensureQueryData(weatherReportQuery()),
  head: ({ loaderData }) => ({ meta: [
      ...logoShareMeta(),
    ogUrl('/wetterbericht'),
    { title: `${loaderData?.report?.title ?? 'Wetterbericht'} · Oberthurgauer Wetter` },
    { name: 'description', content: loaderData?.report?.forecast.slice(0, 155) ?? 'Der aktuelle Wetterbericht für den Oberthurgau und Bodensee.' },
    { property: 'og:title', content: `${loaderData?.report?.title ?? 'Wetterbericht'} · Oberthurgauer Wetter` },
    { property: 'og:description', content: loaderData?.report?.forecast.slice(0, 155) ?? 'Der aktuelle Wetterbericht für den Oberthurgau und Bodensee.' },
    { property: 'og:type', content: 'article' }, { name: 'twitter:card', content: 'summary_large_image' },
  ], links: [canonicalLink('/wetterbericht')] }),
  component: ReportPage,
});
function ReportPage() {
  const { data } = useSuspenseQuery(weatherReportQuery());
  return <DashboardLayout title="Wetterbericht" subtitle="Oberthurgauer Wetter">
    <article className="weather-dark mx-auto max-w-3xl rounded-lg border border-border bg-card px-5 py-2 text-card-foreground shadow-lg sm:px-8 sm:py-4">
      <WeatherReportArticle {...data} />
      <p className="border-t border-border pt-4 text-xs text-muted-foreground">Redaktion: Oberthurgauer Wetter</p>
    </article>
  </DashboardLayout>;
}