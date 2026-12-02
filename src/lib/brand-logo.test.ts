import { describe, expect, it } from 'vitest';
import { LOGO_IDS, logoSettingsSchema, storedLogoSettings } from './brand-logo';

describe('Logoauswahl', () => {
  it('behält das bisherige Original als Standard und Rückfall', () => {
    expect(storedLogoSettings(null)).toEqual({ active: 'original', animated: false });
    expect(storedLogoSettings({ active: 'missing', animated: true }).active).toBe('original');
  });
  it('erhält das Original neben Standard und allen sechs saisonalen Motiven', () => {
    expect(LOGO_IDS).toEqual(['original', 'standard', 'spring', 'summer', 'autumn', 'winter', 'christmas', 'easter']);
    for (const active of LOGO_IDS) expect(logoSettingsSchema.parse({ active, animated: false }).active).toBe(active);
  });
  it('erlaubt die Rückkehr vom saisonalen Motiv zum Original', () => {
    expect(storedLogoSettings({ active: 'winter', animated: true })).toEqual({ active: 'winter', animated: true });
    expect(storedLogoSettings({ active: 'original', animated: false })).toEqual({ active: 'original', animated: false });
  });
});