import { z } from 'zod';

export const REPORT_AUTHOR = 'Bruno Rutishauser';
export const WEEKDAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'] as const;

const daySchema = z.object({
  label: z.string().trim().min(1, 'Bitte bei jedem Tag der Aussichten einen Wochentag angeben.').max(60),
  text: z.string().trim().min(1, 'Bitte bei jedem Tag der Aussichten einen Text eingeben.').max(4000),
});

export const reportSchema = z.object({
  title: z.string().trim().min(1, 'Bitte einen Titel eingeben.').max(160),
  situation: z.string().trim().max(6000),
  forecast_title: z.string().trim().max(120),
  forecast: z.string().trim().min(1, 'Bitte die Prognose eingeben.').max(8000),
  outlook_title: z.string().trim().max(120),
  days: z.array(daySchema).min(4, 'Die Aussichten brauchen vier Tage mit Text.').max(10, 'Höchstens zehn Tage in den Aussichten.'),
  trend: z.string().trim().max(4000),
});
export type ReportInput = z.infer<typeof reportSchema>;
export type ReportDay = ReportInput['days'][number];
export type WeatherReport = ReportInput & { published_at: string };

/** Übernimmt nur den Text des Folgetags; Wochentag und übrige Tage bleiben unverändert. */
export function copyFollowingDayText(days: readonly ReportDay[], index: number): ReportDay[] {
  const following = days[index + 1];
  if (!following || !days[index]) return [...days];
  return days.map((day, i) => i === index ? { ...day, text: following.text } : day);
}

/** Übernimmt den ersten Aussichtstag in die heutige Prognose; ohne Aussichtstag bleibt der Text erhalten. */
export function copyFirstDayToForecast(days: readonly ReportDay[], forecast: string): string {
  return days[0]?.text ?? forecast;
}

/** Entwürfe dürfen unvollständig sein, aber nie länger als der Bericht; geprüft wird erst beim Veröffentlichen. */
export const reportDraftSaveSchema = z.object({
  title: z.string().max(160), situation: z.string().max(6000), forecast_title: z.string().max(120), forecast: z.string().max(8000),
  outlook_title: z.string().max(120), days: z.array(z.object({ label: z.string().max(60), text: z.string().max(4000) })).max(10), trend: z.string().max(4000),
});
export const reportDraftSchema = reportDraftSaveSchema.partial();

/** Gespeicherte Tage stammen aus einem JSON-Feld: nur vollständige Einträge übernehmen. */
export function reportDays(value: unknown): ReportDay[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap(day => { const parsed = daySchema.safeParse(day); return parsed.success ? [parsed.data] : []; });
}

/** Vorschlag für den nächsten Tag der Aussichten: der Wochentag nach dem letzten Eintrag, sonst morgen. */
export function nextWeekday(days: readonly { label: string }[], today: Date): string {
  const last = days.at(-1)?.label.trim().toLowerCase();
  const lastIndex = WEEKDAYS.findIndex(day => day.toLowerCase() === last);
  if (lastIndex >= 0) return WEEKDAYS[(lastIndex + 1) % 7]!;
  if (days.length) return '';
  const name = new Intl.DateTimeFormat('de-CH', { timeZone: 'Europe/Zurich', weekday: 'long' }).format(today);
  const todayIndex = WEEKDAYS.findIndex(day => day === name);
  return todayIndex >= 0 ? WEEKDAYS[(todayIndex + 1) % 7]! : '';
}

