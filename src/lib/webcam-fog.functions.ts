import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';

export const getWebcamFog = createServerFn({ method: 'GET' }).handler(async () => {
  try { const { readFogObservations } = await import('./webcam-fog.server'); return await readFogObservations(); }
  catch { return []; }
});

export const getFogRunner = createServerFn({ method: 'POST' }).inputValidator((input: unknown) => z.object({ password: z.string().max(200) }).parse(input)).handler(async ({ data }) => {
  const { assertAdmin } = await import('./warnings.server'); assertAdmin(data.password);
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const result = await supabaseAdmin.from('webcam_fog_runner').select('paused,last_error,last_run').eq('id', true).single();
  if (result.error) throw new Error('Nebelcheck nicht verfügbar');
  return result.data;
});

export const resumeFogRunner = createServerFn({ method: 'POST' }).inputValidator((input: unknown) => z.object({ password: z.string().max(200) }).parse(input)).handler(async ({ data }) => {
  const { assertAdmin } = await import('./warnings.server'); assertAdmin(data.password);
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const result = await supabaseAdmin.from('webcam_fog_runner').update({ paused: false, last_error: null }).eq('id', true);
  if (result.error) throw new Error('Nebelcheck konnte nicht fortgesetzt werden');
  return { ok: true };
});