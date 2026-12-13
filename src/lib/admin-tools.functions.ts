import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { normalizeToolsLayout, TOOLS_LAYOUT_KEY, toolsLayoutSchema } from './admin-tools';
const credentials = z.object({ password: z.string().max(200) });
export const getToolsLayout = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => credentials.parse(input))
  .handler(async ({ data }) => {
    const { assertAdmin } = await import('./warnings.server');
    assertAdmin(data.password);
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { data: row, error } = await supabaseAdmin.from('site_content').select('content').eq('key', TOOLS_LAYOUT_KEY).maybeSingle();
    if (error) throw new Error('Die Werkzeug-Anordnung konnte nicht geladen werden.');
    return normalizeToolsLayout(row?.content);
  });
export const saveToolsLayout = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => credentials.extend({ layout: toolsLayoutSchema }).parse(input))
  .handler(async ({ data }) => {
    const { assertAdmin } = await import('./warnings.server');
    assertAdmin(data.password);
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { error } = await supabaseAdmin.from('site_content').upsert({ key: TOOLS_LAYOUT_KEY, content: data.layout, updated_at: new Date().toISOString() });
    if (error) throw new Error('Die Werkzeug-Anordnung konnte nicht gespeichert werden.');
    return data.layout;
  });
