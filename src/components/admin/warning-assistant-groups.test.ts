import { describe, expect, it } from 'vitest';
import type { AssistSignal } from '@/lib/warning-assistant';
import { groupAssistantSignals } from './warning-assistant-groups';

const signal = (overrides: Partial<AssistSignal> = {}): AssistSignal => ({ hazard: 'wind', model: 'ICON-D2', place: 'Amriswil', level: 1, value: '75 km/h', from: 100, to: 200, evidence: '', ...overrides });
describe('warning assistant presentation groups', () => {
  it('bundles the same hazard once without losing any model or measurement', () => {
    const signals = [signal(), signal({ model: 'ICON-CH1' }), signal({ model: 'Live-Messung' }), signal({ hazard: 'regen' })];
    const groups = groupAssistantSignals(signals);
    expect(groups).toHaveLength(2);
    expect(groups.find(g => g.hazard === 'wind')?.signals).toHaveLength(3);
    expect(groups.flatMap(g => g.signals)).toEqual(expect.arrayContaining(signals));
    expect(groups.find(g => g.hazard === 'wind')?.models).toEqual(['ICON-D2', 'ICON-CH1', 'Live-Messung']);
  });
  it('uses the highest existing stage with its own place and period, not an invented combined event', () => {
    const strongest = signal({ level: 3, place: 'Romanshorn', from: 300, to: 400, value: '120 km/h' });
    const groups = groupAssistantSignals([signal(), strongest, signal({ hazard: 'glaette', level: null })]);
    expect(groups[0]?.representative).toBe(strongest);
    expect(groups[1]?.representative.level).toBeNull();
  });
  it('does not compare unlike accumulation windows or alter the source order', () => {
    const signals = [signal({ hazard: 'regen', value: '30 mm / 6 h' }), signal({ hazard: 'regen', value: '60 mm / 24 h', from: 200 })];
    expect(groupAssistantSignals(signals)[0]?.representative).toBe(signals[0]);
    expect(signals.map(s => s.value)).toEqual(['30 mm / 6 h', '60 mm / 24 h']);
    expect(groupAssistantSignals([])).toEqual([]);
  });
  it('shows the greatest comparable value at the highest stage and retains its own period', () => {
    const high = signal({ value: '99 km/h', from: 300, to: 400 });
    expect(groupAssistantSignals([signal(), high])[0]?.representative).toBe(high);
    const cold = signal({ hazard: 'frost', value: '-8 °C' });
    expect(groupAssistantSignals([signal({ hazard: 'frost', value: '-5 °C' }), cold])[0]?.representative).toBe(cold);
  });
});