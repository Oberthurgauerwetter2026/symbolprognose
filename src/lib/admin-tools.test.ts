import { describe, expect, it } from 'vitest';
import { defaultToolsLayout, moveTool, normalizeToolsLayout, TOOL_GROUPS, TOOL_IDS, toolsLayoutSchema } from './admin-tools';
describe('Werkzeug-Anordnung', () => {
  it('enthält jedes Werkzeug genau einmal in Themen', () => {
    expect(TOOL_GROUPS.flatMap(group => defaultToolsLayout()[group]).sort()).toEqual([...TOOL_IDS].sort());
  });
  it('verschiebt innerhalb einer Gruppe und stoppt am Rand', () => {
    const layout = defaultToolsLayout();
    expect(moveTool(layout, 'mascot', 'design', -1).design).toEqual(['mascot', 'layout']);
    expect(moveTool(layout, 'layout', 'design', -1)).toBe(layout);
  });
  it('verschiebt zwischen Gruppen ohne Verlust oder Duplikat', () => {
    const layout = moveTool(defaultToolsLayout(), 'atmosphere', 'design');
    expect(layout.design.at(-1)).toBe('atmosphere');
    expect(layout.analysis).not.toContain('atmosphere');
    expect(toolsLayoutSchema.safeParse(layout).success).toBe(true);
  });
  it('erhält gespeicherte Reihenfolgen und verwirft unvollständige/duplizierte Anordnungen', () => {
    const layout = moveTool(defaultToolsLayout(), 'atmosphere', 'design');
    expect(normalizeToolsLayout(layout)).toEqual(layout);
    expect(normalizeToolsLayout({ ...layout, design: ['layout', 'layout'] })).toEqual(defaultToolsLayout());
    expect(normalizeToolsLayout(null)).toEqual(defaultToolsLayout());
  });
});
