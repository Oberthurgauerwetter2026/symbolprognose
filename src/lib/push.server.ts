/**
 * Web-Push-Versand (VAPID, Cloudflare-Worker-kompatibel).
 * Server-only.
 */

import { buildPushPayload, type PushSubscription } from "@block65/webcrypto-web-push";
import { adminClient, type WarningRow } from "@/lib/warnings.server";
import {
  formatRange,
  warningTitle,
  WP_WARN_URL,
  type HazardId,
  type WarnLevel,
} from "@/lib/warnings-config";
import { subscribedWarningRegion, warningPushUrl } from "@/lib/warning-push-link";

interface SubRow {
  endpoint: string;
  p256dh: string;
  auth: string;
  region_ids?: string[];
  min_level?: number | null;
  hazards?: string[] | null;
}

function vapid() {
  return {
    subject: process.env.VAPID_SUBJECT ?? "mailto:info@example.com",
    publicKey: process.env.VAPID_PUBLIC_KEY,
    privateKey: process.env.VAPID_PRIVATE_KEY,
  };
}

export async function sendPush(
  sub: SubRow,
  payload: { title: string; body: string; url: string; tag?: string; icon?: string; badge?: boolean },
  subscriptionTable: "push_subscriptions" | "admin_photo_push_subscriptions" = "push_subscriptions",
): Promise<boolean> {
  const keys = vapid();
  if (!keys.publicKey || !keys.privateKey) return false;
  const subscription: PushSubscription = {
    endpoint: sub.endpoint,
    expirationTime: null,
    keys: { auth: sub.auth, p256dh: sub.p256dh },
  };
  try {
    const init = await buildPushPayload({ data: payload, options: { ttl: 3600 } }, subscription, keys);
    const res = await fetch(sub.endpoint, init as unknown as RequestInit);
    if (res.status === 404 || res.status === 410) {
      const sb = await adminClient();
      await sb.from(subscriptionTable).delete().eq("endpoint", sub.endpoint);
      return false;
    }
    return res.ok;
  } catch {
    return false;
  }
}

type AdminPayload = { title: string; body: string; url: string; tag: string };

async function notifyAdminDevices(payload: AdminPayload): Promise<number> {
  const sb = await adminClient();
  const { data: devices, error } = await sb.from("admin_photo_push_subscriptions").select("endpoint, p256dh, auth");
  if (error) throw new Error("Admin notification device lookup failed");
  const results = await Promise.all((devices ?? []).map((device) => sendPush(device as SubRow, payload, "admin_photo_push_subscriptions")));
  return results.filter(Boolean).length;
}

/** Awaited by submission handling: an accepted photo must outlive notification failures. */
export async function notifyPhotoSubmission(photo: { id: string; author: string; place: string; note: string }): Promise<number> {
  const { photoPushPayload } = await import("@/lib/photo-push");
  return notifyAdminDevices(photoPushPayload(photo));
}

/** Same editor devices as reader photos; callers swallow failures because the entry is already saved. */
export async function notifyInboxEntry(kind: "contact" | "guestbook", entry: { id: string; name: string; subject?: string; message: string }): Promise<number> {
  const { inboxPushPayload } = await import("@/lib/photo-push");
  return notifyAdminDevices(inboxPushPayload(kind, entry));
}

/** Same editor devices; the caller swallows failures because the like is already saved. */
export async function notifyLike(kind: "gallery" | "ticker" | "article", entry: { id: string; text: string; count: number }): Promise<number> {
  const { likePushPayload } = await import("@/lib/photo-push");
  return notifyAdminDevices(likePushPayload(kind, entry));
}

/** Benachrichtigt alle Abos, die eine betroffene Gemeinde abonniert haben und Stufe wie Gefahr wünschen. */
export async function notifyWarning(warningId: string): Promise<number> {
  const sb = await adminClient();
  const { data: w } = await sb.from("warnings").select("*").eq("id", warningId).single();
  if (!w) return 0;
  const warning = w as unknown as WarningRow;
  // Testwarnungen erreichen nie ein Abo, egal von wo der Versand angestossen wird.
  if (warning.test) return 0;
  const { data: links } = await sb.from("warning_regions").select("region_id").eq("warning_id", warningId);
  const regionIds = ((links ?? []) as { region_id: string }[]).map((l) => l.region_id);
  if (!regionIds.length) return 0;

  const { data: subs } = await sb
    .from("push_subscriptions")
    .select("endpoint, p256dh, auth, region_ids, min_level, hazards")
    .overlaps("region_ids", regionIds);

  const { regionName } = await import("@/lib/warnings-config");
  const names = regionIds.map((id) => regionName(id));
  const list = names.length > 3 ? `${names.slice(0, 3).join(", ")} +${names.length - 3}` : names.join(", ");
  const period = formatRange(warning.valid_from, warning.valid_to);

  const level = Math.max(1, Math.min(3, warning.level)) as WarnLevel;
  const hazardId = warning.hazard as HazardId;

  // iOS zeigt unter dem Titel automatisch den App-Namen ("from …") an –
  // daher hier keinen Absender mehr anhängen. Das Emoji vor dem Titel ist
  // auch auf iOS sichtbar, wo das Symbolbild vom System ersetzt wird.
  const emoji: Record<string, string> = {
    gewitter: "⚡",
    regen: "💧",
    wind: "🎏",
    schnee: "❄️",
    glaette: "🛞",
    frost: "🌡️",
  };
  const levelDot: Record<WarnLevel, string> = { 1: "🟡", 2: "🟠", 3: "🔴" };
  const baseTitle = warning.title || warningTitle(hazardId, level);
  // Ortsangabe im Titel: bis zu zwei Gemeinden, danach gekürzt.
  const place =
    names.length === 0
      ? ""
      : names.length <= 2
        ? names.join(", ")
        : `${names.slice(0, 2).join(", ")} +${names.length - 2}`;
  const prefix = `${emoji[hazardId] ? `${emoji[hazardId]} ` : ""}${levelDot[level]} `;
  const title = `${prefix}${baseTitle}${place ? ` für ${place}` : ""}`;


  const { SITE_URL } = await import("@/lib/site-url");
  const known = ["gewitter", "regen", "schnee", "glaette", "wind", "frost"].includes(hazardId);
  const icon = known ? `${SITE_URL}/warn-icons/${hazardId}-${level}.png` : undefined;

  const body = `${warning.description} Betroffene Gemeinden: ${list}. Gültig: ${period}. Details: oberthurgauerwetter.ch`;

  // Persönliche Einstellungen: Mindeststufe und gewählte Gefahren (push-prefs.ts).
  const { wantsWarning } = await import("@/lib/push-prefs");
  let sent = 0;
  for (const s of (subs ?? []) as SubRow[]) {
    if (!wantsWarning(s, { level, hazard: hazardId })) continue;
    const ok = await sendPush(s, {
      title,
      body,
      url: warningPushUrl(WP_WARN_URL, warning.id, subscribedWarningRegion(s, regionIds)),
      tag: warning.id,
      ...(icon ? { icon } : {}),
      // Zahl am App-Symbol installierter Apps (push-sw.js); nur Warnungen setzen sie.
      badge: true,
    });
    if (ok) sent++;
  }

  return sent;
}
