import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect } from "react";
import { trackInputModality } from "@/lib/keyboard-nav";

import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  useRouterState,
  Scripts,
} from "@tanstack/react-router";

import appCss from "../styles.css?url";
import { AppErrorBoundary } from "@/components/app-error-boundary";
import { installClientErrorReporter } from "@/lib/client-error-reporter";
import { countPageView } from "@/lib/visit-counter";
import { Toaster } from "@/components/ui/sonner";
import { siteJsonLd } from "@/lib/seo";
import { EditorialBadgeGate } from "@/components/editorial-badge-gate";


function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Seite nicht gefunden</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Diese Seite gibt es nicht oder sie wurde verschoben.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Zur Startseite
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: import("@tanstack/react-router").ErrorComponentProps) {
  console.error(error);
  const router = useRouter();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Die Seite konnte nicht geladen werden
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Da ist etwas schiefgelaufen. Versuch es noch einmal oder geh zurück zur Startseite.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Erneut versuchen
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Zur Startseite
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Oberthurgauer Wetter · Warnungen, Prognosen, Radar & Satellit" },
      { name: "description", content: "Wetter für den Oberthurgau und den Bodensee: Wetterwarnungen, Regions- und Lokalprognose, Wind, Radar und Satellitenbilder." },
      { name: "author", content: "Oberthurgauer Wetter" },
      { name: "theme-color", content: "#2561a1" },
      { property: "og:title", content: "Oberthurgauer Wetter · Warnungen, Prognosen, Radar & Satellit" },
      { property: "og:description", content: "Wetterboard für den Oberthurgau: Warnkarte, Regions- und Lokalprognose, Wind, Radar und Satellit." },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "Oberthurgauer Wetter" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:site", content: "@OberthurgauWetter" },
      { name: "twitter:title", content: "Oberthurgauer Wetter · Warnungen, Prognosen, Radar & Satellit" },
      { name: "twitter:description", content: "Wetterboard für den Oberthurgau: Warnkarte, Regions- und Lokalprognose, Wind, Radar und Satellit." },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      {
        rel: "icon",
        type: "image/png",
        href: "/favicon-weather.png",
      },
      {
        rel: "apple-touch-icon",
        href: "/icon-192.png",
      },
      // Manifest wird pro Route gesetzt (src/lib/pwa-links.ts),
      // damit /warnkarte ein eigenes Manifest ausliefert.

    ],
    // Website und Herausgeber für Suchmaschinen; Seitenadressen (canonical, og:url) setzt jede Seite selbst.
    scripts: [{ type: "application/ld+json", children: siteJsonLd() }],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});


function RootShell({ children }: { children: React.ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isEmbed = pathname.startsWith("/embed") || pathname.startsWith("/vorschau");
  return (
    <html lang="de-CH" className={isEmbed ? "embed" : undefined} suppressHydrationWarning>

      <head>
        <HeadContent />
      </head>
      <body>
        <script
          dangerouslySetInnerHTML={{
            __html:
              // Redaktion vor dem ersten Bild dunkel schalten (Schlüssel wie use-admin-theme.ts), sonst blitzt sie hell auf.
              "try{if(location.pathname.indexOf('/admin')===0&&localStorage.getItem('owt-admin-theme')!=='light')document.documentElement.classList.add('admin-dark')}catch(e){}" +
              "try{localStorage.removeItem('wx-rq-cache-v1');sessionStorage.removeItem('wx-rq-cache-v1')}catch(e){}" +
              // Nach einem neuen Deploy fehlen alte Datei-Teile (CSS/JS). Statt
              // weisser Seite einmalig neu laden; Sperre verhindert Endlosschleife.
              ";window.addEventListener('vite:preloadError',function(e){try{var k='wx-reload-at',t=+sessionStorage.getItem(k)||0;if(Date.now()-t>30000){sessionStorage.setItem(k,String(Date.now()));e.preventDefault();location.reload();}}catch(_){location.reload();}});",
          }}
        />
        {children}
        <Scripts />
      </body>
    </html>
  );
}



function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  // Clear any old persisted query cache from previous PersistQueryClient setup
  // that could trigger AwaitInner/React.use() hook errors on hydration.
  useEffect(() => {
    try {
      window.localStorage.removeItem("wx-rq-cache-v1");
    } catch {
      // ignore
    }
  }, []);

  // Unbehandelte Fehler protokollieren, damit Abstürze nachvollziehbar sind.
  useEffect(() => installClientErrorReporter(), []);
  useEffect(() => trackInputModality(), []);

  // Besuche pro Tag für die Redaktion zählen (ohne Redaktion und Einbettungen).
  const visitPath = useRouterState({ select: (s) => s.location.pathname });
  useEffect(() => countPageView(visitPath), [visitPath]);

  return (
    <QueryClientProvider client={queryClient}>
      <AppErrorBoundary label="Die Seite" height={320}>
        <Outlet />
        {!visitPath.startsWith('/admin') && !visitPath.startsWith('/embed') && !visitPath.startsWith('/vorschau') && visitPath !== '/tagesprognose-post-obt' && <EditorialBadgeGate key={visitPath} />}
        <Toaster />
      </AppErrorBoundary>
    </QueryClientProvider>
  );
}



