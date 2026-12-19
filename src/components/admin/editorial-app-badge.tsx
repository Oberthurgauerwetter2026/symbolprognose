import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { getAdminInbox } from '@/lib/site-content.functions';
import { inboxBadges } from '@/lib/site-content';
import { editorialBadgeCount } from '@/lib/editorial-notice';
import { useEditorialAppBadge } from '@/hooks/use-editorial-app-badge';
import { useWarningAssistant } from '@/hooks/use-warning-assistant';
import { hasStoredAdminLogin, useAdminSession } from './use-admin-session';

/** No visible UI: only the installed app's icon, after editorial credentials are checked. */
export default function EditorialAppBadge() {
  const { password, checking } = useAdminSession();
  const read = useServerFn(getAdminInbox);
  const inbox = useQuery({ queryKey: ['admin', 'inbox'], enabled: !!password,
    queryFn: () => {
      if (!password) throw new Error('Redaktionsanmeldung erforderlich');
      return read({ data: { password } });
    }, refetchInterval: 60_000, refetchOnWindowFocus: true });
  const assistant = useWarningAssistant(password);
  const count = password ? editorialBadgeCount(inbox.data ? inboxBadges(inbox.data).total : undefined, assistant.data) : null;
  useEditorialAppBadge(count);
  useEffect(() => {
    if (checking || password || hasStoredAdminLogin()) return;
    void (navigator as Navigator & { clearAppBadge?: () => Promise<void> }).clearAppBadge?.().catch(() => undefined);
  }, [checking, password]);
  return null;
}