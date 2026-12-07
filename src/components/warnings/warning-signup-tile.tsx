/**
 * Startseiten-Kachel «Deine lokalen Wetterwarnungen»: kurzer Einstieg in das bestehende Warn-Abo
 * (gleicher Service Worker, gleiche Abo-Tabelle wie die Warnkarte). Fragt nie von selbst nach Berechtigungen.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { BellRing, Check, ChevronDown, Loader2, X } from 'lucide-react';
import { HAZARDS, LEVELS, REGIONS, type HazardId, type WarnLevel } from '@/lib/warnings-config';
import { bufToB64, detectPushEnv, urlBase64ToUint8Array, type PushEnv } from '@/components/warnings/push-opt-in';
import { getPushPublicKey, getPushSubscription, removePushSubscription, savePushSubscription } from '@/lib/warnings.functions';
import { readHomeLocation } from '@/lib/home-location';
import { regionIdForPoint } from '@/lib/warnings-lookup';
import { DEFAULT_MIN_LEVEL, HAZARD_IDS, hazardsLabel, normalizeHazards, prefsSummary, regionsLabel } from '@/lib/push-prefs';

const HIDDEN_KEY = 'owt-warn-signup-hidden';
const REGION_IDS = REGIONS.map(r => r.id);
const SW = '/push-sw.js';
const WARN_LEVELS: WarnLevel[] = [1, 2, 3];

type Prefs = { regionIds: string[]; minLevel: WarnLevel; hazards: HazardId[] };
/** unknown: Abo vorhanden, aber nicht prüfbar – dann lieber nichts zeigen als Einstellungen überschreiben. */
type Status = 'loading' | 'unknown' | 'off' | 'active' | 'broken';
type Panel = 'region' | 'level' | 'hazards';

const names = (ids: readonly string[]) => REGIONS.filter(r => ids.includes(r.id)).map(r => r.name);
const levelDot = (level: WarnLevel) => <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: LEVELS[level].color }} />;

