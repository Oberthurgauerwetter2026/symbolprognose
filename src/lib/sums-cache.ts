/**
 * Keep only settled values across requests: every request runs its own load,
 * because the published runtime never settles a promise another request started.
 * Recent data is served at once while one request refreshes in its managed lifetime.
 */
export function createSumsCache<T>(ttl: number, maxAge: number, refreshGuard = 60_000) {
  let cached: { at: number; value: T } | undefined;
  let refreshStarted = Number.NEGATIVE_INFINITY;
  return async (load: () => Promise<T>, now: number, waitUntil?: (p: Promise<unknown>) => void): Promise<T> => {
    if (cached && now - cached.at < ttl) return cached.value;
    const run = () => load().then(value => {
      if (!cached || cached.at <= now) cached = { at: now, value };
      return value;
    });
    if (cached && now - cached.at < maxAge && waitUntil) {
      // Only a timestamp is shared, so parallel visitors do not all refresh.
      if (now - refreshStarted >= refreshGuard) {
        refreshStarted = now;
        waitUntil(run().catch(() => undefined));
      }
      return cached.value;
    }
    return run();
  };
}
