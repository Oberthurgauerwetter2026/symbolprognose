import { describe, it, expect } from 'vitest';
import { copyFirstDayToForecast, copyFollowingDayText, defaultEdition, editionWeekday, followOutlookTitle, forecastProblem, joinForecast, nextWeekday, reportDays, reportDraftSaveSchema, reportSchedule, reportSchema, rollReport, rememberTexts, scheduleMatches, splitForecast } from './weather-report';
import { nearestLiveStation } from './weather-overview';

describe('editorial weather report', () => {
  const input = {
    title: 'Zäher Hochnebel am See', situation: 'Ein Hoch bestimmt das Wetter.', forecast_title: 'Prognose bis Samstagabend',
    forecast: 'Hochnebel mit sonnigen Phasen.', outlook_title: 'Aussichten bis Mittwoch',
    days: [{ label: 'Sonntag', text: 'Tiefer Hochnebel.' }, { label: 'Montag', text: 'Nebel.' }, { label: 'Dienstag', text: 'Wolken.' }, { label: 'Mittwoch', text: 'Hochnebel.' }], trend: 'Hochdruckeinfluss.',
  };
  it('keeps the sections of a complete report', () => {
    expect(reportSchema.parse(input)).toEqual(input);
  });
  it('requires a title and a forecast, the other sections may stay empty', () => {
    for (const key of ['title', 'forecast']) expect(reportSchema.safeParse({ ...input, [key]: ' ' }).success).toBe(false);
    expect(reportSchema.safeParse({ ...input, situation: '', forecast_title: '', outlook_title: '', trend: '' }).success).toBe(true);
  });
  it('requires four outlook days', () => {
    expect(reportSchema.safeParse({ ...input, days: input.days.slice(0, 3) }).success).toBe(false);
    expect(reportSchema.safeParse({ ...input, days: [] }).success).toBe(false);
  });
  it('rejects an outlook day without weekday or text', () => {
    expect(reportSchema.safeParse({ ...input, days: [...input.days.slice(0, 3), { label: '', text: 'Nebel.' }] }).success).toBe(false);
    expect(reportSchema.safeParse({ ...input, days: [...input.days.slice(0, 3), { label: 'Montag', text: '' }] }).success).toBe(false);
  });
  it('saves an unfinished draft that could not be published yet, but no overlong one', () => {
    const draft = { ...input, title: '', forecast: '', days: [{ label: 'Montag', text: '' }] };
    expect(reportSchema.safeParse(draft).success).toBe(false);
    expect(reportDraftSaveSchema.parse(draft)).toEqual(draft);
    expect(reportDraftSaveSchema.safeParse({ ...draft, title: 'x'.repeat(161) }).success).toBe(false);
  });
  it('drops incomplete stored days instead of failing the whole report', () => {
    expect(reportDays([{ label: 'Montag', text: 'Regen.' }, { label: 'Dienstag' }, null])).toEqual([{ label: 'Montag', text: 'Regen.' }]);
    expect(reportDays(null)).toEqual([]);
  });
  it('suggests the weekday after the last outlook day, or tomorrow for the first one', () => {
    expect(nextWeekday([{ label: 'Sonntag' }], new Date('2026-11-28T10:00:00Z'))).toBe('Montag');
    expect(nextWeekday([], new Date('2026-11-28T10:00:00Z'))).toBe('Sonntag');
    expect(nextWeekday([{ label: 'Wochenende' }], new Date('2026-11-28T10:00:00Z'))).toBe('');
  });
  it('copies only the following day text and leaves the last day unchanged', () => {
    const days = [{ label: 'Montag', text: 'Alt.' }, { label: 'Dienstag', text: 'Neu.' }];
    expect(copyFollowingDayText(days, 0)).toEqual([{ label: 'Montag', text: 'Neu.' }, days[1]]);
    expect(copyFollowingDayText(days, 1)).toEqual(days);
    expect(days[0]?.text).toBe('Alt.');
  });
  it('copies the first outlook day into today and keeps today without an outlook day', () => {
    const days = [{ label: 'Sonntag', text: 'Morgen sonnig.' }, { label: 'Montag', text: 'Danach Regen.' }];
    expect(copyFirstDayToForecast(days, 'Heute neblig.')).toBe('Morgen sonnig.');
    expect(copyFirstDayToForecast([], 'Heute neblig.')).toBe('Heute neblig.');
    expect(days[0]?.text).toBe('Morgen sonnig.');
  });
});
describe('current temperature near the visitor', () => {
  const rows = [
    { id: 'near', name: 'Nahe', lat: 47.54, lon: 9.28, min: null, max: null, current: null },
    { id: 'valid', name: 'Messstation', lat: 47.55, lon: 9.29, min: null, max: null, current: 0 },
    { id: 'far', name: 'Weiter weg', lat: 47.6, lon: 9.4, min: null, max: null, current: 4 },
  ];
  it('selects the nearest station with a current temperature, including zero', () => {
    expect(nearestLiveStation(rows, 47.54, 9.28)?.station.id).toBe('valid');
  });
  it('does not invent a temperature when no measurement is available', () => {
    expect(nearestLiveStation(rows.map(s => ({ ...s, current: null })), 47.54, 9.28)).toBeNull();
  });
});
describe('editorial workflow of the weather report', () => {
  // Donnerstag, 3. Dezember 2026, 20:30 Uhr Schweizer Zeit.
  const thursdayEvening = new Date('2026-12-03T19:30:00Z');
  const base = { title: 'Zäher Hochnebel', situation: 'Hochdruck.', trend: 'Bleibt grau.' };
  const thursday = {
    ...base, forecast_title: 'Prognose bis Freitagabend', outlook_title: 'Aussichten bis Dienstag',
    forecast: '**Am Abend und in der Nacht**\n\nNebel.\n\nTiefstwerte -2 Grad.\n\n**Am Freitag**\n\nHochnebel.',
    days: [{ label: 'Samstag', text: 'Sa.' }, { label: 'Sonntag', text: 'So.' }, { label: 'Montag', text: 'Mo.' }, { label: 'Dienstag', text: 'Di.' }],
  };
  it('written in the evening: night plus the following day, then the four following days', () => {
    expect(defaultEdition(thursdayEvening)).toBe('evening');
    expect(reportSchedule('evening', editionWeekday(thursdayEvening, 'evening'))).toEqual({
      forecast_title: 'Prognose bis Freitagabend', headings: ['Am Abend und in der Nacht', 'Am Freitag'],
      dayLabels: ['Samstag', 'Sonntag', 'Montag', 'Dienstag'], outlook_title: 'Aussichten bis Dienstag',
    });
  });
  it('updated in the morning of the following day: only that day, same outlook days', () => {
    const fridayMorning = new Date('2026-12-04T07:00:00Z');
    expect(defaultEdition(fridayMorning)).toBe('day');
    const schedule = reportSchedule('day', editionWeekday(fridayMorning, 'day'));
    expect(schedule.headings).toEqual(['Heute Freitag']);
    expect(schedule.forecast_title).toBe('Prognose bis Freitagabend');
    expect(scheduleMatches(thursday, schedule)).toBe(true);
    expect(splitForecast(rollReport(thursday, schedule, true).forecast)).toEqual([{ heading: 'Heute Freitag', text: 'Hochnebel.' }]);
  });
  it('keeps the evening edition on the previous day shortly after midnight', () => {
    const afterMidnight = new Date('2026-12-03T23:30:00Z');
    expect(defaultEdition(afterMidnight)).toBe('evening');
    expect(WEEKDAY(editionWeekday(afterMidnight, 'evening'))).toBe('Donnerstag');
  });
  const christmas = {
    ...base, forecast_title: 'Prognose bis Donnerstagabend', outlook_title: 'Aussichten bis Montag',
    forecast: '**Am Abend und in der Nacht**\n\nNachts bewölkt.\n\n**Am Heiligabend**\n\nTagsüber mild.\n\nHöchstwerte um 8 Grad.',
    days: [{ label: 'Weihnachtstag', text: 'Regen am Freitag.' }, { label: 'Stephanstag', text: 'Nebel am Samstag.' }, { label: 'Sonntag', text: 'Wolken.' }, { label: 'Montag', text: 'Trocken.' }],
  };
  it('carries the Christmas Eve forecast from the previous evening into the morning edition', () => {
    const morning = new Date('2026-12-24T04:42:00Z');
    const schedule = reportSchedule(defaultEdition(morning), editionWeekday(morning, 'day'));
    expect(splitForecast(rollReport(christmas, schedule, true).forecast)).toEqual([
      { heading: 'Heute Donnerstag', text: 'Tagsüber mild.\n\nHöchstwerte um 8 Grad.' },
    ]);
  });
  it('keeps all matching outlook texts and custom names when the forecast period stays the same', () => {
    const schedule = reportSchedule('day', 3);
    expect(scheduleMatches(christmas, schedule)).toBe(true);
    expect(rollReport(christmas, schedule, true).days).toEqual(christmas.days);
  });
  it('keeps freely named day blocks for the same period without requiring a holiday dictionary', () => {
    const custom = { ...christmas, forecast: '**Am Abend und in der Nacht**\n\nNacht.\n\n**Unser Festtag**\n\nMein Tagesbericht.' };
    expect(splitForecast(rollReport(custom, reportSchedule('day', 3), true).forecast)[0]?.text).toBe('Mein Tagesbericht.');
  });
  it('moves holiday outlook texts to the right day on the next evening, never to the night', () => {
    const rolled = rollReport(christmas, reportSchedule('evening', 3), true);
    expect(splitForecast(rolled.forecast)).toEqual([
      { heading: 'Am Abend und in der Nacht', text: '' }, { heading: 'Am Freitag', text: 'Regen am Freitag.' },
    ]);
    expect(rolled.days).toEqual([{ label: 'Stephanstag', text: 'Nebel am Samstag.' }, ...christmas.days.slice(2), { label: 'Dienstag', text: '' }]);
  });
  it('restores night and holiday outlooks after switching the same-period day edition back to evening', () => {
    const memory = rememberTexts(christmas);
    const day = rollReport(christmas, reportSchedule('day', 3), true, memory);
    const evening = rollReport(day, reportSchedule('evening', 2), true, rememberTexts(day, memory));
    expect(splitForecast(evening.forecast)).toEqual([
      { heading: 'Am Abend und in der Nacht', text: 'Nachts bewölkt.' },
      { heading: 'Am Donnerstag', text: 'Tagsüber mild.\n\nHöchstwerte um 8 Grad.' },
    ]);
    expect(evening.days).toEqual(christmas.days);
  });
  it('does not reuse holiday texts or labels when carrying an old report is disabled', () => {
    const rolled = rollReport(christmas, reportSchedule('day', 3), false, rememberTexts(christmas));
    expect(rolled.days.map(day => day.label)).toEqual(['Freitag', 'Samstag', 'Sonntag', 'Montag']);
    expect(rolled.days.every(day => day.text === '')).toBe(true);
    expect(splitForecast(rolled.forecast)[0]?.text).toBe('');
  });
  it('shows both blocks to the reader as one text and reads them back as separate blocks', () => {
    const blocks = [{ heading: 'Am Abend und in der Nacht', text: 'Nebel.\n\nTiefstwerte -2 Grad.' }, { heading: 'Am Freitag', text: 'Hochnebel.' }];
    expect(joinForecast(blocks)).toBe(thursday.forecast);
    expect(splitForecast(thursday.forecast)).toEqual(blocks);
    expect(splitForecast('In der **Nacht** Nebel.\n\nAm **Freitag** grau.')).toEqual([{ heading: '', text: 'In der **Nacht** Nebel.\n\nAm **Freitag** grau.' }]);
  });
  it('refuses a block heading without text', () => {
    expect(forecastProblem([{ heading: 'Am Freitag', text: ' ' }])).toContain('Am Freitag');
    expect(forecastProblem([{ heading: 'Am Freitag', text: 'Grau.' }, { heading: '', text: '' }])).toBeNull();
  });
  it('the next evening every text moves with its weekday and a new fourth day is appended', () => {
    const schedule = reportSchedule('evening', 4);
    expect(scheduleMatches(thursday, schedule)).toBe(false);
    const rolled = rollReport(thursday, schedule, true);
    expect(rolled.forecast_title).toBe('Prognose bis Samstagabend');
    expect(splitForecast(rolled.forecast)).toEqual([{ heading: 'Am Abend und in der Nacht', text: '' }, { heading: 'Am Samstag', text: 'Sa.' }]);
    expect(rolled.days).toEqual([{ label: 'Sonntag', text: 'So.' }, { label: 'Montag', text: 'Mo.' }, { label: 'Dienstag', text: 'Di.' }, { label: 'Mittwoch', text: '' }]);
    expect(rolled.outlook_title).toBe('Aussichten bis Mittwoch');
    expect(rolled.title).toBe(thursday.title);
  });
  it('switching to the day edition and back loses no written text', () => {
    const memory = rememberTexts(thursday);
    const day = rollReport(thursday, reportSchedule('day', 3), true, memory);
    expect(splitForecast(day.forecast)).toEqual([{ heading: 'Heute Donnerstag', text: '' }]);
    expect(day.days.map(d => d.label)).toEqual(['Freitag', 'Samstag', 'Sonntag', 'Montag']);
    expect(day.days[0]?.text).toBe('Hochnebel.');
    expect(rollReport(day, reportSchedule('evening', 3), true, rememberTexts(day, memory))).toEqual(thursday);
  });
  it('does not carry texts of an old report into new weekdays', () => {
    const rolled = rollReport(thursday, reportSchedule('evening', 4), false);
    expect(rolled.days.every(day => day.text === '')).toBe(true);
    expect(splitForecast(rolled.forecast).every(block => block.text === '')).toBe(true);
  });
  it('keeps unheaded text and the night text when the period stays the same', () => {
    const legacy = { ...thursday, forecast: 'In der **Nacht** Nebel.' };
    expect(splitForecast(rollReport(legacy, reportSchedule('evening', 3), true).forecast)[0]).toEqual({ heading: 'Am Abend und in der Nacht', text: 'In der **Nacht** Nebel.' });
    expect(rollReport(thursday, reportSchedule('evening', 3), true)).toEqual(thursday);
  });
  it('lets the outlook heading follow the last day only while it is the automatic one', () => {
    expect(followOutlookTitle('Aussichten bis Dienstag', [{ label: 'Mittwoch' }])).toBe('Aussichten bis Mittwoch');
    expect(followOutlookTitle('Ausblick aufs Wochenende', [{ label: 'Mittwoch' }])).toBe('Ausblick aufs Wochenende');
  });
});
const WEEKDAY = (index: number) => ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'][index];
