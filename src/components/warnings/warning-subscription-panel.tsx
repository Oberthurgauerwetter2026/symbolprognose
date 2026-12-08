/**
 * Kompakte Anmeldung in der Warnkarte: kurzer Einstieg in das bestehende Warn-Abo
 * (gleicher Service Worker, gleiche Abo-Tabelle wie die Warnkarte). Fragt nie von selbst nach Berechtigungen.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { BellRing, Check, ChevronDown, Loader2 } from 'lucide-react';
import { HAZARDS, LEVELS, REGIONS, type HazardId, type WarnLevel } from '@/lib/warnings-config';
import { bufToB64, detectPushEnv, urlBase64ToUint8Array, type PushEnv } from '@/components/warnings/push-opt-in';
import { getPushPublicKey, getPushSubscription, removePushSubscription, savePushSubscription } from '@/lib/warnings.functions';
import { Button } from '@/components/ui/button';
import { preselectRegions } from '@/lib/push-preselect';
import { DEFAULT_MIN_LEVEL, HAZARD_IDS, hazardsLabel, normalizeHazards, prefsSummary, regionsLabel, showSubscriptionEntry, type SubscriptionStatus } from '@/lib/push-prefs';

const REGION_IDS = REGIONS.map(r => r.id);
const SW = '/push-sw.js';
const WARN_LEVELS: WarnLevel[] = [1, 2, 3];

type Prefs = { regionIds: string[]; minLevel: WarnLevel; hazards: HazardId[] };
/** unknown: Abo vorhanden, aber nicht prüfbar – Hinweis statt Überschreiben der Einstellungen. */
type Status = SubscriptionStatus;
type Panel = 'region' | 'level' | 'hazards';

const names = (ids: readonly string[]) => REGIONS.filter(r => ids.includes(r.id)).map(r => r.name);
const levelDot = (level: WarnLevel) => <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: LEVELS[level].color }} />;

type SubscriptionPanelProps = { regionId: string | null; onSubscriptionChange?: () => void } & (
  | { entryOnly: true; onOpen: () => void }
  | { entryOnly?: false; onOpen?: never }
);

