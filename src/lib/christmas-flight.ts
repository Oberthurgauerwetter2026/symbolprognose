import { z } from 'zod';
export const CHRISTMAS_FLIGHT_KEY = 'weihnachts-animation';
export const christmasFlightSchema = z.object({ active: z.boolean(), year: z.number().int().min(2026).max(9999) });
export type ChristmasFlightSettings = z.infer<typeof christmasFlightSchema>;
export function storedChristmasFlight(value: unknown): ChristmasFlightSettings {
  const parsed = christmasFlightSchema.safeParse(value);
  return parsed.success ? parsed.data : { active: false, year: 2026 };
}
/** Inclusive Christmas days, in Swiss local time, only for the editor's selected year. */
export function christmasFlightLive(settings: ChristmasFlightSettings, now: number): boolean {
  if (!settings.active || !Number.isFinite(now)) return false;
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (type: string) => Number(parts.find(p => p.type === type)?.value);
  const day = get('day');
  return get('year') === settings.year && get('month') === 12 && day >= 24 && day <= 26;
}
