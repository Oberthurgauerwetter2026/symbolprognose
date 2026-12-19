import { useEffect } from 'react';
import { hasStoredAdminLogin } from '@/components/admin/use-admin-session';

type BadgeNavigator = Navigator & { clearAppBadge?: () => Promise<void> };

/** Public warning badges clear on opening; editorial devices keep their private review count. */
export function useClearAppBadge() {
  useEffect(() => {
    const clear = () => {
      if (document.visibilityState !== 'visible' || hasStoredAdminLogin()) return;
      void (navigator as BadgeNavigator).clearAppBadge?.().catch(() => undefined);
    };
    clear();
    document.addEventListener('visibilitychange', clear);
    return () => document.removeEventListener('visibilitychange', clear);
  }, []);
}
