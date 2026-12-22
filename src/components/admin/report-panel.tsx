import { Link } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { CalendarDays, Check, CloudSun, Copy, Eye, Globe2, Heading1, Moon, Pencil, Plus, RefreshCw, Save, Send, Sun, Trash2, TrendingUp, Undo2, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ReportTextFields } from './report-text-fields';
import { ReportHistory } from './report-history';
import { reportVersionInput, type ReportVersion } from '@/lib/report-versions';
import { WeatherReportArticle } from '@/components/weather-report-view';
import { discardWeatherReportDraft, getWeatherReport, getWeatherReportDraft, publishWeatherReport, restoreWeatherReportVersion, saveWeatherReportDraft } from '@/lib/weather-report.functions';
import { WEEKDAYS, copyFirstDayToForecast, copyFollowingDayText, defaultEdition, editionWeekday, followOutlookTitle, forecastProblem, joinForecast, nextWeekday, NIGHT_HEADING, reportDraftSchema, reportSchedule, reportSchema, reportTime, rollReport, rememberTexts, scheduleMatches, splitForecast, type ForecastBlock, type ReportDay, type ReportEdition, type ReportInput } from '@/lib/weather-report';

const EMPTY: ReportInput = { title: '', situation: '', forecast_title: '', forecast: '', outlook_title: '', days: [], trend: '' };
const label = 'mb-1.5 block text-sm font-semibold text-muted-foreground';
const field = 'text-lg leading-7 md:text-lg';
const CARRY_LIMIT_MS = 5 * 86400000;

function blocksOf(forecast: string): ForecastBlock[] {
  const blocks = splitForecast(forecast);
  return blocks.length ? blocks : [{ heading: '', text: '' }];
}

/** Ein Abschnitt des Berichts als eigene Karte mit Symbol, damit die Teile beim Schreiben klar getrennt sind. */
function Section({ icon: Icon, title, note, strong = false, children }: { icon: LucideIcon; title: string; note?: string; strong?: boolean; children: ReactNode }) {
  return <section aria-label={title} className={`overflow-hidden rounded-xl border bg-card text-card-foreground shadow-sm ${strong ? 'border-accent' : 'border-border'}`}>
    <header className="flex items-center gap-3 border-b border-border bg-muted px-4 py-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-accent-foreground"><Icon className="size-5" /></span>
      <div className="min-w-0"><h3 className="text-lg font-semibold leading-tight">{title}</h3>{note && <p className="text-sm text-muted-foreground">{note}</p>}</div>
    </header>
    <div className="space-y-4 p-4">{children}</div>
  </section>;
}

