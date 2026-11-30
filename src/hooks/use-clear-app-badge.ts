import { useEffect } from 'react';

type BadgeNavigator = Navigator & { clearAppBadge?: () => Promise<void> };

/** Öffnet oder holt jemand die App nach vorn, gilt die Warnung als gesehen: Zahl am App-Symbol löschen. */
export function useClearAppBadge() {
  useEffect(() => {
    const clear = () => {
      if (document.visibilityState !== 'visible') return;
      void (navigator as BadgeNavigator).clearAppBadge?.().catch(() => undefined);
    };
    clear();
    document.addEventListener('visibilitychange', clear);
    return () => document.removeEventListener('visibilitychange', clear);
  }, []);
}
