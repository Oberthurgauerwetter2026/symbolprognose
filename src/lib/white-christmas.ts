import { z } from 'zod';

/** Schneewahrscheinlichkeit für Weihnachten auf der Startseite: site_content-Schlüssel. */
export const WHITE_CHRISTMAS_KEY = 'weihnachten';
export const WHITE_CHRISTMAS_DEFINITION = 'Mindestens 1 cm Schnee an mindestens einem der drei Weihnachtstage (24.–26. Dezember).';

const percent = z.number().int().min(0).max(100);
export const whiteChristmasSchema = z.object({
  active: z.boolean(),
  /** Wahrscheinlichkeit in Prozent am See und auf den Anhöhen. */
  lake: percent,
  hills: percent,
  text: z.string().trim().max(400, 'Text ist zu lang'),
  /** Zeitpunkt der letzten Einschätzung (UTC); setzt der Server beim Speichern. */
  updated: z.union([z.literal(''), z.string().datetime()]).default(''),
});
export type WhiteChristmas = z.infer<typeof whiteChristmasSchema>;

export const EMPTY_WHITE_CHRISTMAS: WhiteChristmas = { active: false, lake: 15, hills: 40, text: '', updated: '' };

/** Fehlender oder ungültiger Inhalt zeigt nie eine Kachel. */
export function storedWhiteChristmas(value: unknown): WhiteChristmas {
  const parsed = whiteChristmasSchema.safeParse(value);
  return parsed.success ? parsed.data : EMPTY_WHITE_CHRISTMAS;
}

/** «Stand 7. Dezember» in Schweizer Zeit, auf Server und Gerät gleich. */
export function whiteChristmasStand(updated: string): string {
  if (!updated) return '';
  return `Stand ${new Intl.DateTimeFormat('de-CH', { day: 'numeric', month: 'long', timeZone: 'Europe/Zurich' }).format(new Date(updated))}`;
}
