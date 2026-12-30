import type { AssistSignal } from '@/lib/warning-assistant';

/** Presentation only: retain every original finding and its own place/time window. */
export function groupAssistantSignals(signals: readonly AssistSignal[]) {
  const groups = new Map<AssistSignal['hazard'], AssistSignal[]>();
  for (const signal of signals) {
    const members = groups.get(signal.hazard) ?? [];
    members.push(signal);
    groups.set(signal.hazard, members);
  }
  return [...groups.entries()].map(([hazard, members]) => {
    const ordered = [...members].sort((a, b) => (b.level ?? 0) - (a.level ?? 0) || a.from - b.from);
    let representative = ordered[0]!;
    // Compare amounts only with the same unit/window, never 6-hour and 24-hour totals.
    const suffix = representative.value.replace(/^[+-]?\d+(?:[.,]\d+)?\s*/, '');
    for (const candidate of ordered) {
      if (candidate.level !== representative.level || candidate.value.replace(/^[+-]?\d+(?:[.,]\d+)?\s*/, '') !== suffix) continue;
      const value = Number.parseFloat(candidate.value.replace(',', '.'));
      const previous = Number.parseFloat(representative.value.replace(',', '.'));
      if (hazard === 'frost' ? value < previous : value > previous) representative = candidate;
    }
    return { hazard, representative, signals: ordered, models: [...new Set(members.map(s => s.model))] };
  }).sort((a, b) => (b.representative.level ?? 0) - (a.representative.level ?? 0) || a.representative.from - b.representative.from);
}