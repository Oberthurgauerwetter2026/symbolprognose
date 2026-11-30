import { Link } from '@tanstack/react-router';
import { ChevronDown } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { useQuery } from '@tanstack/react-query';
import { homeLayoutQuery } from '@/lib/site-content.functions';
import { defaultLayout } from '@/lib/tile-layout';
import { visibleSiteNav } from '@/lib/site-nav';

/** Navigation der Desktop-Kopfzeile; das Handy nutzt die Reiterleiste der Startseite. */
export function HeaderNav() {
  const layout = useQuery(homeLayoutQuery());
  const groups = layout.data
    ? visibleSiteNav(layout.data.desktop)
    : layout.isError ? visibleSiteNav(defaultLayout().desktop) : [];
  return <nav aria-label="Hauptnavigation" className="hidden shrink-0 items-center gap-1 lg:flex">
    {groups.map(group => <DropdownMenu key={group.name} modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-10 gap-1 rounded-full px-4 text-base font-semibold text-foreground hover:bg-foreground/15 hover:text-foreground data-[state=open]:bg-foreground/15">{group.name}<ChevronDown className="size-4" aria-hidden /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={10} className="weather-detail z-[700] min-w-56 border-border bg-card p-1.5 text-card-foreground">
        {group.items.map(item => <DropdownMenuItem key={item.to} asChild className="cursor-pointer rounded-md px-3 py-2.5 text-[15px] font-medium text-foreground focus:bg-foreground/15 focus:text-foreground">
          <Link to={item.to} activeProps={{ className: 'font-semibold underline underline-offset-4' }}>{item.name}</Link>
        </DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>)}
  </nav>;
}
