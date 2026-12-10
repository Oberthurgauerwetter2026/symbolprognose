import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { ArrowDown, ArrowUp, BookOpen, Camera, ChartLine, Check, Download, Droplets, Eye, EyeOff, GripVertical, Heart, Image as ImageIcon, LayoutGrid, Mail, Menu, Monitor, RotateCcw, Save, Send, Smartphone, Upload, Video, X, Thermometer, Wind, ShieldCheck, Radio, Satellite, Snowflake, MapPin, CloudRain, Play, Pencil, Newspaper, MessageSquareText, TreePine } from 'lucide-react';
import { useAdminSession } from '@/components/admin/use-admin-session';
import { useAdminTheme } from '@/components/admin/use-admin-theme';
import { AdminThemeToggle } from '@/components/admin/theme-toggle';
import { homeLayoutQuery, saveHomeLayout } from '@/lib/site-content.functions';
import { Button } from '@/components/ui/button';
import { defaultLayout, HOME_TABS, isNewTile, layoutSchema, LAYOUT_STORAGE, moveTile, NEW_DAYS, normalizeLayout, PAGELESS_TILES, setNewTile, TILE_NAMES, tabWidth, toggleTabTile, type HomeTab, type TabWidth, type LayoutMode, type Tile, type TileId, type TileLayout } from '@/lib/tile-layout';
import { HOME_TAB_NAMES, tabTiles } from '@/lib/home-tabs';
import { normalizeNav, patchNavEntry } from '@/lib/site-nav';
import { NavEditor } from '@/components/admin/nav-editor';
import radarAsset from '@/assets/overview-radar.asset.json';
import windAsset from '@/assets/overview-wind.asset.json';

export const Route = createFileRoute('/admin_/anordnung')({
  staticData: { sitemap: false },
  head: () => ({ meta: [
    { title: 'Kacheln anordnen · Oberthurgauer Wetter' },
    { name: 'description', content: 'Anordnung der Kacheln auf der Handy- und Desktop-Startseite festlegen und veröffentlichen.' },
    { property: 'og:title', content: 'Kacheln anordnen · Oberthurgauer Wetter' },
    { property: 'og:description', content: 'Anordnung der Wetterkacheln festlegen und veröffentlichen.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' },
    { name: 'robots', content: 'noindex, nofollow' },
  ] }),
  component: Arrangement,
});

const ICONS = { radar: CloudRain, wind: Wind, warnungen: ShieldCheck, messwerte: Thermometer, stationen: ChartLine, satellit: Satellite, summen: Droplets, snowcast: Snowflake, region: MapPin, ticker: Radio, bericht: Pencil, webcams: Video, galerie: ImageIcon, wissenswertes: BookOpen, unterstuetzen: Heart, foto: Camera, kontakt: Mail, news: Newspaper, gaestebuch: MessageSquareText, weihnachten: TreePine };
const HINTS: Partial<Record<TileId, string>> = { messwerte: 'Temperatur · Regen · Wind', stationen: 'Verlauf jeder Station', warnungen: 'Keine aktiven Warnungen', ticker: 'Aktuelle Meldungen aus der Region', bericht: 'Wolken und Aufhellungen am Bodensee.', webcams: 'Wechselnde Livebilder', galerie: 'Wetter in Bildern', summen: 'Gefallen und erwartet', region: 'Symbolkarte der Region', satellit: 'Wolken über der Schweiz', snowcast: 'Schneefallgrenze im Schnitt', wissenswertes: 'Wetter einfach erklärt', unterstuetzen: 'TWINT oder Überweisung', foto: 'Dein Wetterbild für den Ticker', kontakt: 'Nachricht an die Redaktion', news: 'Neues von Oberthurgauer Wetter', gaestebuch: 'Grüsse und Rückmeldungen', weihnachten: 'Nur sichtbar, solange unter «Inhalte → Weihnachten» eingeschaltet' };

function TileContent({ id }: { id: TileId }) {
  const Icon = ICONS[id];
  if (id === 'radar' || id === 'wind') return <><div className="relative h-28 overflow-hidden"><img className="h-full w-full object-cover" src={id === 'radar' ? radarAsset.url : windAsset.url} alt={id === 'radar' ? 'Radarvorschau' : 'Windkartenvorschau'} /><span className="absolute inset-0 grid place-items-center"><Play className="size-8 rounded-full bg-accent p-2 text-accent-foreground" /></span></div><h3 className="break-words p-3 text-sm font-semibold">{TILE_NAMES[id]}</h3></>;
  return <div className="min-h-28 p-4">
    <Icon className="mb-3 size-6 text-accent" /><h3 className="break-words text-sm font-semibold">{TILE_NAMES[id]}</h3>
    {HINTS[id] && <p className="mt-2 text-xs leading-5 text-muted-foreground">{HINTS[id]}</p>}
  </div>;
}
const dayLabel = (iso: string) => new Intl.DateTimeFormat('de-CH', { day: 'numeric', month: 'long', timeZone: 'Europe/Zurich' }).format(new Date(iso));

