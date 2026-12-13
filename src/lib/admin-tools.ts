import { z } from 'zod';

export const TOOLS_LAYOUT_KEY = 'admin-tools-layout';
export const TOOL_IDS = ['layout', 'mascot', 'stations', 'rain', 'rankings', 'fronts', 'atmosphere', 'visits', 'pipeline', 'errors', 'models', 'mosmix'] as const;
export type ToolId = typeof TOOL_IDS[number];
export const TOOL_NAMES: Record<ToolId, string> = { layout: 'Kacheln & Navigation', mascot: 'Maskottchen & Logo', stations: 'Stationen', rain: 'Regenkorrektur', rankings: 'Ranglisten', fronts: 'Frontenanalyse', atmosphere: 'Atmosphärenanalyse', visits: 'Besucherstatistik', pipeline: 'Datenläufe', errors: 'Fehlermeldungen', models: 'Wettermodelle', mosmix: 'MOSMIX-Stationen' };
export const TOOL_GROUPS = ['design', 'stations', 'analysis', 'operations'] as const;
export type ToolGroup = typeof TOOL_GROUPS[number];
export const GROUP_NAMES: Record<ToolGroup, string> = { design: 'Gestaltung', stations: 'Stationen & Messwerte', analysis: 'Analysen', operations: 'Betrieb & Kontrolle' };
export type ToolsLayout = Record<ToolGroup, ToolId[]>;
export const defaultToolsLayout = (): ToolsLayout => ({ design: ['layout', 'mascot'], stations: ['stations', 'rain'], analysis: ['rankings', 'fronts', 'atmosphere', 'models', 'mosmix'], operations: ['visits', 'pipeline', 'errors'] });
export const toolsLayoutSchema = z.object({ design: z.array(z.enum(TOOL_IDS)), stations: z.array(z.enum(TOOL_IDS)), analysis: z.array(z.enum(TOOL_IDS)), operations: z.array(z.enum(TOOL_IDS)) }).refine(layout => {
  const ids = TOOL_GROUPS.flatMap(group => layout[group]);
  return ids.length === TOOL_IDS.length && new Set(ids).size === TOOL_IDS.length;
}, 'Jedes Werkzeug muss genau einmal vorkommen.');
export function normalizeToolsLayout(input: unknown): ToolsLayout {
  const parsed = toolsLayoutSchema.safeParse(input);
  return parsed.success ? parsed.data : defaultToolsLayout();
}
export function moveTool(layout: ToolsLayout, id: ToolId, target: ToolGroup, delta?: -1 | 1): ToolsLayout {
  const source = TOOL_GROUPS.find(group => layout[group].includes(id));
  if (!source) return layout;
  if (delta !== undefined) {
    const index = layout[source].indexOf(id), next = index + delta;
    if (next < 0 || next >= layout[source].length) return layout;
    const list = [...layout[source]];
    list.splice(index, 1); list.splice(next, 0, id);
    return { ...layout, [source]: list };
  }
  if (source === target) return layout;
  return { ...layout, [source]: layout[source].filter(tool => tool !== id), [target]: [...layout[target], id] };
}