export function WarningSubscriptionPanel({ regionId, entryOnly = false, onOpen, onSubscriptionChange }: SubscriptionPanelProps) {
  const savePush = useServerFn(savePushSubscription);
  const readPush = useServerFn(getPushSubscription);
  const removePush = useServerFn(removePushSubscription);
  const readKey = useServerFn(getPushPublicKey);
  const [env, setEnv] = useState<PushEnv | null>(null);
  const [supported, setSupported] = useState(false);
  const [framed, setFramed] = useState(false);
  const [status, setStatus] = useState<Status>('loading');
  const [saved, setSaved] = useState<Prefs | null>(null);
  const [draft, setDraft] = useState<Prefs>({ regionIds: [], minLevel: DEFAULT_MIN_LEVEL, hazards: HAZARD_IDS });
  const [regionTouched, setRegionTouched] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [adjust, setAdjust] = useState(false);

  useEffect(() => {
    let alive = true;
    const ok = 'serviceWorker' in navigator && 'PushManager' in window && typeof Notification !== 'undefined';
    setSupported(ok);
    try { setFramed(window.top !== window.self); } catch { setFramed(true); }
    setEnv(detectPushEnv());
    if (!ok) { setStatus('off'); return; }
    void (async () => {
      try {
        const reg = await navigator.serviceWorker.getRegistration(SW);
        const sub = await reg?.pushManager.getSubscription();
        if (!sub) { if (alive) setStatus('off'); return; }
        const info = await readPush({ data: { endpoint: sub.endpoint, auth: bufToB64(sub.getKey('auth')) } });
        if (!alive) return;
        if (info.found) {
          const prefs: Prefs = { regionIds: info.regionIds.filter(id => REGION_IDS.includes(id)), minLevel: info.minLevel, hazards: normalizeHazards(info.hazards) ?? HAZARD_IDS };
          setSaved(prefs);
          const selection = preselectRegions(prefs.regionIds, regionId, REGION_IDS);
          setDraft({ ...prefs, regionIds: selection.regionIds });
          if (selection.added) {
            setEditing(true);
            setMsg({ text: 'Diese Gemeinde ist zusätzlich vorgewählt – zum Übernehmen speichern.', error: false });
          }
          setRegionTouched(true);
        }
        // Aktiv nur mit Abo auf dem Server und erlaubten Benachrichtigungen.
        setStatus(info.found && Notification.permission === 'granted' ? 'active' : 'broken');
      } catch {
        if (alive) setStatus('unknown');
      }
    })();
    return () => { alive = false; };
  }, [readPush, regionId]);

  // Eine angetippte Gemeinde wird nur vorgewählt, nie automatisch abonniert.
  useEffect(() => {
    if (status !== 'off' || regionTouched) return;
    setDraft(d => ({ ...d, regionIds: preselectRegions([], regionId, REGION_IDS).regionIds }));
  }, [regionId, status, regionTouched]);

  if (entryOnly) {
    if (!env || !showSubscriptionEntry(status)) return null;
    const name = REGIONS.find(r => r.id === regionId)?.name;
    return <Button variant="ghost" type="button" data-warn-subscribe-region onClick={onOpen}
      aria-label={name ? `Warnungen für ${name} abonnieren` : 'Warnungen abonnieren'}
      title={name ? `Warnungen für ${name} abonnieren` : 'Warnungen abonnieren'}
      className="mt-2 min-h-9 gap-1.5 self-start px-0 text-xs font-medium text-muted-foreground hover:bg-transparent hover:text-foreground">
      <BellRing aria-hidden className="size-3.5 shrink-0" />Abonnieren
    </Button>;
  }

  if (!env || status === 'loading') return <p role="status" className="py-2 text-xs text-muted-foreground">Warnungsanmeldung wird geladen …</p>;
  if (status === 'unknown') return <p role="status" className="py-2 text-xs text-muted-foreground">Dein Abo kann momentan nicht geprüft werden. Bitte die Warnkarte später nochmals öffnen.</p>;

  const shell = (intro: ReactNode, body: ReactNode) => <section aria-label="Deine lokalen Wetterwarnungen" data-testid="warning-signup" className="py-2 text-foreground">
    {intro}
    {body}
  </section>;

  if (status === 'active' && saved && !editing) {
    return shell(<>
      <p className="mt-1 flex items-center gap-1.5 text-sm font-medium"><Check aria-hidden className="size-4 shrink-0 text-accent" />Warnungen aktiv</p>
      <p data-testid="warning-signup-summary" className="mt-0.5 text-xs text-muted-foreground">{prefsSummary(names(saved.regionIds), saved.minLevel, saved.hazards)}</p>
      {msg && !msg.error && <p role="status" className="mt-1 text-xs">{msg.text}</p>}
    </>, <Button variant="ghost" type="button" onClick={() => { setDraft(saved); setEditing(true); setPanel(null); setMsg(null); }} className="mt-3 inline-flex min-h-9 items-center rounded-full border border-border bg-foreground/[0.06] px-3 text-xs font-semibold hover:bg-foreground/[0.12]">Einstellungen</Button>);
  }

  // Geräte, auf denen eine Aktivierung hier nicht möglich ist: ein ruhiger Hinweis statt eines Formulars.
  const blocker = env.isIos && !env.standalone ? 'ios' : env.browser === 'inapp' ? 'inapp' : !supported ? (env.isIos ? 'ios' : framed ? 'framed' : 'none') : null;
  if (blocker === 'none') return <p className="py-2 text-xs text-muted-foreground">Dieser Browser unterstützt keine Warn-Meldungen. Bitte Chrome, Edge, Firefox oder Safari verwenden.</p>;
  if (blocker) {
    return shell(<>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Lokale Wetterwarnungen auf diesem Gerät.</p>
    </>, <>
      {blocker === 'ios' && <>
        <Button variant="ghost" type="button" aria-expanded={helpOpen} onClick={() => setHelpOpen(v => !v)} className="mt-2 flex h-auto min-h-9 items-center gap-1.5 text-left text-xs font-semibold">So geht es auf dem iPhone<ChevronDown aria-hidden className={`size-4 shrink-0 transition-transform ${helpOpen ? 'rotate-180' : ''}`} /></Button>
        {helpOpen && <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-xs leading-relaxed text-muted-foreground">
          <li>In Safari auf das Teilen-Symbol tippen.</li>
          <li>«Zum Home-Bildschirm» wählen und hinzufügen.</li>
          <li>Die App vom Home-Bildschirm öffnen und hier «Warnungen aktivieren» antippen.</li>
        </ol>}
      </>}
      {blocker === 'inapp' && <p className="mt-2 text-xs leading-relaxed">Bitte die Seite in Safari, Chrome, Edge oder Firefox öffnen – in App-Browsern sind Warn-Meldungen nicht möglich.</p>}
      {blocker === 'framed' && <p className="mt-2 text-xs leading-relaxed">In dieser Vorschau sind Warn-Meldungen nicht möglich – bitte oberthurgauerwetter.ch direkt öffnen.</p>}
    </>);
  }

  const noRegion = draft.regionIds.length === 0;
  const noHazard = draft.hazards.length === 0;
  const fail = (e: unknown, fallback: string) => setMsg({ text: e instanceof Error ? e.message : fallback, error: true });
  const payload = (sub: PushSubscription) => ({
    endpoint: sub.endpoint,
    p256dh: bufToB64(sub.getKey('p256dh')),
    auth: bufToB64(sub.getKey('auth')),
    regionIds: draft.regionIds,
    minLevel: draft.minLevel,
    hazards: normalizeHazards(draft.hazards),
  });
  const done = (text: string) => {
    setSaved(draft);
    setStatus('active');
    setEditing(false);
    setPanel(null);
    setMsg({ text, error: false });
    onSubscriptionChange?.();
  };

  async function activate() {
    setBusy(true);
    setMsg(null);
    try {
      const perm = await Notification.requestPermission();
      if (perm === 'denied') throw new Error(framed
        ? 'In dieser Vorschau erlaubt der Browser keine Benachrichtigungen. Bitte oberthurgauerwetter.ch direkt öffnen und dort aktivieren.'
        : 'Benachrichtigungen sind für diese Seite blockiert. Bitte in den Einstellungen des Browsers für oberthurgauerwetter.ch erlauben und nochmals versuchen.');
      if (perm !== 'granted') throw new Error('Die Abfrage wurde abgebrochen – bitte nochmals antippen und «Erlauben» wählen.');
      const { publicKey } = await readKey();
      if (!publicKey) throw new Error('Warn-Meldungen sind momentan nicht verfügbar.');
      const reg = await navigator.serviceWorker.register(SW);
      await navigator.serviceWorker.ready;
      // Ein bestehendes Geräte-Abo wird weiterverwendet: nie ein zweites.
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource }));
      await savePush({ data: payload(sub) });
      done('Du erhältst ab jetzt Warnungen auf diesem Gerät.');
    } catch (e) {
      fail(e, 'Aktivierung fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration(SW);
      const sub = await reg?.pushManager.getSubscription();
      if (!sub) throw new Error('Kein aktives Abo gefunden – bitte neu aktivieren.');
      await savePush({ data: payload(sub) });
      done('Einstellungen gespeichert.');
    } catch (e) {
      fail(e, 'Speichern fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    setMsg(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration(SW);
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await removePush({ data: { endpoint: sub.endpoint, auth: bufToB64(sub.getKey('auth')) } });
        await sub.unsubscribe();
      }
      setSaved(null);
      setStatus('off');
      setEditing(false);
      setPanel(null);
      setMsg({ text: 'Warnungen ausgeschaltet.', error: false });
      onSubscriptionChange?.();
    } catch {
      setMsg({ text: 'Ausschalten fehlgeschlagen.', error: true });
    } finally {
      setBusy(false);
    }
  }

  const chip = (on: boolean) => `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${on ? 'border-accent bg-accent text-accent-foreground' : 'border-border bg-foreground/[0.05] hover:bg-foreground/[0.1]'}`;
  const row = (id: Panel, label: string, value: ReactNode, body: ReactNode) => <div>
    <Button variant="ghost" type="button" aria-expanded={panel === id} onClick={() => setPanel(p => p === id ? null : id)} className="grid h-auto min-h-11 w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-0 text-left text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span className="flex min-w-0 items-center justify-end gap-1.5 font-medium"><span className="min-w-0 truncate">{value}</span></span>
      <ChevronDown aria-hidden className={`size-4 shrink-0 text-muted-foreground transition-transform ${panel === id ? 'rotate-180' : ''}`} />
    </Button>
    {panel === id && <div className="pb-2">{body}</div>}
  </div>;
  const toggleRegion = (id: string) => { setRegionTouched(true); setDraft(d => ({ ...d, regionIds: d.regionIds.includes(id) ? d.regionIds.filter(x => x !== id) : [...d.regionIds, id] })); };
  const toggleHazard = (id: HazardId) => setDraft(d => ({ ...d, hazards: d.hazards.includes(id) ? d.hazards.filter(x => x !== id) : HAZARD_IDS.filter(x => x === id || d.hazards.includes(x)) }));

  const form = <>
    <div className="mt-2 divide-y divide-border">
      {row('region', 'Gemeinde', regionsLabel(names(draft.regionIds)), <div role="group" aria-label="Gemeinden" className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto">
        {REGIONS.map(r => { const on = draft.regionIds.includes(r.id); return <Button variant="ghost" key={r.id} type="button" aria-pressed={on} onClick={() => toggleRegion(r.id)} className={chip(on)}>{on && <Check aria-hidden className="size-3.5" />}{r.name}</Button>; })}
      </div>)}
      {row('level', 'Warnstufe', <span className="flex items-center gap-1.5">{levelDot(draft.minLevel)}Ab Stufe {draft.minLevel}</span>, <div role="radiogroup" aria-label="Warnstufe" className="grid gap-1.5">
        {WARN_LEVELS.map(level => { const on = draft.minLevel === level; return <Button variant="ghost" key={level} type="button" role="radio" aria-checked={on} onClick={() => setDraft(d => ({ ...d, minLevel: level }))} className={`flex min-h-11 items-center gap-2 rounded-lg border px-3 text-left text-xs font-medium ${on ? 'border-accent bg-foreground/[0.12]' : 'border-border bg-foreground/[0.05] hover:bg-foreground/[0.1]'}`}>
          {levelDot(level)}<span className="min-w-0 flex-1">Ab {LEVELS[level].label}</span>{on && <Check aria-hidden className="size-4 shrink-0 text-accent" />}
        </Button>; })}
        <p className="text-[11px] text-muted-foreground">Gilt für die gewählte Stufe und alle höheren.</p>
      </div>)}
      {row('hazards', 'Gefahren', hazardsLabel(draft.hazards), <div role="group" aria-label="Gefahren" className="flex flex-wrap gap-1.5">
        {HAZARDS.map(h => { const on = draft.hazards.includes(h.id); const Icon = h.icon; return <Button variant="ghost" key={h.id} type="button" aria-pressed={on} onClick={() => toggleHazard(h.id)} className={chip(on)}><Icon className="size-4 shrink-0" />{h.label}</Button>; })}
      </div>)}
    </div>
    {noRegion && <p className="mt-2 text-xs text-muted-foreground">Bitte eine Gemeinde wählen.</p>}
    {noHazard && <p className="mt-2 text-xs text-muted-foreground">Bitte mindestens eine Gefahr wählen.</p>}
    {msg && <p role={msg.error ? 'alert' : 'status'} className={`mt-2 text-xs leading-relaxed ${msg.error ? 'text-destructive' : ''}`}>{msg.text}</p>}
  </>;
  const primary = 'h-auto whitespace-normal inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full bg-accent px-4 text-sm font-semibold text-accent-foreground transition-opacity disabled:cursor-not-allowed disabled:opacity-40';

  if (editing) {
    return shell(<>
      <p className="mt-1 text-xs text-muted-foreground">Einstellungen für dieses Gerät</p>
    </>, <>
      {form}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="ghost" type="button" disabled={busy || noRegion || noHazard} onClick={() => void save()} className={primary}>{busy ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <Check aria-hidden className="size-4" />}Speichern</Button>
        <Button variant="ghost" type="button" disabled={busy} onClick={() => { setEditing(false); setPanel(null); setMsg(null); }} className="inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-semibold hover:bg-foreground/[0.08]">Abbrechen</Button>
      </div>
      <Button variant="ghost" type="button" disabled={busy} onClick={() => void turnOff()} className="mt-2 min-h-9 text-xs font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground">Warnungen ausschalten</Button>
    </>);
  }

  // Flache Grundansicht: Auswahl in einer Zeile, das Formular klappt erst auf Wunsch auf (oder wenn noch keine Gemeinde feststeht).
  const open = adjust || noRegion || noHazard;
  return shell(null, <>
    {status === 'broken' && <p className="mt-2 text-xs leading-relaxed">Dieses Gerät erhält momentan keine Warnungen – bitte neu aktivieren.</p>}
    {!open && <Button variant="ghost" type="button" aria-expanded={false} data-testid="warning-signup-adjust" onClick={() => setAdjust(true)} className="grid h-auto min-h-9 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-2 whitespace-normal px-0 text-left text-xs">
      <span className="min-w-0 font-medium">{prefsSummary(names(draft.regionIds), draft.minLevel, draft.hazards)}</span>
      <span className="flex shrink-0 items-center gap-1 text-muted-foreground">Anpassen<ChevronDown aria-hidden className="size-4" /></span>
    </Button>}
    {open ? form : msg && <p role={msg.error ? 'alert' : 'status'} className={`mt-1 text-xs leading-relaxed ${msg.error ? 'text-destructive' : ''}`}>{msg.text}</p>}
    <div className={`flex ${open ? 'mt-3' : 'mt-1'}`}>
      <Button variant="ghost" type="button" disabled={busy || noRegion || noHazard} onClick={() => void activate()} className={primary}>{busy ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <BellRing aria-hidden className="size-4" />}Warnungen aktivieren</Button>
    </div>
  </>);
}
