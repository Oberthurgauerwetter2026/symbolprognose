import { ArrowDown, ArrowUp, ExternalLink, Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { addNavLink, assignNavEntry, customNavCount, isCustomNav, moveNavEntry, NAV_CUSTOM_MAX, NAV_GROUP_NAMES, NAV_GROUPS, NAV_HREF_MAX, NAV_LABEL_MAX, NAV_LOCKED, navPage, patchNavEntry, removeNavLink, validNavHref, visibleNav, type NavGroupId, type SiteNav } from '@/lib/site-nav';

/** Desktop-Navigation bearbeiten: Reihenfolge, Menü, Name, Sichtbarkeit und eigene Links. */
export function NavEditor({ nav, onChange }: { nav: SiteNav; onChange: (nav: SiteNav) => void }) {
  const shown = visibleNav(nav);
  const full = customNavCount(nav) >= NAV_CUSTOM_MAX;
  return <div className="space-y-8">
    <section aria-label="Vorschau der Navigation">
      <h2 className="mb-3 text-lg font-semibold">Vorschau</h2>
      <div className="weather-detail overflow-x-auto rounded-lg border border-border bg-background p-4 text-foreground">
        <div className="grid min-w-[560px] grid-cols-3 gap-4">
          {shown.map(group => <div key={group.id} aria-label={`Menü ${group.name} in der Vorschau`} role="group">
            <p className="mb-2 text-base font-semibold">{group.name}</p>
            <ul className="space-y-1 rounded-md bg-card p-2 text-sm text-card-foreground">
              {group.items.map(item => <li key={item.key} className="flex items-center gap-2 px-2 py-1">{item.name}{item.to === null && !item.href.startsWith('/') && <ExternalLink className="size-3.5 opacity-70" aria-hidden />}</li>)}
            </ul>
          </div>)}
        </div>
        {!shown.length && <p className="py-6 text-center text-sm">Alle Einträge sind ausgeblendet.</p>}
      </div>
    </section>
    <div className="grid items-start gap-6 xl:grid-cols-3">
      {NAV_GROUPS.map(group => <section key={group} aria-label={`Menü ${NAV_GROUP_NAMES[group]}`} className="min-w-0 rounded-lg border border-border bg-card p-4">
        <h2 className="mb-3 font-semibold">{NAV_GROUP_NAMES[group]}</h2>
        <ul className="divide-y divide-border">
          {nav[group].map((entry, index) => {
            const page = navPage(entry.key);
            const custom = isCustomNav(entry.key);
            const title = page?.name ?? (entry.label || 'Eigener Link');
            const badHref = custom && !validNavHref(entry.href);
            return <li key={entry.key} className={`space-y-2 py-3 ${entry.hidden ? 'opacity-60' : ''}`}>
              <Input aria-label={`Name für ${title}`} value={entry.label} maxLength={NAV_LABEL_MAX} placeholder={page?.name ?? 'Name des Links'} onChange={e => onChange(patchNavEntry(nav, entry.key, { label: e.target.value }))} />
              {custom && <Input aria-label={`Adresse für ${title}`} aria-invalid={badHref} value={entry.href} maxLength={NAV_HREF_MAX} inputMode="url" placeholder="https://… oder /seite" onChange={e => onChange(patchNavEntry(nav, entry.key, { href: e.target.value.trim() }))} />}
              {custom && (badHref || !entry.label.trim()) && <p className="text-xs text-destructive">Erscheint erst mit Name und einer Adresse, die mit https:// oder / beginnt.</p>}
              {page && <p className="truncate text-xs text-muted-foreground">{entry.label.trim() ? `Seite: ${page.name} · ` : ''}{page.to}</p>}
              <div className="grid grid-cols-[auto_auto_minmax(0,1fr)_auto_auto] items-center gap-1">
                <Button size="icon" variant="ghost" disabled={index === 0} aria-label={`${title} nach oben`} title="Nach oben" onClick={() => onChange(moveNavEntry(nav, entry.key, -1))}><ArrowUp /></Button>
                <Button size="icon" variant="ghost" disabled={index === nav[group].length - 1} aria-label={`${title} nach unten`} title="Nach unten" onClick={() => onChange(moveNavEntry(nav, entry.key, 1))}><ArrowDown /></Button>
                <select aria-label={`Menü für ${title}`} className="h-9 min-w-0 rounded-md border border-input bg-card px-2 text-sm" value={group} onChange={e => { const target = NAV_GROUPS.find(id => id === e.target.value); if (target) onChange(assignNavEntry(nav, entry.key, target)); }}>
                  {NAV_GROUPS.map(id => <option key={id} value={id}>{NAV_GROUP_NAMES[id]}</option>)}
                </select>
                {entry.key === NAV_LOCKED
                  ? <span className="px-2 text-xs text-muted-foreground">immer sichtbar</span>
                  : <Button size="icon" variant="ghost" aria-label={`${title} ${entry.hidden ? 'einblenden' : 'ausblenden'}`} title={entry.hidden ? 'Einblenden' : 'Ausblenden'} onClick={() => onChange(patchNavEntry(nav, entry.key, { hidden: !entry.hidden }))}>{entry.hidden ? <EyeOff /> : <Eye />}</Button>}
                {custom ? <Button size="icon" variant="ghost" aria-label={`${title} löschen`} title="Löschen" onClick={() => onChange(removeNavLink(nav, entry.key))}><Trash2 /></Button> : <span />}
              </div>
            </li>;
          })}
        </ul>
        <AddLink group={group} disabled={full} nav={nav} onChange={onChange} />
      </section>)}
    </div>
    <p className="text-xs text-muted-foreground">Leerer Name = Standardname der Seite. Eigene Links: höchstens {NAV_CUSTOM_MAX}; Adressen mit https:// öffnen in einem neuen Fenster. Die Navigation gilt für die Kopfzeile am Computer; das Handy nutzt die Reiterleiste.</p>
  </div>;
}

function AddLink({ group, disabled, nav, onChange }: { group: NavGroupId; disabled: boolean; nav: SiteNav; onChange: (nav: SiteNav) => void }) {
  return <Button variant="outline" className="mt-3 w-full" disabled={disabled} onClick={() => onChange(addNavLink(nav, group, Date.now().toString(36)))}><Plus />Eigenen Link hinzufügen</Button>;
}
