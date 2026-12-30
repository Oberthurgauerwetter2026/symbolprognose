/** Zwischenspeicher der SnowCast-Modelldaten auf dem Gerät (rein, getestet in snowcast-cache.test.ts). */

export type CacheStore = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;
export type CacheRule = {
  /** Namensraum der Einträge im Speicher. */
  prefix: string;
  /** So lange wird ohne neue Abfrage aus dem Speicher gelesen. */
  freshMs: number;
  /** So alt darf ein Eintrag sein, wenn die Abfrage scheitert. */
  staleMs: number;
  /** Höchstzahl Einträge dieses Namensraums; die ältesten fallen weg. */
  max: number;
  /** Platzdeckel dieses Namensraums in Zeichen, damit andere Speicherungen (z. B. Berichtsentwurf) Raum behalten. */
  maxChars?: number;
};

/** Modellstunden: 45 min ohne neue Abfrage, bei gesperrter Abfrage bis 6 h alt. */
export const SECTION_CACHE: CacheRule = { prefix: "snowcast-data-d2-v2:", freshMs: 45 * 60_000, staleMs: 6 * 3_600_000, max: 3 };
/** Das Gelände ändert sich nicht. */
export const TERRAIN_CACHE: CacheRule = { prefix: "snowcast-terrain-v1:", freshMs: 30 * 86_400_000, staleMs: 365 * 86_400_000, max: 8 };

type Entry<T> = { at: number; data: T };

function entries(store: CacheStore, prefix: string): { key: string; at: number }[] {
  const out: { key: string; at: number }[] = [];
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (!key?.startsWith(prefix)) continue;
    let at = 0;
    try { at = Number((JSON.parse(store.getItem(key) ?? "null") as Entry<unknown> | null)?.at) || 0; } catch { /* defekt: gilt als ältester */ }
    out.push({ key, at });
  }
  return out.sort((a, b) => a.at - b.at);
}

export function readCached<T>(store: CacheStore, rule: CacheRule, key: string, now: number, maxAgeMs: number): T | null {
  try {
    const e = JSON.parse(store.getItem(rule.prefix + key) ?? "null") as Entry<T> | null;
    if (!e || typeof e.at !== "number" || e.data == null) return null;
    const age = now - e.at;
    return age >= 0 && age <= maxAgeMs ? e.data : null;
  } catch { return null; }
}

export function writeCached<T>(store: CacheStore, rule: CacheRule, key: string, data: T, now: number): void {
  const text = JSON.stringify({ at: now, data } satisfies Entry<T>);
  try {
    const others = entries(store, rule.prefix).filter((e) => e.key !== rule.prefix + key);
    for (const e of others.slice(0, Math.max(0, others.length - (rule.max - 1)))) store.removeItem(e.key);
    const rest = others.slice(Math.max(0, others.length - (rule.max - 1)));
    if (rule.maxChars) {
      const size = (k: string) => store.getItem(k)?.length ?? 0;
      let used = rest.reduce((sum, e) => sum + size(e.key), text.length);
      while (used > rule.maxChars && rest.length) { const oldest = rest.shift()!; used -= size(oldest.key); store.removeItem(oldest.key); }
    }
    // Ist der Speicher voll, weichen ältere Einträge; reicht das nicht, bleibt es bei der direkten Abfrage.
    for (;;) {
      try { store.setItem(rule.prefix + key, text); return; }
      catch { const oldest = rest.shift(); if (!oldest) return; store.removeItem(oldest.key); }
    }
  } catch { /* Speicher nicht benutzbar: der Zwischenspeicher ist freiwillig */ }
}

/**
 * Liest zuerst vom Gerät; nur ohne frischen Eintrag wird geladen. Scheitert das Laden
 * (z. B. Abfragelimit), gilt ein noch nicht zu alter Eintrag weiter.
 */
export async function cachedLoad<T>(store: CacheStore | null, rule: CacheRule, key: string, load: () => Promise<T>, now: () => number = Date.now): Promise<T> {
  if (!store) return load();
  const fresh = readCached<T>(store, rule, key, now(), rule.freshMs);
  if (fresh) return fresh;
  try {
    const data = await load();
    writeCached(store, rule, key, data, now());
    return data;
  } catch (err) {
    const old = readCached<T>(store, rule, key, now(), rule.staleMs);
    if (old) return old;
    throw err;
  }
}

/** Gerätespeicher, falls benutzbar (privater Modus und gesperrte Speicher liefern null). */
export function deviceStore(): CacheStore | null {
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
}