function Arrangement() {
  const [layout, setLayout] = useState<TileLayout>(defaultLayout);
  const [mode, setMode] = useState<LayoutMode>('mobile');
  const [view, setView] = useState<'both' | LayoutMode>('both');
  const [area, setArea] = useState<'kacheln' | 'navigation'>('kacheln');
  const [selected, setSelected] = useState<TileId>('radar');
  const [previewTab, setPreviewTab] = useState<HomeTab>('home');
  const visibleCount = (which: LayoutMode) => layout[which].filter(t => t.visible).length;
  const [dragged, setDragged] = useState<TileId | null>(null);
  const [status, setStatus] = useState('');
  const [dirty, setDirty] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const { password, checking } = useAdminSession();
  const adminTheme = useAdminTheme();
  const queryClient = useQueryClient();
  const published = useQuery(homeLayoutQuery());
  const [draftLoaded, setDraftLoaded] = useState<boolean | null>(null);
  useEffect(() => {
    try {
      const value = localStorage.getItem(LAYOUT_STORAGE);
      if (value) { setLayout(normalizeLayout(JSON.parse(value))); setStatus('Gespeicherter Entwurf geladen.'); setDraftLoaded(true); return; }
    } catch { setStatus('Gespeicherter Entwurf konnte nicht geladen werden.'); }
    setDraftLoaded(false);
  }, []);
  // Ohne eigenen Entwurf beginnt die Maske mit der veröffentlichten Anordnung.
  useEffect(() => {
    if (draftLoaded === false && published.data && !dirty) setLayout(published.data);
  }, [draftLoaded, published.data, dirty]);
  const publishFn = useServerFn(saveHomeLayout);
  const publish = useMutation({
    mutationFn: (input: { password: string; layout: TileLayout }) => publishFn({ data: input }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: homeLayoutQuery().queryKey });
      try { localStorage.removeItem(LAYOUT_STORAGE); } catch { /* Entwurf bleibt dann einfach liegen. */ }
      setDirty(false); setDraftLoaded(false); setStatus('Veröffentlicht – die Startseite zeigt jetzt diese Anordnung.');
    },
    onError: () => setStatus('Veröffentlichen nicht möglich. Bitte erneut versuchen.'),
  });
  const tiles = layout[mode];
  const current = tiles.find(t => t.id === selected);
  const position = tiles.findIndex(t => t.id === selected);
  function update(next: Tile[]) { setLayout(old => ({ ...old, [mode]: next })); setDirty(true); setStatus(''); }
  function patch(p: Partial<Pick<Tile, 'width' | 'visible'>>) { update(tiles.map(t => t.id === selected ? { ...t, ...p } : t)); }
  function toggleTab(tab: HomeTab) { setLayout(old => ({ ...old, tabs: toggleTabTile(old.tabs, tab, selected) })); setDirty(true); setStatus(''); }
  function setTabWidth(tab: HomeTab, width: TabWidth) { setLayout(old => ({ ...old, tabWidths: { ...old.tabWidths, [tab]: { ...old.tabWidths[tab], [selected]: width } } })); setDirty(true); setStatus(''); }
  function setNav(shown: boolean) { setLayout(old => ({ ...old, nav: patchNavEntry(old.nav, selected, { hidden: !shown }) })); setDirty(true); setStatus(''); }
  function setNew(days: number) { setLayout(old => ({ ...old, newUntil: setNewTile(old.newUntil, selected, days, Date.now()) })); setDirty(true); setStatus(''); }
  const navOff = (id: TileId) => !PAGELESS_TILES.includes(id) && Object.values(layout.nav).some(list => list.some(entry => entry.key === id && entry.hidden));
  // Unfertige eigene Links (ohne Name oder gültige Adresse) werden weder gespeichert noch veröffentlicht.
  const cleaned = () => layoutSchema.parse({ ...layout, nav: normalizeNav(layout.nav) });
  const tabsOf = (id: TileId) => HOME_TABS.filter(tab => layout.tabs[tab].includes(id));
  function move(delta: number) { const target = tiles[position + delta]; if (target) update(moveTile(tiles, selected, target.id)); }
  function save() {
    try { localStorage.setItem(LAYOUT_STORAGE, JSON.stringify(cleaned())); setDirty(false); setStatus('Entwurf auf diesem Gerät gespeichert.'); }
    catch { setStatus('Speichern nicht möglich. Bitte den Entwurf herunterladen.'); }
  }
  function download() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(layout, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = 'oberthurgauer-wetter-kacheln.json'; a.click(); URL.revokeObjectURL(url);
    setStatus('Entwurf heruntergeladen.');
  }
  async function load(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      if (file.size > 50000) throw new Error('Die Datei ist zu gross.');
      const raw: unknown = JSON.parse(await file.text());
      if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { mobile?: unknown }).mobile)) throw new Error('Diese Datei ist kein gültiger Kachelentwurf.');
      setLayout(normalizeLayout(raw)); setDirty(true); setStatus('Entwurf geöffnet.');
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Datei konnte nicht geöffnet werden.'); }
    e.target.value = '';
  }

  function preview(which: LayoutMode) {
    // Handy-Vorschau zeigt den gewählten Reiter so, wie ihn Besucher sehen.
    const shown = which === 'mobile' ? tabTiles(layout.mobile, previewTab, layout.tabs, layout.tabWidths) : layout.desktop.filter(t => t.visible);
    return <section aria-label={`${which === 'mobile' ? 'Handy' : 'Desktop'}-Vorschau`} className="min-w-0">
      <div className="mb-3 flex items-center gap-2 text-sm font-medium">{which === 'mobile' ? <Smartphone className="size-4" /> : <Monitor className="size-4" />}{which === 'mobile' ? 'Handy' : 'Desktop'}<span className="ml-auto text-xs text-muted-foreground">Beispielinhalte</span></div>
      <div className="overflow-x-auto rounded-lg border border-border">
        <div className={`weather-blue bg-background p-4 ${which === 'mobile' ? 'mx-auto w-full max-w-[390px]' : 'min-w-[680px]'}`}>
          <div className="mb-4 border-b border-border pb-3"><h2 className="text-xl font-semibold">Oberthurgauer Wetter</h2><p className="mt-1 text-xs">Dein Wetter. Ganz nah.</p></div>
          {which === 'mobile' && previewTab !== 'home'
            ? <h3 className="mb-4 text-xl font-semibold">{HOME_TAB_NAMES[previewTab]}</h3>
            : <p className="mb-4 rounded-md border border-dashed border-border px-3 py-4 text-center text-xs">{which === 'mobile' ? 'Fest: Standort, Temperatur und Stundenprognose' : 'Fest: Regionskarte, Radar und Wetterbericht'}</p>}
          <div className={`grid gap-3 ${which === 'mobile' ? 'grid-cols-2' : 'grid-cols-4'}`}>
            {shown.map(t => <Button asChild key={t.id} variant="ghost" className={`weather-surface relative block h-auto min-w-0 overflow-hidden whitespace-normal rounded-lg border bg-card p-0 text-left hover:bg-card hover:text-foreground ${t.width === 'full' ? 'col-span-full' : t.width === 'half' && which === 'desktop' ? 'col-span-2' : 'col-span-1'} ${selected === t.id && mode === which ? 'border-accent ring-2 ring-accent' : 'border-border'}`}>
              <button type="button" aria-label={`${TILE_NAMES[t.id]} auswählen (${which === 'mobile' ? 'Handy' : 'Desktop'})`} aria-pressed={selected === t.id && mode === which} draggable onDragStart={e => { e.dataTransfer.setData('text/plain', t.id); setDragged(t.id); setMode(which); }} onDragEnd={() => setDragged(null)} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (dragged) { setLayout(old => ({ ...old, [which]: moveTile(old[which], dragged, t.id) })); setDirty(true); setStatus(''); } setDragged(null); }} onClick={() => { setSelected(t.id); setMode(which); }}>{isNewTile(layout.newUntil, t.id, Date.now()) && <span className="tile-new absolute right-2 top-2 z-[1]">Neu</span>}<TileContent id={t.id} /></button>
            </Button>)}
          </div>
          {!shown.length && <p className="py-12 text-center text-sm">{which === 'mobile' ? 'Diesem Reiter sind keine Kacheln zugeteilt.' : 'Keine Kacheln ausgewählt.'}</p>}
          {which === 'mobile' && (previewTab === 'mehr' || (previewTab === 'home' && layout.partnersOnHome)) && <p className="mt-4 rounded-md border border-dashed border-border px-3 py-4 text-center text-xs">Stationspartner</p>}
          {which === 'mobile' && previewTab === 'mehr' && <p className="mt-3 rounded-md border border-dashed border-border px-3 py-3 text-center text-xs">Fest: Impressum</p>}
          {which === 'mobile'
            ? <div className="mt-5 flex gap-1 rounded-full border border-border bg-card/70 p-1" role="group" aria-label="Reiter der Vorschau">{HOME_TABS.map(tab => <button type="button" key={tab} aria-pressed={previewTab === tab} onClick={() => setPreviewTab(tab)} className={`min-w-0 flex-1 rounded-full px-2 py-2 text-xs font-semibold ${previewTab === tab ? 'bg-accent text-accent-foreground' : ''}`}>{HOME_TAB_NAMES[tab]}</button>)}</div>
            : <p className="mt-5 text-xs text-muted-foreground">Oberthurgauer Wetter</p>}
        </div>
      </div>
    </section>;
  }

  return <main className="min-h-svh bg-background text-foreground">
    <header className="border-b border-border bg-card px-4 py-4 sm:px-8">
      <div className="mx-auto flex max-w-[1500px] flex-wrap items-center justify-between gap-4"><div><p className="text-xs font-semibold text-accent">Oberthurgauer Wetter · Gestaltung</p><h1 className="mt-1 text-2xl font-semibold">Kacheln und Navigation</h1></div><div className="flex items-center gap-2"><Button variant="outline" onClick={save}><Save />Entwurf speichern</Button>{password
        ? <Button className="bg-accent text-accent-foreground" disabled={publish.isPending || visibleCount('mobile') === 0 || visibleCount('desktop') === 0} onClick={() => { if (window.confirm('Diese Anordnung für alle Besucher der Startseite freischalten?')) publish.mutate({ password, layout: cleaned() }); }}><Send />{publish.isPending ? 'Wird veröffentlicht …' : 'Veröffentlichen'}</Button>
        : !checking && <Button asChild variant="outline"><Link to="/admin" search={{ tab: "werkzeuge" }}>Zum Veröffentlichen anmelden</Link></Button>}<AdminThemeToggle theme={adminTheme.theme} toggle={adminTheme.toggle} /><Button asChild variant="ghost" size="icon" title="Zurück zur Redaktion" aria-label="Zurück zur Redaktion"><Link to="/admin" search={{ tab: "werkzeuge" }}><X /></Link></Button></div></div>
    </header>
    <div className="mx-auto max-w-[1500px] px-4 py-5 sm:px-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3"><p className="max-w-3xl text-sm text-muted-foreground">Die Startseite ändert sich erst mit «Veröffentlichen». Auf dem Handy bestimmst du pro Kachel, in welchen Reitern (Home, Karten, Region, Mehr) sie steht; die Breite wählst du je Reiter einzeln, das Auge blendet sie dort nur auf Home aus. Auf dem Desktop sind Kachel (Auge) und Navigation oben getrennt schaltbar: beides aus = die Rubrik ist nirgends sichtbar. Bisherige Iframes bleiben unverändert.</p><span className="text-xs font-medium text-accent">{dirty ? 'Unveröffentlichte Änderungen' : 'Stand wie geladen'}</span></div>
      <div className="mb-6 flex max-w-md gap-1 rounded-md bg-muted p-1" role="group" aria-label="Bereich wählen">{(['kacheln', 'navigation'] as const).map(a => <Button key={a} variant={area === a ? 'outline' : 'ghost'} className="flex-1" aria-pressed={area === a} onClick={() => setArea(a)}>{a === 'kacheln' ? <LayoutGrid /> : <Menu />}{a === 'kacheln' ? 'Kacheln' : 'Navigation'}</Button>)}</div>
      {area === 'navigation' && <><p className="mb-6 max-w-3xl text-sm text-muted-foreground">Menüs der Kopfzeile am Computer: Einträge verschieben, einem anderen Menü zuteilen, umbenennen, ausblenden oder eigene Links ergänzen. Sichtbar wird es erst mit «Veröffentlichen».</p><NavEditor nav={layout.nav} onChange={nav => { setLayout(old => ({ ...old, nav })); setDirty(true); setStatus(''); }} /><p role="status" aria-live="polite" className="mt-4 min-h-5 text-sm text-accent">{status && <><Check className="mr-1 inline size-4" />{status}</>}</p></>}
      <div className={area === 'kacheln' ? 'grid items-start gap-8 lg:grid-cols-[280px_minmax(0,1fr)]' : 'hidden'}>
        <aside aria-label="Anordnung bearbeiten" className="min-w-0 space-y-6 lg:sticky lg:top-5">
          <div className="flex gap-1 rounded-md bg-muted p-1" role="group" aria-label="Anordnung für Gerät">{(['mobile', 'desktop'] as const).map(m => <Button key={m} variant={mode === m ? 'outline' : 'ghost'} className="flex-1" aria-pressed={mode === m} onClick={() => setMode(m)}>{m === 'mobile' ? <Smartphone /> : <Monitor />}{m === 'mobile' ? 'Handy' : 'Desktop'}</Button>)}</div>
          <div><h2 className="mb-3 text-sm font-semibold">Kacheln</h2><div className="divide-y divide-border border-y border-border">{tiles.map((t, index) => <div key={t.id} className="flex items-center gap-1 py-1"><Button variant="ghost" className={`h-auto min-h-9 min-w-0 flex-1 justify-start px-2 py-1 ${selected === t.id ? 'bg-accent/10 text-accent' : ''}`} onClick={() => setSelected(t.id)} aria-pressed={selected === t.id}><span className="w-5 shrink-0 text-xs tabular-nums text-muted-foreground">{index + 1}</span><span className="min-w-0 truncate text-left">{TILE_NAMES[t.id]}{mode === 'mobile' && <span className="block truncate text-xs font-normal text-muted-foreground">{tabsOf(t.id).map(tab => HOME_TAB_NAMES[tab]).join(' · ')}</span>}{mode === 'desktop' && navOff(t.id) && <span className="block truncate text-xs font-normal text-muted-foreground">nicht in der Navigation</span>}</span></Button><Button size="icon" variant="ghost" aria-label={`${TILE_NAMES[t.id]} ${t.visible ? 'ausblenden' : 'einblenden'}`} title={t.visible ? 'Ausblenden' : 'Einblenden'} onClick={() => update(tiles.map(item => item.id === t.id ? { ...item, visible: !item.visible } : item))}>{t.visible ? <Eye /> : <EyeOff />}</Button></div>)}</div></div>
          {current && <section aria-label="Ausgewählte Kachel" className="space-y-4"><h2 className="flex items-center gap-2 font-semibold"><GripVertical className="size-4 text-muted-foreground" />{TILE_NAMES[selected]}</h2><div className="flex gap-2"><Button variant="outline" className="flex-1" disabled={position === 0} onClick={() => move(-1)} aria-label="Kachel nach vorne verschieben"><ArrowUp />Nach vorne</Button><Button variant="outline" className="flex-1" disabled={position === tiles.length - 1} onClick={() => move(1)} aria-label="Kachel nach hinten verschieben"><ArrowDown />Nach hinten</Button></div>{mode === 'desktop' && <><label className="block text-sm font-medium" htmlFor="tile-width">Breite</label><select id="tile-width" className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm" value={current.width} onChange={e => { const width = e.target.value; if (width === 'small' || width === 'half' || width === 'full') patch({ width }); }}><option value="small">Viertelbreite</option><option value="half">Halbe Breite</option><option value="full">Ganze Breite</option></select>{!PAGELESS_TILES.includes(selected) && <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-4 accent-(--accent)" checked={!navOff(selected)} onChange={e => setNav(e.target.checked)} /><span><span className="block font-medium">In der Navigation oben anzeigen</span><span className="block text-xs text-muted-foreground">Unabhängig von der Kachel: aus = die Rubrik fehlt im Menü der Kopfzeile. Reihenfolge, Namen und eigene Links: Bereich «Navigation».</span></span></label>}</>}{mode === 'mobile' && <fieldset><legend className="mb-2 text-sm font-medium">Reiter und Breite auf dem Handy</legend><div className="space-y-2">{HOME_TABS.map(tab => { const on = layout.tabs[tab].includes(selected); const last = on && tabsOf(selected).length === 1; return <div key={tab} className="flex items-center gap-2 rounded-md border border-input px-3 py-1.5 text-sm"><label className={`flex min-w-0 flex-1 items-center gap-2 py-1 ${last ? 'opacity-60' : ''}`}><input type="checkbox" className="size-4 accent-(--accent)" checked={on} disabled={last} onChange={() => { toggleTab(tab); if (!on) setPreviewTab(tab); }} />{HOME_TAB_NAMES[tab]}</label>{on && <select aria-label={`Breite im Reiter ${HOME_TAB_NAMES[tab]}`} className="h-8 rounded-md border border-input bg-card px-2 text-xs" value={tabWidth(tab, current, layout.tabWidths)} onChange={e => { const width = e.target.value; if (width === 'small' || width === 'full') { setTabWidth(tab, width); setPreviewTab(tab); } }}><option value="small">Halbe Breite</option><option value="full">Ganze Breite</option></select>}</div>; })}</div><p className="mt-2 text-xs text-muted-foreground">Mehrere Reiter sind möglich; in mindestens einem bleibt jede Kachel. Die Breite gilt je Reiter einzeln.</p></fieldset>}{selected !== 'weihnachten' && <div><label className="block text-sm font-medium" htmlFor="tile-new">Als «Neu» kennzeichnen</label><select id="tile-new" className="mt-2 h-10 w-full rounded-md border border-input bg-card px-3 text-sm" value="" onChange={e => { if (e.target.value !== '') setNew(Number(e.target.value)); }}><option value="">{layout.newUntil[selected] && isNewTile(layout.newUntil, selected, Date.now()) ? `Neu bis ${dayLabel(layout.newUntil[selected])}` : 'Aus'}</option>{NEW_DAYS.map(days => <option key={days} value={days}>{days} Tage ab heute</option>)}<option value="0">Zeichen entfernen</option></select><p className="mt-2 text-xs text-muted-foreground">Gilt auf Handy und Desktop; das Zeichen verschwindet nach Ablauf von selbst.</p></div>}{selected === 'weihnachten' && <p className="text-xs text-muted-foreground">Inhalt und Ein-/Ausschalten: Redaktion → Inhalte → Weihnachten. Hier legst du nur Platz und Breite fest.</p>}</section>}
          {mode === 'mobile' && <label className="flex items-start gap-2 border-t border-border pt-4 text-sm"><input type="checkbox" className="mt-0.5 size-4 accent-(--accent)" checked={layout.partnersOnHome} onChange={e => { const partnersOnHome = e.target.checked; setLayout(old => ({ ...old, partnersOnHome })); setDirty(true); setStatus(''); }} /><span><span className="block font-medium">Stationspartner auch auf Home</span><span className="block text-xs text-muted-foreground">Sonst stehen sie auf dem Handy nur unter «Mehr».</span></span></label>}
          <div className="flex flex-wrap gap-2 border-t border-border pt-4"><Button size="icon" variant="outline" onClick={download} title="Entwurf herunterladen" aria-label="Entwurf herunterladen"><Download /></Button><Button size="icon" variant="outline" onClick={() => fileInput.current?.click()} title="Entwurf öffnen" aria-label="Entwurf öffnen"><Upload /></Button><Button size="icon" variant="outline" title="Anordnung zurücksetzen" aria-label="Anordnung zurücksetzen" onClick={() => { if (window.confirm('Beide Anordnungen auf die Standardanordnung zurücksetzen?')) { setLayout(defaultLayout()); setDirty(true); setStatus(''); } }}><RotateCcw /></Button><input ref={fileInput} type="file" accept=".json,application/json" className="hidden" onChange={load} /><Button asChild variant="link" className="px-1"><Link to="/admin/bericht">Wetterredaktion</Link></Button></div>
          <p role="status" aria-live="polite" className="min-h-5 text-sm text-accent">{status && <><Check className="mr-1 inline size-4" />{status}</>}</p>
        </aside>
        <div className="min-w-0"><div className="mb-5 flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">Vorschau</h2><div className="flex gap-1" role="group" aria-label="Vorschau wählen">{(['both', 'mobile', 'desktop'] as const).map(v => <Button size="sm" variant={view === v ? 'outline' : 'ghost'} key={v} aria-pressed={view === v} onClick={() => setView(v)}>{v === 'both' ? <LayoutGrid /> : v === 'mobile' ? <Smartphone /> : <Monitor />}{v === 'both' ? 'Beide' : v === 'mobile' ? 'Handy' : 'Desktop'}</Button>)}</div></div><div className={view === 'both' ? 'grid min-w-0 gap-6 2xl:grid-cols-[minmax(0,1fr)_320px]' : 'min-w-0'}>{view !== 'mobile' && preview('desktop')}{view !== 'desktop' && preview('mobile')}</div></div>
      </div>
    </div>
  </main>;
}