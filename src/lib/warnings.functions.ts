import { createServerFn } from "@tanstack/react-start";

export interface WarningDTO {
  id: string;
  hazard: string;
  level: number;
  validFrom: string;
  validTo: string;
  title: string;
  description: string;
  impact: string;
  peakPhase: string | null;
  value: string | null;
  active: boolean;
  source: string;
  /** Vorinformation: wird schraffiert dargestellt, kein Push. */
  advisory: boolean;
  /** Testwarnung: nur auf der neuen Seite, nie in Einbettungen, kein Push. */
  test: boolean;
  regionIds: string[];
}

/** Öffentliche Liste aller aktiven Warnungen (für Karte und Widgets). */
export const listWarnings = createServerFn({ method: "GET" })
  .inputValidator((d: { includeTest?: boolean } | undefined) => ({ includeTest: d?.includeTest === true }))
  .handler(async ({ data }) => {
  const { readActiveWarnings } = await import("@/lib/warnings.server");
  const { toDTO } = await import("@/lib/warnings-dto.server");
  try {
    const rows = await readActiveWarnings(data.includeTest);
    return { warnings: rows.map(toDTO), updatedAt: new Date().toISOString() };
  } catch (err) {
    return {
      warnings: [] as WarningDTO[],
      updatedAt: new Date().toISOString(),
      warning: err instanceof Error ? err.message : "Warnungen nicht verfügbar",
    };
  }
  });

/** Admin: alle Warnungen inkl. inaktiver. */
export const adminListWarnings = createServerFn({ method: "POST" })
  .inputValidator((d: { password: string }) => d)
  .handler(async ({ data }) => {
    const { assertAdmin, readAllWarnings, deactivateExpired } = await import("@/lib/warnings.server");
    const { toDTO } = await import("@/lib/warnings-dto.server");
    assertAdmin(data.password);
    await deactivateExpired();
    const rows = await readAllWarnings();
    return { warnings: rows.map(toDTO) };
  });

export const checkAdminLogin = createServerFn({ method: "POST" })
  .inputValidator((d: { password: string }) => d)
  .handler(async ({ data }) => {
    const { checkAdminPassword } = await import("@/lib/warnings.server");
    return { ok: checkAdminPassword(data.password) };
  });

export interface SaveWarningInput {
  password: string;
  id?: string | null;
  hazard: string;
  level: number;
  validFrom: string;
  validTo: string;
  title: string;
  description: string;
  impact: string;
  peakPhase?: string | null;
  value?: string | null;
  regionIds: string[];
  active: boolean;
  advisory?: boolean;
  test?: boolean;
}

export const saveWarning = createServerFn({ method: "POST" })
  .inputValidator((d: SaveWarningInput) => d)
  .handler(async ({ data }) => {
    const { assertAdmin, adminClient, setWarningRegions } = await import("@/lib/warnings.server");
    assertAdmin(data.password);
    if (!data.regionIds.length) throw new Error("Mindestens eine Gemeinde auswählen");
    if (![1, 2, 3].includes(data.level)) throw new Error("Ungültige Warnstufe");
    const sb = await adminClient();

    const row = {
      hazard: data.hazard,
      level: data.level,
      valid_from: new Date(data.validFrom).toISOString(),
      valid_to: new Date(data.validTo).toISOString(),
      title: data.title.slice(0, 200),
      description: data.description.slice(0, 2000),
      impact: data.impact.slice(0, 2000),
      peak_phase: data.peakPhase ? data.peakPhase.slice(0, 500) : null,
      params: data.value ? { value: String(data.value).slice(0, 40) } : {},
      active: data.active,
      advisory: data.advisory ?? false,
      test: data.test ?? false,
      source: "manual",
    };

    let id = data.id ?? null;
    if (id) {
      const { error } = await sb.from("warnings").update(row).eq("id", id);
      if (error) throw new Error(error.message);
    } else {
      const { data: ins, error } = await sb.from("warnings").insert(row).select("id").single();
      if (error) throw new Error(error.message);
      id = (ins as { id: string }).id;
    }
    await setWarningRegions(id!, data.regionIds);

    // Vorinformationen und Testwarnungen lösen nie einen Push aus.
    if (data.active && !data.advisory && !data.test) {
      const { notifyWarning } = await import("@/lib/push.server");
      await notifyWarning(id!).catch(() => undefined);
    }
    return { id };
  });