export function WarningSignupTile({ regionId, className = '' }: { regionId: string | null; className?: string }) {
  const savePush = useServerFn(savePushSubscription);
  const readPush = useServerFn(getPushSubscription);
  const removePush = useServerFn(removePushSubscription);
  const readKey = useServerFn(getPushPublicKey);
  const [env, setEnv] = useState<PushEnv | null>(null);
  const [supported, setSupported] = useState(false);
  const [framed, setFramed] = useState(false);
  const [status, setStatus] = useState<Status>('loading');
  const [hidden, setHidden] = useState(false);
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
    try { setHidden(window.localStorage.getItem(HIDDEN_KEY) === '1'); } catch { /* ohne Speicher bleibt die Kachel sichtbar */ }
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
          setDraft(prefs);
          setRegionTouched(true);
        }
        // Aktiv nur mit Abo auf dem Server und erlaubten Benachrichtigungen.
        setStatus(info.found && Notification.permission === 'granted' ? 'active' : 'broken');
      } catch {
        if (alive) setStatus('unknown');
      }
    })();
    return () => { alive = false; };
  }, [readPush]);

  // Vorauswahl folgt dem Ort der Startseite, bis jemand die Gemeinde selbst wählt; sie löst kein Abo aus.
  // Ohne Ort der Startseite (Desktop) gilt der zuletzt gespeicherte Ort; eine Standortabfrage löst die Kachel nie aus.
  useEffect(() => {
    if (status !== 'off' || regionTouched) return;
    let id = regionId;
    if (!id) {
      try {
        const last = readHomeLocation(window.localStorage, Date.now());
        id = last ? regionIdForPoint(last.lat, last.lon) : null;
      } catch { id = null; }
    }
    setDraft(d => ({ ...d, regionIds: id && REGION_IDS.includes(id) ? [id] : [] }));
  }, [regionId, status, regionTouched]);

  if (!env || status === 'loading' || status === 'unknown') return null;

  const dismiss = () => {
    setHidden(true);
    try { window.localStorage.setItem(HIDDEN_KEY, '1'); } catch { /* gilt dann nur für diesen Besuch */ }
  };
  const shell = (intro: ReactNode, body: ReactNode, closable: boolean) => <section aria-label="Deine lokalen Wetterwarnungen" data-testid="warning-signup" className={`weather-dark rounded-lg border border-border bg-card px-4 py-3 text-foreground shadow-lg ${className}`}>
    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3">
      <span className="grid size-9 place-items-center rounded-full bg-foreground/[0.08] text-accent"><BellRing aria-hidden className="size-5" /></span>
      <div className="min-w-0">
        <h2 className="text-base font-semibold leading-tight">Deine lokalen Wetterwarnungen</h2>
        {intro}
      </div>
      {closable && <button type="button" onClick={dismiss} aria-label="Hinweis ausblenden" className="-m-2 grid size-11 place-items-center rounded-full text-muted-foreground hover:text-foreground"><X aria-hidden className="size-4" /></button>}
    </div>
    {body}
  </section>;

  if (status === 'active' && saved && !editing) {
    return shell(<>
      <p className="mt-1 flex items-center gap-1.5 text-sm font-medium"><Check aria-hidden className="size-4 shrink-0 text-accent" />Warnungen aktiv</p>
      <p data-testid="warning-signup-summary" className="mt-0.5 text-xs text-muted-foreground">{prefsSummary(names(saved.regionIds), saved.minLevel, saved.hazards)}</p>
      {msg && !msg.error && <p role="status" className="mt-1 text-xs">{msg.text}</p>}
    </>, <button type="button" onClick={() => { setDraft(saved); setEditing(true); setPanel(null); setMsg(null); }} className="mt-3 inline-flex min-h-9 items-center rounded-full border border-border bg-foreground/[0.06] px-3 text-xs font-semibold hover:bg-foreground/[0.12]">Einstellungen</button>, false);
  }

  if (hidden && status !== 'active') return null;

  // Geräte, auf denen eine Aktivierung hier nicht möglich ist: ein ruhiger Hinweis statt eines Formulars.
  const blocker = env.isIos && !env.standalone ? 'ios' : env.browser === 'inapp' ? 'inapp' : !supported ? (env.isIos ? 'ios' : framed ? 'framed' : 'none') : null;
  if (blocker === 'none') return null;
  if (blocker) {
    return shell(<>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Rechtzeitig informiert, wenn in deiner Gemeinde Wettergefahren drohen.</p>
    </>, <>
      {blocker === 'ios' && <>
        <button type="button" aria-expanded={helpOpen} onClick={() => setHelpOpen(v => !v)} className="mt-2 flex min-h-9 items-center gap-1.5 text-left text-xs font-semibold">So geht es auf dem iPhone<ChevronDown aria-hidden className={`size-4 shrink-0 transition-transform ${helpOpen ? 'rotate-180' : ''}`} /></button>
        {helpOpen && <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-xs leading-relaxed text-muted-foreground">
          <li>In Safari auf das Teilen-Symbol tippen.</li>
          <li>«Zum Home-Bildschirm» wählen und hinzufügen.</li>
          <li>Die App vom Home-Bildschirm öffnen und hier «Warnungen aktivieren» antippen.</li>
        </ol>}
      </>}
      {blocker === 'inapp' && <p className="mt-2 text-xs leading-relaxed">Bitte die Seite in Safari, Chrome, Edge oder Firefox öffnen – in App-Browsern sind Warn-Meldungen nicht möglich.</p>}
      {blocker === 'framed' && <p className="mt-2 text-xs leading-relaxed">In dieser Vorschau sind Warn-Meldungen nicht möglich – bitte oberthurgauerwetter.ch direkt öffnen.</p>}
    </>, true);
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
    } catch {
      setMsg({ text: 'Ausschalten fehlgeschlagen.', error: true });
    } finally {
      setBusy(false);
    }
  }

  const chip = (on: boolean) => `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${on ? 'border-accent bg-accent text-accent-foreground' : 'border-border bg-foreground/[0.05] hover:bg-foreground/[0.1]'}`;
  const row = (id: Panel, label: string, value: ReactNode, body: ReactNode) => <div className="border-t border-border first:border-t-0">
    <button type="button" aria-expanded={panel === id} onClick={() => setPanel(p => p === id ? null : id)} className="grid min-h-11 w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3 text-left text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="flex min-w-0 items-center justify-end gap-1.5 font-medium"><span className="min-w-0 truncate">{value}</span></span>
      <ChevronDown aria-hidden className={`size-4 shrink-0 text-muted-foreground transition-transform ${panel === id ? 'rotate-180' : ''}`} />
    </button>
    {panel === id && <div className="px-3 pb-3">{body}</div>}
  </div>;
  const toggleRegion = (id: string) => { setRegionTouched(true); setDraft(d => ({ ...d, regionIds: d.regionIds.includes(id) ? d.regionIds.filter(x => x !== id) : [...d.regionIds, id] })); };
  const toggleHazard = (id: HazardId) => setDraft(d => ({ ...d, hazards: d.hazards.includes(id) ? d.hazards.filter(x => x !== id) : HAZARD_IDS.filter(x => x === id || d.hazards.includes(x)) }));

  const form = <>
    <div className="mt-3 overflow-hidden rounded-xl border border-border bg-foreground/[0.04]">
      {row('region', 'Gemeinde', regionsLabel(names(draft.regionIds)), <div role="group" aria-label="Gemeinden" className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto">
        {REGIONS.map(r => { const on = draft.regionIds.includes(r.id); return <button key={r.id} type="button" aria-pressed={on} onClick={() => toggleRegion(r.id)} className={chip(on)}>{on && <Check aria-hidden className="size-3.5" />}{r.name}</button>; })}
      </div>)}
      {row('level', 'Warnstufe', <span className="flex items-center gap-1.5">{levelDot(draft.minLevel)}Ab Stufe {draft.minLevel}</span>, <div role="radiogroup" aria-label="Warnstufe" className="grid gap-1.5">
        {WARN_LEVELS.map(level => { const on = draft.minLevel === level; return <button key={level} type="button" role="radio" aria-checked={on} onClick={() => setDraft(d => ({ ...d, minLevel: level }))} className={`flex min-h-11 items-center gap-2 rounded-lg border px-3 text-left text-xs font-medium ${on ? 'border-accent bg-foreground/[0.12]' : 'border-border bg-foreground/[0.05] hover:bg-foreground/[0.1]'}`}>
          {levelDot(level)}<span className="min-w-0 flex-1">Ab {LEVELS[level].label}</span>{on && <Check aria-hidden className="size-4 shrink-0 text-accent" />}
        </button>; })}
        <p className="text-[11px] text-muted-foreground">Gilt für die gewählte Stufe und alle höheren.</p>
      </div>)}
      {row('hazards', 'Gefahren', hazardsLabel(draft.hazards), <div role="group" aria-label="Gefahren" className="flex flex-wrap gap-1.5">
        {HAZARDS.map(h => { const on = draft.hazards.includes(h.id); const Icon = h.icon; return <button key={h.id} type="button" aria-pressed={on} onClick={() => toggleHazard(h.id)} className={chip(on)}><Icon className="size-4 shrink-0" />{h.label}</button>; })}
      </div>)}
    </div>
    {noRegion && <p className="mt-2 text-xs text-muted-foreground">Bitte eine Gemeinde wählen.</p>}
    {noHazard && <p className="mt-2 text-xs text-muted-foreground">Bitte mindestens eine Gefahr wählen.</p>}
    {msg && <p role={msg.error ? 'alert' : 'status'} className={`mt-2 text-xs leading-relaxed ${msg.error ? 'text-destructive' : ''}`}>{msg.text}</p>}
  </>;
  const primary = 'inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full bg-accent px-4 text-sm font-semibold text-accent-foreground transition-opacity disabled:cursor-not-allowed disabled:opacity-40';

  if (editing) {
    return shell(<>
      <p className="mt-1 text-xs text-muted-foreground">Einstellungen für dieses Gerät</p>
    </>, <>
      {form}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={busy || noRegion || noHazard} onClick={() => void save()} className={primary}>{busy ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <Check aria-hidden className="size-4" />}Speichern</button>
        <button type="button" disabled={busy} onClick={() => { setEditing(false); setPanel(null); setMsg(null); }} className="inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-semibold hover:bg-foreground/[0.08]">Abbrechen</button>
      </div>
      <button type="button" disabled={busy} onClick={() => void turnOff()} className="mt-2 min-h-9 text-xs font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground">Warnungen ausschalten</button>
    </>, false);
  }

  // Flache Grundansicht: Auswahl in einer Zeile, das Formular klappt erst auf Wunsch auf (oder wenn noch keine Gemeinde feststeht).
  const open = adjust || noRegion || noHazard;
  return shell(<>
    <p className="mt-0.5 text-xs leading-snug text-muted-foreground">Rechtzeitig informiert, wenn in deiner Gemeinde Wettergefahren drohen.</p>
  </>, <>
    {status === 'broken' && <p className="mt-2 text-xs leading-relaxed">Dieses Gerät erhält momentan keine Warnungen – bitte neu aktivieren.</p>}
    {!open && <button type="button" aria-expanded={false} data-testid="warning-signup-adjust" onClick={() => setAdjust(true)} className="mt-2 grid min-h-9 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-2 text-left text-xs">
      <span className="min-w-0 truncate font-medium">{prefsSummary(names(draft.regionIds), draft.minLevel, draft.hazards)}</span>
      <span className="flex shrink-0 items-center gap-1 text-muted-foreground">Anpassen<ChevronDown aria-hidden className="size-4" /></span>
    </button>}
    {open ? form : msg && <p role={msg.error ? 'alert' : 'status'} className={`mt-1 text-xs leading-relaxed ${msg.error ? 'text-destructive' : ''}`}>{msg.text}</p>}
    <div className={`flex ${open ? 'mt-3' : 'mt-1'}`}>
      <button type="button" disabled={busy || noRegion || noHazard} onClick={() => void activate()} className={primary}>{busy ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <BellRing aria-hidden className="size-4" />}Warnungen aktivieren</button>
    </div>
  </>, true);
}
