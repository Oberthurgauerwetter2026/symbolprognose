import { useRef, type ReactNode } from 'react';
import { useMobileProductFit } from '@/hooks/use-mobile-product-fit';
import { useDesktopMapFit } from '@/hooks/use-desktop-map-fit';
import { useClearAppBadge } from '@/hooks/use-clear-app-badge';
import { ClientOnly, Link, useRouter, useRouterState } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { PullToRefresh } from '@/components/pull-to-refresh';
import { hasHomeAnchor, homeReturnSearch, runHomeReturn } from '@/lib/home-return';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HeaderWarningButton } from '@/components/warnings/header-warning-button';
import { HeaderNav } from '@/components/site/header-nav';
import { BrandLogo } from '@/components/site/brand-logo';
import { ScrollTopButton } from '@/components/site/scroll-top-button';
import { ShareButton } from '@/components/share-button';
import { weatherMapSharePath } from '@/lib/weather-map-share';

export function PublicWeatherLayout({ title, home = false, showNavigation = true, wide = false, mobileFit = false, titleContainerClassName, headerAction, onRefresh, children }: { title?: string; home?: boolean; showNavigation?: boolean; wide?: boolean; mobileFit?: boolean; titleContainerClassName?: string; headerAction?: ReactNode; onRefresh?: () => void; children: ReactNode }) {
  const mainRef = useRef<HTMLElement>(null);
  useMobileProductFit(mainRef, mobileFit);
  useDesktopMapFit(mainRef, wide && !home);
  useClearAppBadge();
  const router = useRouter();
  const queryClient = useQueryClient();
  const sharePath = useRouterState({ select: state => weatherMapSharePath(state.location.pathname, state.location.searchStr) });
  const shareButton = !home && sharePath && title
    ? <ShareButton path={sharePath} title={title} copiedMessage="Link zur Kartenansicht kopiert" className="size-11 rounded-full border border-border bg-transparent text-foreground hover:bg-foreground/15 hover:text-foreground" />
    : null;
  return <div className="weather-blue weather-page min-h-svh bg-background">
    <a href="#inhalt" className="skip-link" onClick={(event) => { event.preventDefault(); mainRef.current?.focus(); }}>Zum Inhalt springen</a>
    {home && <PullToRefresh onRefresh={() => {
      onRefresh?.();
      return Promise.all([router.invalidate(), queryClient.invalidateQueries()]);
    }} />}
    <header className="morph-header weather-header relative z-[600]">
      <div className={`mx-auto flex min-h-16 max-w-6xl items-center gap-3 px-4 py-2 sm:px-8${home ? ' lg:max-w-7xl' : wide ? ' weather-wide-header' : ''}`}>
        {home ? <><BrandLogo fixed={!showNavigation} className="h-12 w-12 shrink-0 object-contain sm:h-16 sm:w-16" /><div className="min-w-0"><p className="weather-brand-title break-words font-sans text-base font-semibold leading-tight sm:text-xl lg:font-display">Oberthurgauer Wetter</p><p className="mt-1 text-xs font-medium text-brand-gold sm:text-sm">Dein Wetter. Ganz nah.</p></div>{showNavigation && <div className="hidden lg:ml-6 lg:block"><HeaderNav /></div>}</> : <>
          <div className="min-w-0 flex-1 lg:hidden"><p className="text-[11px] font-medium text-muted-foreground">Oberthurgauer Wetter</p><h1 className="break-words font-display text-base font-semibold leading-tight sm:text-lg">{title}</h1></div>
          <Button asChild variant="ghost" className="hidden h-auto min-w-0 justify-start gap-3 rounded-none p-0 text-foreground hover:bg-transparent hover:text-foreground lg:flex" ><Link to="/" search={homeReturnSearch()} viewTransition={false} resetScroll={!hasHomeAnchor()} aria-label="Oberthurgauer Wetter – zur Startseite">
            <BrandLogo className="size-16 shrink-0 object-contain" />
            <span className="min-w-0 text-left"><span className="block font-display text-xl font-semibold leading-tight">Oberthurgauer Wetter</span><span className="mt-1 block text-sm font-medium text-brand-gold">Dein Wetter. Ganz nah.</span></span>
          </Link></Button>
          {showNavigation && <div className="hidden lg:ml-6 lg:block"><HeaderNav /></div>}
          <div className="ml-auto hidden shrink-0 items-center gap-2 lg:flex"><ClientOnly fallback={null}><HeaderWarningButton /></ClientOnly>{shareButton}</div>
          {(headerAction || shareButton) && <div className="flex shrink-0 items-center gap-2 lg:hidden">{headerAction}{shareButton}</div>}
          <Button asChild variant="ghost" size="icon" className="size-11 shrink-0 rounded-full border border-border text-foreground hover:bg-foreground/15 hover:text-foreground"><Link to="/" search={homeReturnSearch()} viewTransition={false} resetScroll={!hasHomeAnchor()} onClick={event => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            // Eigener Übergang statt des Router-Übergangs: aufgenommen wird erst die fertig positionierte Übersicht.
            event.preventDefault();
            const resetScroll = !hasHomeAnchor();
            runHomeReturn(() => router.navigate({ to: '/', search: homeReturnSearch(), viewTransition: false, resetScroll }));
          }} aria-label="Schliessen und zur Wetterübersicht" title="Schliessen"><X className="size-6" /></Link></Button>
        </>}
        {home && headerAction && <div className="ml-auto shrink-0">{headerAction}</div>}
      </div>
    </header>
    <main ref={mainRef} id="inhalt" tabIndex={-1} className={`weather-main min-w-0 overflow-x-clip${home ? '' : ' weather-detail morph-card min-h-[calc(100svh-4rem)]'}${wide ? ' weather-wide' : ''}${mobileFit ? ' weather-mobile-product' : ''}`}>
      {!home && title && <div data-weather-title className={`mx-auto hidden pt-6 lg:block ${titleContainerClassName ?? (wide ? 'weather-wide-header px-4' : 'max-w-6xl px-8')}`}><h1 className="break-words font-display text-2xl font-semibold leading-tight">{title}</h1></div>}
      {children}
    </main>
    {showNavigation && !home && <ScrollTopButton />}
  </div>;
}
