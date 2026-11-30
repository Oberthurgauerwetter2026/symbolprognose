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
}).refine(a => !a.active || a.title !== '' || a.body !== '', 'Titel oder Text fehlt')
  .refine(a => !a.from || !a.until || Date.parse(a.until) > Date.parse(a.from), 'Das Ende muss nach dem Beginn liegen');
export type Announcement = z.infer<typeof announcementSchema>;

export const EMPTY_ANNOUNCEMENT: Announcement = { active: false, title: '', body: '', from: '', until: '', share: true };

/** Vorlage lädt nur den Text; Einschaltung, Zeitraum und Teilen bleiben in der Hand der Redaktion. */
export function installationAnnouncement(current: Announcement): Announcement {
  return {
    ...current,
    title: 'App auf dem Smartphone installieren',
    body: 'Oberthurgauer Wetter auf deinen Startbildschirm holen:\n\niPhone (Safari): Auf das Teilen-Symbol (Viereck mit Pfeil) tippen und «Zum Home-Bildschirm» wählen.\n\nAndroid (Chrome): Über die drei Punkte «App installieren» oder «Zum Startbildschirm hinzufügen» wählen.\n\nDanach öffnest du das Wetter direkt über das App-Symbol.',
  };
}

/** Fehlender oder ungültiger Inhalt zeigt nie ein Pop-up. */
export function storedAnnouncement(value: unknown): Announcement {
  const parsed = announcementSchema.safeParse(value);
  return parsed.success ? parsed.data : EMPTY_ANNOUNCEMENT;
}

/** Eingeschaltet, mit Inhalt und innerhalb des Zeitraums (Beginn inklusive, Ende exklusive). */
export function announcementLive(a: Announcement, now: number): boolean {
  if (!a.active || (a.title === '' && a.body === '')) return false;
  if (a.from && now < Date.parse(a.from)) return false;
  if (a.until && now >= Date.parse(a.until)) return false;
  return true;
}

/** Kennung einer Mitteilung: neuer Titel, Text oder Beginn gilt als neue Mitteilung. */
export function announcementId(a: Announcement): string {
  const text = `${a.title}\n${a.body}\n${a.from}`;
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = ((hash * 33) ^ text.charCodeAt(i)) >>> 0;
  return hash.toString(36);
}

/** Jede Mitteilung erscheint pro Gerät genau einmal: weggeklickt bleibt weggeklickt. */
export function shouldShowAnnouncement(a: Announcement, now: number, seenId: string | null): boolean {
  return announcementLive(a, now) && seenId !== announcementId(a);
}
