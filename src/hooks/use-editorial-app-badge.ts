import { useEffect } from 'react';
import { editorialAppBadgeValue } from '@/lib/editorial-notice';

type BadgeNavigator = Navigator & { setAppBadge?: (count: number) => Promise<void>; clearAppBadge?: () => Promise<void> };

/** Visible apps clear the icon; only background data updates can set a new notice. */
export function useEditorialAppBadge(count: number | null) {
  useEffect(() => {
    const sync = () => {
      const value = editorialAppBadgeValue(count, document.visibilityState === 'visible');
      if (value === null) return;
      const nav = navigator as BadgeNavigator;
      void (value > 0 ? nav.setAppBadge?.(value) : nav.clearAppBadge?.())?.catch(() => undefined);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') sync();
    };
    sync();
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [count]);
}