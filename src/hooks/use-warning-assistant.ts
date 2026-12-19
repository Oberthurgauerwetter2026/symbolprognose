import { useServerFn } from '@tanstack/react-start';
import { useQuery } from '@tanstack/react-query';
import { getWarningContext } from '@/lib/warning-assistant.functions';
import { readAssistantModels } from '@/lib/warning-assistant-models';
import { assessWarnings } from '@/lib/warning-assistant';

/** Shared private assessment; never request editorial data without a verified session. */
export function useWarningAssistant(password: string | null) {
  const read = useServerFn(getWarningContext);
  return useQuery({ queryKey: ['admin', 'warning-assistant', password], enabled: !!password,
    staleTime: 5 * 60_000, gcTime: 10 * 60_000, refetchInterval: 10 * 60_000, retry: false,
    queryFn: async ({ signal }) => {
      if (!password) throw new Error('Redaktionsanmeldung erforderlich');
      const context = await read({ data: { password } });
      const forecast = await readAssistantModels(context.places, signal);
      // Preserve station identities when a model fails, for independent live assessment.
      const identity = context.places.map(place => ({ model: '', place, hours: [] }));
      return { signals: assessWarnings([...forecast.models, ...identity], context.readings, context.fog, Date.now(), context.soil),
        errors: [...context.errors, ...forecast.errors], coverage: forecast.coverage, checkedAt: Date.now() };
    },
  });
}