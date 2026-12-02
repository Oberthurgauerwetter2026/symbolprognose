import { z } from 'zod';

export const LOGO_IDS = ['original', 'standard', 'spring', 'summer', 'autumn', 'winter', 'christmas', 'easter'] as const;
export const logoSettingsSchema = z.object({ active: z.enum(LOGO_IDS), animated: z.boolean().default(false) });
export type LogoSettings = z.infer<typeof logoSettingsSchema>;
export function storedLogoSettings(input: unknown): LogoSettings {
  const parsed = logoSettingsSchema.safeParse(input);
  return parsed.success ? parsed.data : { active: 'original', animated: false };
}