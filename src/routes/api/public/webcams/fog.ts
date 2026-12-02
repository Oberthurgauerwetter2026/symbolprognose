import { createFileRoute } from '@tanstack/react-router';
import { authenticateCronRequest } from '@/integrations/supabase/cron-auth';

export const Route = createFileRoute('/api/public/webcams/fog')({
  staticData: { sitemap: false },
  server: { handlers: { POST: async ({ request }) => {
    const denied = await authenticateCronRequest(request); if (denied) return denied;
    const raw = await request.json().catch(() => null);
    if (!raw || typeof raw !== 'object' || Object.keys(raw).length) return Response.json({ ok: false }, { status: 400 });
    const { runFogCheck } = await import('@/lib/webcam-fog.server');
    try {
      const { useRequest } = await import('nitro/context');
      const current = useRequest();
      if (current.waitUntil) {
        current.waitUntil(runFogCheck().catch(() => { console.error('[webcam-fog] background failure'); }));
        return Response.json({ accepted: true });
      }
    } catch { /* A runtime without managed lifetime awaits the check. */ }
    return Response.json(await runFogCheck());
  } } },
});