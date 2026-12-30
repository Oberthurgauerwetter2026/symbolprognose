type TimedWarning = { validFrom: string; level: number };

/** Earliest start first, including warnings already in force; never mutate query data. */
export function chronologicalWarnings<T extends TimedWarning>(warnings: readonly T[]): T[] {
  const start = (warning: T) => {
    const time = Date.parse(warning.validFrom);
    return Number.isFinite(time) ? time : Infinity;
  };
  return [...warnings].sort((a, b) => {
    const aStart = start(a);
    const bStart = start(b);
    return (aStart === bStart ? 0 : aStart - bStart) || b.level - a.level;
  });
}