import { Link } from '@tanstack/react-router';
import { ChevronDown, ExternalLink } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { useQuery } from '@tanstack/react-query';
import { homeLayoutQuery } from '@/lib/site-content.functions';
import { useEffect, useState } from 'react';
import { defaultNav, NAV_CLIMATE, visibleNav } from '@/lib/site-nav';
import { CLIMATE_MONITOR_RELEASE, recordsNew, recordsPublic } from '@/lib/station-records-release';
import { hasStoredAdminLogin } from '@/components/admin/use-admin-session';

/** Navigation der Desktop-Kopfzeile; das Handy nutzt die Reiterleiste der Startseite. */
export function HeaderNav() {
  const layout = useQuery(homeLayoutQuery());
  // Klimamonitor: bis zur Freigabe nur auf Geräten der Redaktion im Menü, danach eine Zeit lang als «Neu».
  const [internal, setInternal] = useState(false);
  useEffect(() => { setInternal(hasStoredAdminLogin()); }, []);
  const climate = recordsPublic(Date.now(), CLIMATE_MONITOR_RELEASE), fresh = recordsNew(Date.now(), CLIMATE_MONITOR_RELEASE);
  const all = layout.data
    ? visibleNav(layout.data.nav)
    : layout.isError ? visibleNav(defaultNav()) : [];
  const groups = all.map(group => ({ ...group, items: group.items.filter(item => item.key !== NAV_CLIMATE || climate || internal) })).filter(group => group.items.length > 0);
  return <nav aria-label="Hauptnavigation" className="hidden shrink-0 items-center gap-1 lg:flex">
    {groups.map(group => <DropdownMenu key={group.id} modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-10 gap-1 rounded-full px-4 text-base font-semibold text-foreground hover:bg-foreground/15 hover:text-foreground data-[state=open]:bg-foreground/15">{group.name}<ChevronDown className="size-4" aria-hidden /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={10} className="weather-detail z-[700] min-w-56 border-border bg-card p-1.5 text-card-foreground">
        {group.items.map(item => <DropdownMenuItem key={item.key} asChild className="cursor-pointer rounded-md px-3 py-2.5 text-[15px] font-medium text-foreground focus:bg-foreground/15 focus:text-foreground">
          {item.to
            ? <Link to={item.to} activeProps={{ className: 'font-semibold underline underline-offset-4' }}>{item.name}{item.key === NAV_CLIMATE && (fresh ? <span className="tile-new ml-auto">Neu</span> : !climate && <span className="ml-auto rounded-full border border-current px-1.5 text-[10px] font-semibold opacity-80">intern</span>)}</Link>
            : item.href.startsWith('/')
              ? <a href={item.href}>{item.name}</a>
              : <a href={item.href} target="_blank" rel="noopener noreferrer">{item.name}<ExternalLink className="ml-auto size-3.5 opacity-70" aria-hidden /></a>}
        </DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>)}
  </nav>;
}