export default function ReportPanel({ password }: { password: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [form, setForm] = useState<ReportInput>(EMPTY);
  const [preview, setPreview] = useState(false);
  const [publishedAt, setPublishedAt] = useState('');
  const read = useServerFn(getWeatherReport);
  const publish = useServerFn(publishWeatherReport);
  const restore = useServerFn(restoreWeatherReportVersion);
  const readDraft = useServerFn(getWeatherReportDraft);
  const saveDraft = useServerFn(saveWeatherReportDraft);
  const discardDraft = useServerFn(discardWeatherReportDraft);
  const [draftAt, setDraftAt] = useState('');
  const [blocks, setBlocks] = useState<ForecastBlock[]>(() => blocksOf(''));
  const [edition, setEdition] = useState<ReportEdition>('evening');
  const [undo, setUndo] = useState<ReportInput | null>(null);
  const [rolled, setRolled] = useState('');
  // Alle in dieser Sitzung gesehenen Texte: ein Wechsel der Ausgabe und zurück verliert nichts.
  const remembered = useRef(new Map<string, string>());
  const qc = useQueryClient();

  // An unsaved text draft is not a credential; keep it on this device only.
  // Reihenfolge: veröffentlichter Stand, darüber der gespeicherte Entwurf, darüber nur neuere, noch ungesicherte Eingaben dieses Geräts.
  async function load() {
    const [result, stored] = await Promise.all([read(), readDraft({ data: { password } }).catch(() => ({ draft: null, saved_at: null }))]);
    let next = EMPTY; let published = ''; let local = false;
    if (result.report) { const { published_at, ...fields } = result.report; next = fields; published = published_at; }
    if (stored.draft) next = stored.draft;
    try {
      const localAt = localStorage.getItem('owt-report-draft-at');
      const newest = [published, stored.saved_at ?? ''].sort().at(-1) ?? '';
      const saved = reportDraftSchema.safeParse(JSON.parse(localStorage.getItem('owt-report-draft') ?? 'null'));
      if (saved.success && (!localAt || localAt > newest)) local = true;
      if (local && saved.success) next = { ...next, ...Object.fromEntries(Object.entries(saved.data).filter(([, value]) => value !== undefined)) };
    } catch { /* no local draft */ }
    // Ohne angefangenen Entwurf stellen sich die Wochentage von selbst auf die heutige Ausgabe um.
    // Zuerst der veröffentlichte Stand, darüber der Entwurf: fehlt im Entwurf ein Tag, kommt sein Text beim Umstellen zurück.
    remembered.current = rememberTexts(next, result.report ? rememberTexts(result.report) : new Map());
    const now = new Date(); const auto = defaultEdition(now);
    const schedule = reportSchedule(auto, editionWeekday(now, auto));
    if (!stored.draft && !local && !scheduleMatches(next, schedule)) {
      const carry = !!published && now.getTime() - Date.parse(published) < CARRY_LIMIT_MS;
      setUndo(next); setRolled(describe(auto, now));
      next = rollReport(next, schedule, carry); setEdition(auto);
    } else { setUndo(null); setRolled(''); setEdition(splitForecast(next.forecast).some(block => block.heading === NIGHT_HEADING) ? 'evening' : auto); }
    setForm(next); setBlocks(blocksOf(next.forecast)); setPublishedAt(published); setDraftAt(stored.saved_at ?? '');
  }

  function describe(target: ReportEdition, now: Date) {
    return `${target === 'evening' ? 'Abend-Ausgabe' : 'Tages-Ausgabe'} vom ${WEEKDAYS[editionWeekday(now, target)]}`;
  }

  /** Stellt Überschriften und Tage auf die gewählte Ausgabe um; Texte wandern mit ihrem Wochentag. */
  function applyEdition(target: ReportEdition) {
    const now = new Date();
    const next = rollReport(form, reportSchedule(target, editionWeekday(now, target)), true, rememberTexts(form, remembered.current));
    setUndo(form); setRolled(describe(target, now)); setEdition(target);
    update(next); setBlocks(blocksOf(next.forecast));
  }

  function undoRoll() {
    if (!undo) return;
    update(undo); setBlocks(blocksOf(undo.forecast)); setUndo(null); setRolled('');
  }

  function updateBlocks(next: ForecastBlock[]) {
    setBlocks(next); update({ forecast: joinForecast(next) });
  }
  function updateBlock(index: number, patch: Partial<ForecastBlock>) {
    updateBlocks(blocks.map((block, i) => i === index ? { ...block, ...patch } : block));
  }
  function setDays(days: ReportDay[]) {
    update({ days, outlook_title: followOutlookTitle(form.outlook_title, days) });
  }
  useEffect(() => { void load(); }, [password]); // eslint-disable-line react-hooks/exhaustive-deps

  function clearLocal() {
    try { localStorage.removeItem('owt-report-draft'); localStorage.removeItem('owt-report-draft-at'); } catch { /* storage unavailable */ }
  }

  async function storeDraft() {
    setBusy(true); setError(''); setSuccess('');
    try {
      const { saved_at } = await saveDraft({ data: { ...form, password } });
      setDraftAt(saved_at); clearLocal();
      setSuccess('Entwurf gespeichert. Er ist noch nicht veröffentlicht.');
    } catch (err) { setError(err instanceof Error ? err.message : 'Der Entwurf konnte nicht gespeichert werden. Dein Text bleibt erhalten.'); }
    finally { setBusy(false); }
  }

  async function dropDraft() {
    if (!window.confirm('Entwurf verwerfen und zum veröffentlichten Stand zurückkehren?')) return;
    setBusy(true); setError(''); setSuccess('');
    try { await discardDraft({ data: { password } }); clearLocal(); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Der Entwurf konnte nicht verworfen werden.'); }
    finally { setBusy(false); }
  }

  function update(patch: Partial<ReportInput>) {
    setSuccess('');
    setForm(previous => {
      const next = { ...previous, ...patch };
      try { localStorage.setItem('owt-report-draft', JSON.stringify(next)); localStorage.setItem('owt-report-draft-at', new Date().toISOString()); } catch { /* storage full */ }
      return next;
    });
  }

  function updateDay(index: number, patch: Partial<ReportDay>) {
    update({ days: form.days.map((day, i) => i === index ? { ...day, ...patch } : day) });
  }

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setSuccess('');
    const problem = forecastProblem(blocks);
    if (problem) { setError(problem); setBusy(false); return; }
    if (form.days.length < 4 || form.days.slice(0, 4).some(day => !day.text.trim())) { setError('Die Aussichten brauchen vier Tage mit Text. Bitte die fehlenden Tage ausfüllen.'); setBusy(false); return; }
    const parsed = reportSchema.safeParse(form);
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? 'Bitte alle Felder ausfüllen.'); setBusy(false); return; }
    try {
      const saved = await publish({ data: { ...parsed.data, password } });
      const { published_at, ...fields } = saved;
      setForm(fields); setBlocks(blocksOf(fields.forecast)); setUndo(null); setRolled(''); setPublishedAt(published_at);
      clearLocal(); setDraftAt('');
      await qc.invalidateQueries({ queryKey: ['weather-report'] });
      await qc.invalidateQueries({ queryKey: ['admin', 'report-versions'] });
      setSuccess('Veröffentlicht. Der Wetterbericht ist jetzt auf der Startseite sichtbar.');
    } catch (err) { setError(err instanceof Error ? err.message : 'Veröffentlichung fehlgeschlagen. Dein Text bleibt erhalten.'); }
    finally { setBusy(false); }
  }

  function adoptVersion(version: ReportVersion): boolean {
    if (!window.confirm('Diese Version ins Formular übernehmen? Die jetzigen Eingaben werden ersetzt. Es wird nichts veröffentlicht.')) return false;
    const next = reportVersionInput(version);
    update(next); setBlocks(blocksOf(next.forecast)); setPreview(false); setUndo(null); setRolled('');
    remembered.current = rememberTexts(next);
    setSuccess('Frühere Version übernommen. Du kannst sie bearbeiten, als Entwurf speichern oder veröffentlichen.');
    return true;
  }

  async function restoreVersion(version: ReportVersion): Promise<boolean> {
    if (!window.confirm(`Wetterbericht vom ${reportTime(version.published_at)} wieder veröffentlichen? Der aktuelle Bericht und deine Eingaben werden ersetzt. Der bisher veröffentlichte Stand bleibt im Verlauf.`)) return false;
    setBusy(true); setError(''); setSuccess('');
    try {
      const saved = await restore({ data: { password, id: version.id } });
      const { published_at, ...fields } = saved;
      setForm(fields); setBlocks(blocksOf(fields.forecast)); setUndo(null); setRolled(''); setPublishedAt(published_at); setPreview(false);
      remembered.current = rememberTexts(fields);
      clearLocal(); setDraftAt('');
      await Promise.all([qc.invalidateQueries({ queryKey: ['weather-report'] }), qc.invalidateQueries({ queryKey: ['admin', 'report-versions'] })]);
      setSuccess('Frühere Version wieder veröffentlicht. Der bisherige Bericht bleibt im Verlauf.');
      return true;
    } catch (err) { setError(err instanceof Error ? err.message : 'Zurücksetzen fehlgeschlagen. Dein Text bleibt erhalten.'); return false; }
    finally { setBusy(false); }
  }

  const editionDay = WEEKDAYS[editionWeekday(new Date(), edition)];
  return <div className="mx-auto max-w-3xl px-4 pb-28 pt-5 sm:px-8">
    <nav className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-2xl font-semibold">Wetterbericht</h2>
      <Button variant="outline" onClick={() => setPreview(v => !v)}>{preview ? <Pencil /> : <Eye />}{preview ? 'Bearbeiten' : 'Vorschau'}</Button>
    </nav>
    <div className="mb-5 space-y-1 text-sm text-muted-foreground">
      {publishedAt && <p>Zuletzt veröffentlicht: {reportTime(publishedAt)}</p>}
      {draftAt && <p className="flex flex-wrap items-center gap-x-3 gap-y-1"><span className="font-semibold text-foreground">Entwurf gespeichert: {reportTime(draftAt)} – noch nicht veröffentlicht</span><button type="button" disabled={busy} onClick={dropDraft} className="underline underline-offset-2">Entwurf verwerfen</button></p>}
    </div>
    <ReportHistory password={password} busy={busy} onAdopt={adoptVersion} onRestore={restoreVersion} />
    {preview ? <WeatherReportArticle report={{ ...form, published_at: publishedAt || new Date().toISOString() }} unavailable={false} /> : <form id="report-form" onSubmit={submit} className="space-y-6">
      {rolled && undo && <div role="status" className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-accent bg-card px-4 py-3 text-sm">
        <p className="min-w-0"><span className="font-semibold">Wochentage umgestellt: {rolled}.</span> Die Texte sind mit ihrem Wochentag mitgewandert, leere Felder sind neu.</p>
        <Button type="button" variant="outline" size="sm" onClick={undoRoll}><Undo2 />Rückgängig</Button>
      </div>}

      <Section icon={Heading1} title="Titel" note="Erscheint gross auf der Startseite, mit deinem Foto und Namen." strong>
        <div>
          <label htmlFor="report-title" className="sr-only">Titel</label>
          <Input id="report-title" value={form.title} maxLength={160} required placeholder="Zäher Hochnebel am See" onChange={e => update({ title: e.target.value })} className="h-14 text-xl font-semibold md:text-xl" />
          <p className="mt-1 text-right text-xs tabular-nums text-muted-foreground">{form.title.length} / 160</p>
        </div>
      </Section>

      <Section icon={Globe2} title="Allgemeine Lage" note="Die Druckkarte von Europa erscheint automatisch unter diesem Text.">
        <div><label htmlFor="report-situation" className="sr-only">Allgemeine Lage</label><Textarea id="report-situation" rows={5} value={form.situation} maxLength={6000} onChange={e => update({ situation: e.target.value })} className={field} /></div>
      </Section>

      <Section icon={CloudSun} title="Prognose" note="Die fette Überschrift steht für die Leser direkt vor deinem Text, in derselben Zeile.">
        <div className="rounded-lg border border-border bg-muted p-3">
          <p className="text-sm font-semibold">Ausgabe vom {editionDay}</p>
          <div role="group" aria-label="Ausgabe" className="mt-2 grid grid-cols-2 gap-2">
            <Button type="button" variant={edition === 'evening' ? 'default' : 'outline'} aria-pressed={edition === 'evening'} onClick={() => applyEdition('evening')} className="h-11"><Moon />Abend</Button>
            <Button type="button" variant={edition === 'day' ? 'default' : 'outline'} aria-pressed={edition === 'day'} onClick={() => applyEdition('day')} className="h-11"><Sun />Tagsüber</Button>
          </div>
          <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <p className="min-w-0 text-sm text-muted-foreground">{edition === 'evening' ? 'Abend und Nacht, dazu der Folgetag.' : 'Nur der laufende Tag, etwa für eine Aktualisierung am Morgen.'} Überschriften bleiben frei änderbar.</p>
            <Button type="button" variant="ghost" size="sm" onClick={() => applyEdition(edition)} title="Überschriften und Wochentage neu auf heute ausrichten"><RefreshCw />Wochentage neu setzen</Button>
          </div>
        </div>

        <div><label htmlFor="report-forecast-title" className={label}>Überschrift der Prognose</label><Input id="report-forecast-title" value={form.forecast_title} maxLength={120} placeholder="Prognose bis Samstagabend" onChange={e => update({ forecast_title: e.target.value })} className="h-12 text-lg font-semibold md:text-lg" /></div>

        {blocks.map((block, i) => <div key={i} className="rounded-lg border border-l-4 border-border border-l-accent bg-background p-3">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
            <div><label htmlFor={`report-block-${i}`} className={label}>Block {i + 1}: fette Überschrift</label><Input id={`report-block-${i}`} value={block.heading} maxLength={80} placeholder="Ohne Überschrift" onChange={e => updateBlock(i, { heading: e.target.value.replace(/\*/g, '') })} className="h-12 text-lg font-bold md:text-lg" /></div>
            <Button type="button" variant="outline" size="icon" className="size-11" disabled={blocks.length < 2} aria-label={`Block ${i + 1} entfernen`} title="Block entfernen" onClick={() => updateBlocks(blocks.filter((_, j) => j !== i))}><Trash2 /></Button>
          </div>
          <ReportTextFields id={`report-block-text-${i}`} name={`Block ${i + 1}`} text={block.text} maxLength={Math.max(block.text.length, 7800 - joinForecast(blocks.filter((_, j) => j !== i)).length)} onChange={text => updateBlock(i, { text })} />
          {i === blocks.length - 1 && <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mt-2 w-full"
            disabled={!form.days[0]}
            aria-label="Prognose: Folgetag übernehmen"
            title={form.days[0] ? 'Text des ersten Aussichtstags in diesen Block übernehmen.' : 'Zuerst einen Aussichtstag hinzufügen.'}
            onClick={() => updateBlock(i, { text: copyFirstDayToForecast(form.days, block.text) })}
          ><Copy />Folgetag übernehmen</Button>}
        </div>)}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {blocks.length < 4 && <Button type="button" variant="outline" onClick={() => updateBlocks([...blocks, { heading: '', text: '' }])}><Plus />Block hinzufügen</Button>}
          <p className="text-sm text-muted-foreground">Leerzeile = neuer Absatz. **Wort** erscheint fett.</p>
        </div>
      </Section>

      <Section icon={CalendarDays} title="Aussichten" note="Vier Folgetage sind Pflicht; die Wochentage rücken von selbst nach.">
        <div><label htmlFor="report-outlook-title" className={label}>Überschrift der Aussichten</label><Input id="report-outlook-title" value={form.outlook_title} maxLength={120} placeholder="Aussichten bis Mittwoch" onChange={e => update({ outlook_title: e.target.value })} className="h-12 text-lg font-semibold md:text-lg" /></div>
        <datalist id="report-weekdays">{WEEKDAYS.map(day => <option key={day} value={day} />)}</datalist>
        {form.days.map((day, i) => <div key={i} className="rounded-lg border border-border bg-background p-3">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
            <div><label htmlFor={`report-day-${i}`} className={label}>Tag {i + 1}</label><Input id={`report-day-${i}`} list="report-weekdays" value={day.label} maxLength={60} placeholder="Wochentag wählen oder selber schreiben" onChange={e => updateDay(i, { label: e.target.value })} className="h-12 text-lg font-bold md:text-lg" /></div>
            <Button type="button" variant="outline" size="icon" className="size-11" disabled={form.days.length <= 4} aria-label={`Tag ${i + 1} entfernen`} title={form.days.length <= 4 ? 'Vier Tage sind Pflicht.' : 'Tag entfernen'} onClick={() => setDays(form.days.filter((_, j) => j !== i))}><Trash2 /></Button>
          </div>
          <ReportTextFields id={`report-day-text-${i}`} name={`Tag ${i + 1}`} text={day.text} maxLength={4000} onChange={text => updateDay(i, { text })} />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mt-2 w-full"
            disabled={!form.days[i + 1]}
            aria-label={`Tag ${i + 1}: Folgetag übernehmen`}
            title={form.days[i + 1] ? 'Text des Folgetags übernehmen; der Wochentag bleibt erhalten.' : 'Beim letzten Tag gibt es keinen Folgetag.'}
            onClick={() => update({ days: copyFollowingDayText(form.days, i) })}
          ><Copy />Folgetag übernehmen</Button>
        </div>)}
        {form.days.length < 10 && <Button type="button" variant="outline" onClick={() => setDays([...form.days, { label: nextWeekday(form.days, new Date()), text: '' }])}><Plus />Tag hinzufügen</Button>}
      </Section>

      <Section icon={TrendingUp} title="Trend für die Folgetage" note="Kurzer Ausblick über die Aussichten hinaus; darf leer bleiben.">
        <div><label htmlFor="report-trend" className="sr-only">Trend für die Folgetage</label><Textarea id="report-trend" rows={3} value={form.trend} maxLength={4000} onChange={e => update({ trend: e.target.value })} className={field} /></div>
      </Section>
    </form>}
    {error && <p role="alert" className="mt-5 text-sm text-destructive">{error}</p>}
    {success && <div role="status" className="mt-5 flex items-start gap-2 text-sm text-accent"><Check className="size-5 shrink-0" /><div>{success}{success.startsWith('Veröffentlicht') && <Button asChild variant="link" className="mt-2 block px-0"><Link to="/wetterbericht">Wetterbericht ansehen</Link></Button>}</div></div>}
    <footer className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-background/95 p-4 backdrop-blur">
      <div className="mx-auto grid max-w-3xl grid-cols-2 gap-3">
        <Button type="button" variant="outline" disabled={busy} onClick={storeDraft} className="h-12 w-full"><Save />Entwurf speichern</Button>
        <Button form="report-form" type="submit" disabled={busy || preview} className="h-12 w-full bg-accent text-accent-foreground"><Send />Veröffentlichen</Button>
      </div>
    </footer>
  </div>;
}