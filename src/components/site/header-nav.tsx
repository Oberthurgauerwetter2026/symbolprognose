import { Link } from '@tanstack/react-router';
import { ChevronDown, ExternalLink } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { useQuery } from '@tanstack/react-query';
import { homeLayoutQuery } from '@/lib/site-content.functions';
import { defaultNav, visibleNav } from '@/lib/site-nav';

/** Navigation der Desktop-Kopfzeile; das Handy nutzt die Reiterleiste der Startseite. */
export function HeaderNav() {
  const layout = useQuery(homeLayoutQuery());
  const groups = layout.data
    ? visibleNav(layout.data.nav)
    : layout.isError ? visibleNav(defaultNav()) : [];
  return <nav aria-label="Hauptnavigation" className="hidden shrink-0 items-center gap-1 lg:flex">
    {groups.map(group => <DropdownMenu key={group.id} modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-10 gap-1 rounded-full px-4 text-base font-semibold text-foreground hover:bg-foreground/15 hover:text-foreground data-[state=open]:bg-foreground/15">{group.name}<ChevronDown className="size-4" aria-hidden /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={10} className="weather-detail z-[700] min-w-56 border-border bg-card p-1.5 text-card-foreground">
        {group.items.map(item => <DropdownMenuItem key={item.key} asChild className="cursor-pointer rounded-md px-3 py-2.5 text-[15px] font-medium text-foreground focus:bg-foreground/15 focus:text-foreground">
          {item.to
            ? <Link to={item.to} activeProps={{ className: 'font-semibold underline underline-offset-4' }}>{item.name}</Link>
            : item.href.startsWith('/')
              ? <a href={item.href}>{item.name}</a>
              : <a href={item.href} target="_blank" rel="noopener noreferrer">{item.name}<ExternalLink className="ml-auto size-3.5 opacity-70" aria-hidden /></a>}
        </DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>)}
  </nav>;
}