export const setWarningActive = createServerFn({ method: "POST" })
  .inputValidator((d: { password: string; id: string; active: boolean }) => d)
  .handler(async ({ data }) => {
    const { assertAdmin, adminClient } = await import("@/lib/warnings.server");
    assertAdmin(data.password);
    const sb = await adminClient();
    const { error } = await sb.from("warnings").update({ active: data.active }).eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Vorinformation ein-/ausschalten. Beim Wechsel zur echten Warnung folgt ein Push. */
export const setWarningAdvisory = createServerFn({ method: "POST" })
  .inputValidator((d: { password: string; id: string; advisory: boolean }) => d)
  .handler(async ({ data }) => {
    const { assertAdmin, adminClient } = await import("@/lib/warnings.server");
    assertAdmin(data.password);
    const sb = await adminClient();
    const { data: row, error } = await sb
      .from("warnings")
      .update({ advisory: data.advisory })
      .eq("id", data.id)
      .select("id, active, test")
      .single();
    if (error) throw new Error(error.message);
    const saved = row as { active: boolean; test: boolean } | null;
    if (!data.advisory && saved?.active && !saved.test) {
      const { notifyWarning } = await import("@/lib/push.server");
      await notifyWarning(data.id).catch(() => undefined);
    }
    return { ok: true };
  });

/** Alle beendeten/abgelaufenen Warnungen endgültig löschen. */
export const deleteArchivedWarnings = createServerFn({ method: "POST" })
  .inputValidator((d: { password: string }) => d)
  .handler(async ({ data }) => {
    const { assertAdmin, adminClient } = await import("@/lib/warnings.server");
    assertAdmin(data.password);
    const sb = await adminClient();
    const nowIso = new Date().toISOString();
    const { data: rows, error } = await sb
      .from("warnings")
      .delete()
      .or(`active.eq.false,valid_to.lt.${nowIso}`)
      .select("id");
    if (error) throw new Error(error.message);
    return { deleted: (rows ?? []).length };
  });

export const deleteWarning = createServerFn({ method: "POST" })
  .inputValidator((d: { password: string; id: string }) => d)
  .handler(async ({ data }) => {
    const { assertAdmin, adminClient } = await import("@/lib/warnings.server");
    assertAdmin(data.password);
    const sb = await adminClient();
    const { error } = await sb.from("warnings").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/* ------------------------------ Web-Push ------------------------------ */

export const getPushPublicKey = createServerFn({ method: "GET" }).handler(async () => {
  return { publicKey: process.env.VAPID_PUBLIC_KEY ?? "" };
});

/** Prüft, ob der Aufrufer das geheime Abo-Schlüsselmaterial (auth) des Endpoints kennt. */
function validEndpoint(endpoint: unknown, auth: unknown): asserts endpoint is string {
  if (typeof endpoint !== "string" || !/^https:\/\//.test(endpoint) || endpoint.length > 1000) {
    throw new Error("Ungültiger Endpoint");
  }
  if (typeof auth !== "string" || auth.length < 8 || auth.length > 200) {
    throw new Error("Ungültiges Abo");
  }
}

export const savePushSubscription = createServerFn({ method: "POST" })
  .inputValidator(
    (d: { endpoint: string; p256dh: string; auth: string; regionIds: string[]; minLevel?: number; hazards?: string[] | null }) => d,
  )
  .handler(async ({ data }) => {
    validEndpoint(data.endpoint, data.auth);
    if (typeof data.p256dh !== "string" || !Array.isArray(data.regionIds)) {
      throw new Error("Ungültiges Abo");
    }
    // Stufe und Gefahren ändern sich nur, wenn sie mitgegeben werden (Startseiten-Kachel); die Warnkarte lässt sie stehen.
    const { subscriptionPrefs } = await import("@/lib/push-prefs");
    const prefs = subscriptionPrefs(data.minLevel, data.hazards);
    const { adminClient } = await import("@/lib/warnings.server");
    const sb = await adminClient();
    const { data: existing } = await sb
      .from("push_subscriptions")
      .select("auth")
      .eq("endpoint", data.endpoint)
      .maybeSingle();
    if (existing && existing.auth !== data.auth) throw new Error("Nicht berechtigt");
    const row = {
      endpoint: data.endpoint,
      p256dh: data.p256dh.slice(0, 400),
      auth: data.auth,
      region_ids: Array.from(new Set(data.regionIds.filter((x) => typeof x === "string"))).slice(0, 50),
    };
    const { error } = existing
      ? await sb
          .from("push_subscriptions")
          .update({ p256dh: row.p256dh, region_ids: row.region_ids, ...prefs })
          .eq("endpoint", data.endpoint)
          .eq("auth", data.auth)
      : await sb.from("push_subscriptions").insert({ ...row, ...prefs });
    if (error) throw new Error("Speichern fehlgeschlagen");
    return { ok: true };
  });

export const getPushSubscription = createServerFn({ method: "POST" })
  .inputValidator((d: { endpoint: string; auth: string }) => d)
  .handler(async ({ data }) => {
    validEndpoint(data.endpoint, data.auth);
    const { adminClient } = await import("@/lib/warnings.server");
    const sb = await adminClient();
    const { data: row, error } = await sb
      .from("push_subscriptions")
      .select("region_ids, updated_at, min_level, hazards")
      .eq("endpoint", data.endpoint)
      .eq("auth", data.auth)
      .maybeSingle();
    if (error) throw new Error("Abruf fehlgeschlagen");
    if (!row) return { found: false, regionIds: [] as string[], updatedAt: null as string | null, minLevel: 1 as 1 | 2 | 3, hazards: null as string[] | null };
    return {
      found: true,
      regionIds: (row.region_ids ?? []) as string[],
      updatedAt: row.updated_at as string | null,
      minLevel: (row.min_level === 2 || row.min_level === 3 ? row.min_level : 1) as 1 | 2 | 3,
      hazards: (Array.isArray(row.hazards) ? row.hazards : null) as string[] | null,
    };
  });

export const removePushSubscription = createServerFn({ method: "POST" })
  .inputValidator((d: { endpoint: string; auth: string }) => d)
  .handler(async ({ data }) => {
    validEndpoint(data.endpoint, data.auth);
    const { adminClient } = await import("@/lib/warnings.server");
    const sb = await adminClient();
    await sb
      .from("push_subscriptions")
      .delete()
      .eq("endpoint", data.endpoint)
      .eq("auth", data.auth);
    return { ok: true };
  });
