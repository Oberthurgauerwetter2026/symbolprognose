import { useEffect } from 'react';

type BadgeNavigator = Navigator & { clearAppBadge?: () => Promise<void> };

/** Opening or returning to the app clears the icon count, including editorial notices. */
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
