import { useQuery } from '@tanstack/react-query';
import { brandLogoQuery } from '@/lib/site-content.functions';
import { logoMotif } from '@/lib/brand-logo-assets';
import { storedLogoSettings } from '@/lib/brand-logo';

export function BrandLogo({ className, fixed = false }: { className: string; fixed?: boolean }) {
  const query = useQuery({ ...brandLogoQuery(), enabled: !fixed });
  const settings = storedLogoSettings(fixed ? null : query.data);
  return <img src={logoMotif(settings.active).url} alt="Oberthurgauer Wetter Logo" width={122} height={105} className={`${className}${settings.animated && settings.active !== 'original' ? ' mascot-float' : ''}`} />;
}