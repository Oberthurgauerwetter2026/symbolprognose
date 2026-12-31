import { z } from 'zod';

/** Mitteilung (Pop-up) der Startseite: site_content-Schlüssel und Merker im Browser. */
export const ANNOUNCEMENT_KEY = 'mitteilung';
export const ANNOUNCEMENT_SEEN_KEY = 'owt-mitteilung-gesehen';

const instant = z.union([z.literal(''), z.string().datetime()]);
export const announcementSchema = z.object({
  active: z.boolean(),
  title: z.string().trim().max(120, 'Titel ist zu lang'),
  body: z.string().trim().max(1500, 'Text ist zu lang'),
  /** Beginn und Ende als UTC-Zeitpunkt; leer = ohne Grenze. */
  from: instant,
  until: instant,
  share: z.boolean(),
  installation: z.boolean().default(false),
  warningInfo: z.boolean().default(false),
  confetti: z.boolean().default(false),
}).refine(a => !a.active || a.title !== '' || a.body !== '' || a.installation || a.warningInfo, 'Titel oder Text fehlt')
  .refine(a => !a.from || !a.until || Date.parse(a.until) > Date.parse(a.from), 'Das Ende muss nach dem Beginn liegen');
export type Announcement = z.infer<typeof announcementSchema>;

export const EMPTY_ANNOUNCEMENT: Announcement = { active: false, title: '', body: '', from: '', until: '', share: true, installation: false, warningInfo: false, confetti: false };

export const NEW_YEAR_TITLE = 'Frohes neues Jahr!';
export const NEW_YEAR_BODY = 'Wir wünschen dir und deinen Liebsten ein gesundes, glückliches und friedliches neues Jahr!\n\nDanke für dein Vertrauen in Oberthurgauer Wetter. Wir freuen uns auf ein weiteres Jahr mit dir.';

/** Veränderbare Neujahrsvorlage; Zeitraum, Freigabe und übrige Einstellungen bleiben erhalten. */
export function newYearAnnouncement(current: Announcement): Announcement {
  return { ...current, title: NEW_YEAR_TITLE, body: NEW_YEAR_BODY, confetti: true };
}

export const INSTALLATION_TITLE = 'App auf dem Smartphone installieren';
export const INSTALLATION_BODY = 'iPhone (Safari): Auf das Teilen-Symbol (Viereck mit Pfeil) tippen und «Zum Home-Bildschirm» wählen.\n\nAndroid (Chrome): Über die drei Punkte «App installieren» oder «Zum Startbildschirm hinzufügen» wählen.\n\nDanach öffnest du das Wetter direkt über das App-Symbol.';

export const WARNING_INFO_TITLE = 'Wetterwarnungen auf deinem Smartphone';
export const WARNING_INFO_BODY = 'In der Warnkarte kannst du Wetterwarnungen für deine Gemeinde abonnieren und Warnstufe sowie Gefahren auswählen. Tippe dafür auf die Glocke oder auf deine Gemeinde.\n\nAuf Android kannst du die Warnungen direkt in einem unterstützten Browser aktivieren. Auf dem iPhone oder iPad brauchst du iOS/iPadOS 16.4 oder neuer: Füge die Seite zum Home-Bildschirm hinzu und öffne sie von dort.\n\nDie Warnungsanmeldung erkennt dein Betriebssystem und deinen Browser automatisch und zeigt dir den passenden Hinweis. Benachrichtigungen werden erst mit deiner Zustimmung aktiviert.';

/** Warnungshinweis bleibt unabhängig von eigenem Text und Installationszusatz. */
export function warningInfoAnnouncement(current: Announcement, warningInfo = true): Announcement {
  return { ...current, warningInfo };
}

export function announcementTitle(a: Announcement): string {
  return a.title || (!a.body && a.installation ? INSTALLATION_TITLE : !a.body && a.warningInfo ? WARNING_INFO_TITLE : 'Mitteilung');
}

/** Zusatz schalten, ohne die eigene Mitteilung oder ihre Einstellungen zu verändern. */
export function installationAnnouncement(current: Announcement, installation = true): Announcement {
  return { ...current, installation };
}

/** Fehlender oder ungültiger Inhalt zeigt nie ein Pop-up. */
export function storedAnnouncement(value: unknown): Announcement {
  const parsed = announcementSchema.safeParse(value);
  return parsed.success ? parsed.data : EMPTY_ANNOUNCEMENT;
}

/** Eingeschaltet, mit Inhalt und innerhalb des Zeitraums (Beginn inklusive, Ende exklusive). */
export function announcementLive(a: Announcement, now: number): boolean {
  if (!a.active || (a.title === '' && a.body === '' && !a.installation && !a.warningInfo)) return false;
  if (a.from && now < Date.parse(a.from)) return false;
  if (a.until && now >= Date.parse(a.until)) return false;
  return true;
}

/** Kennung einer Mitteilung: neuer Titel, Text oder Beginn gilt als neue Mitteilung. */
export function announcementId(a: Announcement): string {
  const text = `${a.title}\n${a.body}\n${a.from}${a.installation ? '\ninstallation' : ''}${a.warningInfo ? '\nwarning-info' : ''}`;
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = ((hash * 33) ^ text.charCodeAt(i)) >>> 0;
  return hash.toString(36);
}

/** Jede Mitteilung erscheint pro Gerät genau einmal: weggeklickt bleibt weggeklickt. */
export function shouldShowAnnouncement(a: Announcement, now: number, seenId: string | null): boolean {
  return announcementLive(a, now) && seenId !== announcementId(a);
}
