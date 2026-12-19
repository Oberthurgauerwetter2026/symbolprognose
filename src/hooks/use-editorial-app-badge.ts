import { useEffect } from 'react';

type BadgeNavigator = Navigator & { setAppBadge?: (count: number) => Promise<void>; clearAppBadge?: () => Promise<void> };

/** null retains the last confirmed count while the private assessment is pending. */
export function useEditorialAppBadge(count: number | null) {
  useEffect(() => {
    if (count === null) return;
    const sync = () => {
      if (document.visibilityState !== 'visible') return;
      const nav = navigator as BadgeNavigator;
      void (count > 0 ? nav.setAppBadge?.(count) : nav.clearAppBadge?.())?.catch(() => undefined);
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, [count]);
}