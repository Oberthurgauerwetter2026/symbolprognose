import original from '@/assets/wetter-logo-symbol.png.asset.json';
import standard from '@/assets/mascots/standard.png.asset.json';
import spring from '@/assets/mascots/spring.png.asset.json';
import summer from '@/assets/mascots/summer.png.asset.json';
import autumn from '@/assets/mascots/autumn.png.asset.json';
import winter from '@/assets/mascots/winter.png.asset.json';
import christmas from '@/assets/mascots/christmas.png.asset.json';
import easter from '@/assets/mascots/easter.png.asset.json';
import type { LogoSettings } from './brand-logo';

export const LOGO_MOTIFS: { id: LogoSettings['active']; name: string; url: string }[] = [
  { id: 'original', name: 'Original-Logo', url: original.url },
  { id: 'standard', name: 'Standard-Maskottchen', url: standard.url },
  { id: 'spring', name: 'Frühling', url: spring.url },
  { id: 'summer', name: 'Sommer', url: summer.url },
  { id: 'autumn', name: 'Herbst', url: autumn.url },
  { id: 'winter', name: 'Winter', url: winter.url },
  { id: 'christmas', name: 'Weihnachten', url: christmas.url },
  { id: 'easter', name: 'Ostern', url: easter.url },
];
export function logoMotif(active: LogoSettings['active']) {
  return LOGO_MOTIFS.find(motif => motif.id === active) ?? { id: 'original' as const, name: 'Original-Logo', url: original.url };
}