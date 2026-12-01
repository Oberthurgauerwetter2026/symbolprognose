import { createFileRoute } from "@tanstack/react-router";
import { getRouterInstance } from "@tanstack/react-start";
import { isSitemapRouteIncluded, sitemapPathForLocation, sitemapStaticPaths, sitemapXML, type SitemapEntry } from "@/lib/sitemap";
import { SITE_URL } from "@/lib/site-url";

export const Route = createFileRoute("/sitemap.xml")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: async () => {
        const router = await getRouterInstance();
        const entries: SitemapEntry[] = sitemapStaticPaths(router).map((path) => ({ path }));

        // Artikel aus der Redaktion; ein Lesefehler lässt die ganze Sitemap scheitern statt sie zu kürzen.
        const { readArticleSitemapRows } = await import("@/lib/site-content.server");
        const articleRoutes = [
          { kind: "news", routeId: "/news/$slug", to: "/news/$slug" },
          { kind: "wissen", routeId: "/wissenswertes/$slug", to: "/wissenswertes/$slug" },
        ] as const;
        for (const { kind, routeId, to } of articleRoutes) {
          if (!isSitemapRouteIncluded(router.routesById[routeId])) continue;
          for (const row of await readArticleSitemapRows(kind)) {
            const location = router.buildLocation({ to, params: { slug: row.slug }, search: () => ({}), hash: "" });
            const path = sitemapPathForLocation(router, location, routeId);
            if (path) entries.push({ path, lastmod: row.updated_at.slice(0, 10) });
          }
        }

        if (entries.length === 0) {
          return new Response(
            'No pages are included in this sitemap. Check route decisions and ancestor exclusions. Setting "exclude-subtree" on the root excludes the entire site.',
            { status: 404, headers: { "Cache-Control": "no-store" } },
          );
        }
        return new Response(sitemapXML(SITE_URL, entries), {
          headers: { "Content-Type": "application/xml", "Cache-Control": "public, max-age=3600" },
        });
      },
    },
  },
});