export function reportTime(iso: string) {
  return new Intl.DateTimeFormat('de-CH', { timeZone: 'Europe/Zurich', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
}
export function reportTimeLong(iso: string) {
  return `${new Intl.DateTimeFormat('de-CH', { timeZone: 'Europe/Zurich', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))} Uhr`;
}

// ---- Redaktionsablauf: Prognoseblöcke und automatische Wochentage ----

export type ForecastBlock = { heading: string; text: string };
export type ReportEdition = 'evening' | 'day';
export type ReportSchedule = { forecast_title: string; headings: string[]; dayLabels: string[]; outlook_title: string };
export const NIGHT_HEADING = 'Am Abend und in der Nacht';
export const OUTLOOK_DAYS = 4;

/** Ein Absatz, der nur aus **fett** besteht, ist die Überschrift eines Prognoseblocks. */
const HEADING = /^\*\*([^*\n]+)\*\*$/;
export function forecastHeading(paragraph: string): string | null {
  return HEADING.exec(paragraph.trim())?.[1]?.trim() ?? null;
}

/** Zerlegt den gespeicherten Prognosetext in Blöcke; Text vor der ersten Überschrift bleibt ein Block ohne Überschrift. */
export function splitForecast(text: string): ForecastBlock[] {
  const blocks: { heading: string; parts: string[] }[] = [];
  for (const paragraph of text.split(/\n\s*\n/)) {
    if (!paragraph.trim()) continue;
    const heading = forecastHeading(paragraph);
    if (heading !== null) blocks.push({ heading, parts: [] });
    else { if (!blocks.length) blocks.push({ heading: '', parts: [] }); blocks.at(-1)!.parts.push(paragraph.trim()); }
  }
  return blocks.map(block => ({ heading: block.heading, text: block.parts.join('\n\n') }));
}

/** Fügt die Blöcke zu dem einen Prognosetext zusammen, den die Leser sehen. */
export function joinForecast(blocks: readonly ForecastBlock[]): string {
  return blocks.flatMap(block => {
    const heading = block.heading.trim(); const text = block.text.trim();
    return [...(heading ? [`**${heading}**`] : []), ...(text ? [text] : [])];
  }).join('\n\n');
}

/** Ein Block mit Überschrift braucht Text, sonst stünde die Überschrift allein im Bericht. */
export function forecastProblem(blocks: readonly ForecastBlock[]): string | null {
  const empty = blocks.find(block => block.heading.trim() && !block.text.trim());
  return empty ? `Bitte bei «${empty.heading.trim()}» einen Text eingeben oder den Block entfernen.` : null;
}

function zurich(now: Date) {
  const parts = new Intl.DateTimeFormat('de-CH', { timeZone: 'Europe/Zurich', weekday: 'long', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const name = parts.find(part => part.type === 'weekday')?.value ?? '';
  return { weekday: Math.max(0, WEEKDAYS.findIndex(day => day === name)), hour: Number(parts.find(part => part.type === 'hour')?.value ?? 12) };
}

/** Standard: ab dem Nachmittag (und bis in die frühen Morgenstunden) Abend-Ausgabe, sonst Tages-Ausgabe. */
export function defaultEdition(now: Date): ReportEdition {
  const { hour } = zurich(now);
  return hour >= 15 || hour < 4 ? 'evening' : 'day';
}

/** Wochentag (0 = Montag), auf den sich die Ausgabe bezieht; nach Mitternacht gehört die Abend-Ausgabe noch zum Vortag. */
export function editionWeekday(now: Date, edition: ReportEdition): number {
  const { weekday, hour } = zurich(now);
  return edition === 'evening' && hour < 4 ? (weekday + 6) % 7 : weekday;
}

/** Überschriften einer Ausgabe: abends Nacht + Folgetag, tagsüber nur der laufende Tag; danach vier Aussichtstage. */
export function reportSchedule(edition: ReportEdition, weekday: number): ReportSchedule {
  const name = (offset: number) => WEEKDAYS[(weekday + offset) % 7]!;
  const last = edition === 'evening' ? 1 : 0;
  const dayLabels = Array.from({ length: OUTLOOK_DAYS }, (_, i) => name(last + 1 + i));
  return {
    forecast_title: `Prognose bis ${name(last)}abend`,
    headings: edition === 'evening' ? [NIGHT_HEADING, `Am ${name(1)}`] : [`Heute ${name(0)}`],
    dayLabels,
    outlook_title: `Aussichten bis ${dayLabels.at(-1)!}`,
  };
}

function weekdayOf(label: string): string | null {
  const word = label.trim().replace(/^(am|heute,?)\s+/i, '').toLowerCase();
  return WEEKDAYS.find(day => day.toLowerCase() === word) ?? null;
}

/** Eigene Tagesnamen behalten ihre Position im bekannten Prognosezeitraum. */
function forecastDay(title: string): string | null {
  return /^Prognose bis (Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag)abend$/.exec(title.trim())?.[1] ?? null;
}
function outlookDay(report: Pick<ReportInput, 'forecast_title'>, day: ReportDay, index: number): string | null {
  const explicit = weekdayOf(day.label);
  const end = forecastDay(report.forecast_title);
  return explicit ?? (end ? WEEKDAYS[(WEEKDAYS.findIndex(name => name === end) + index + 1) % 7] ?? null : null);
}
function blockDay(report: Pick<ReportInput, 'forecast_title'>, block: ForecastBlock, blocks: readonly ForecastBlock[]): string | null {
  const explicit = weekdayOf(block.heading);
  if (explicit || !block.heading.trim() || block.heading.trim() === NIGHT_HEADING) return explicit;
  // Nur ein eindeutig zuordenbarer Tagesblock; niemals mehrere freie Abschnitte zusammenwürfeln.
  return blocks.filter(item => item.heading.trim() && item.heading.trim() !== NIGHT_HEADING).length === 1
    ? forecastDay(report.forecast_title) : null;
}

/** Stimmen Prognose-Überschrift und Aussichtstage schon mit der Ausgabe überein? */
export function scheduleMatches(report: Pick<ReportInput, 'forecast_title' | 'days'>, schedule: ReportSchedule): boolean {
  return report.forecast_title.trim() === schedule.forecast_title
    && report.days.length === schedule.dayLabels.length
    && report.days.every((day, i) => outlookDay(report, day, i) === schedule.dayLabels[i]);
}

export type RememberedTexts = Map<string, string>;
const periodKey = (kind: 'night' | 'loose', forecastTitle: string) => `${kind}:${forecastTitle.trim()}`;

/**
 * Merkt sich alle geschriebenen Texte des Berichts (je Wochentag, dazu Nacht- und überschriftsloser
 * Text je Prognosezeitraum), damit ein Wechsel der Ausgabe und zurück nichts verliert.
 */
export function rememberTexts(report: Pick<ReportInput, 'forecast_title' | 'forecast' | 'days'>, into: RememberedTexts = new Map()): RememberedTexts {
  report.days.forEach((day, i) => {
    const key = outlookDay(report, day, i);
    if (key && day.text.trim()) { into.set(key, day.text); into.set(`label:${key}`, day.label); }
  });
  const blocks = splitForecast(report.forecast);
  for (const block of blocks) {
    if (!block.text.trim()) continue;
    const key = blockDay(report, block, blocks);
    if (key) into.set(key, block.text);
    else if (!block.heading.trim()) into.set(periodKey('loose', report.forecast_title), block.text);
    else if (block.heading.trim() === NIGHT_HEADING) into.set(periodKey('night', report.forecast_title), block.text);
  }
  return into;
}

/**
 * Stellt den Bericht auf eine Ausgabe um. Mit `carry` wandert jeder Text mit seinem Wochentag mit
 * (ein Aussichtstag rückt in die Prognose auf, hinten kommt ein leerer Tag dazu); der Nachttext
 * bleibt nur, wenn die Prognose denselben Zeitraum behält, weil er sonst von gestern stammt.
 * `remembered` füllt Felder, die der jetzige Stand nicht mehr kennt (Texte früherer Umstellungen).
 */
export function rollReport(report: ReportInput, schedule: ReportSchedule, carry: boolean, remembered: ReadonlyMap<string, string> = new Map()): ReportInput {
  const blocks = splitForecast(report.forecast);
  const samePeriod = report.forecast_title.trim() === schedule.forecast_title;
  const texts = new Map<string, string>(carry ? remembered : []);
  if (carry) rememberTexts(report, texts);
  const next = schedule.headings.map(heading => {
    const key = weekdayOf(heading);
    if (key) return { heading, text: texts.get(key) ?? '' };
    const current = samePeriod ? blocks.find(block => block.heading.trim() === heading)?.text ?? '' : '';
    return { heading, text: carry ? current || (texts.get(periodKey('night', schedule.forecast_title)) ?? '') : '' };
  });
  // Bisheriger Text ohne Überschrift geht bei gleichem Zeitraum nicht verloren.
  const loose = (samePeriod ? blocks.find(block => !block.heading.trim())?.text : '') || texts.get(periodKey('loose', schedule.forecast_title)) || '';
  if (carry && loose && next.every(block => !block.text) && next[0]) next[0] = { ...next[0], text: loose };
  // Gleicher Zeitraum: auch bei frei benannter Prognoseüberschrift den einzigen Tagesblock mitnehmen.
  const dayBlocks = blocks.filter(block => block.heading.trim() !== NIGHT_HEADING);
  if (carry && samePeriod && next.length === 1 && !next[0]?.text && dayBlocks.length === 1 && dayBlocks[0]?.text && next[0]) {
    next[0] = { ...next[0], text: dayBlocks[0].text };
  }
  return {
    ...report,
    forecast_title: schedule.forecast_title,
    forecast: joinForecast(next),
    outlook_title: schedule.outlook_title,
    days: schedule.dayLabels.map((label, i) => {
      const current = samePeriod ? report.days[i] : undefined;
      if (carry && current && (!weekdayOf(current.label) || weekdayOf(current.label) === label)) return { ...current };
      return { label: texts.get(`label:${label}`) ?? label, text: texts.get(label) ?? '' };
    }),
  };
}

/** Folgt die Überschrift der Aussichten dem letzten Tag, wandert sie beim Hinzufügen/Entfernen mit. */
export function followOutlookTitle(title: string, days: readonly { label: string }[]): string {
  const last = days.at(-1)?.label.trim();
  return /^Aussichten bis \S+$/.test(title.trim()) && last && weekdayOf(last) ? `Aussichten bis ${last}` : title;
}
