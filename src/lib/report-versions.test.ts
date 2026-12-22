import { describe, it, expect } from 'vitest';
import { previousReportVersions, reportVersionInput } from './report-versions';

const content = {
  title: 'Alter Bericht', situation: 'Lage unverändert.', forecast_title: 'Montag', forecast: '**Montag**\n\nRegen.',
  outlook_title: 'Aussichten', days: [{ label: 'Dienstag', text: 'Sonne.' }], trend: 'Kühler.',
};
const rows = Array.from({ length: 6 }, (_, i) => ({ id: String(i), published_at: `2026-12-${String(22-i).padStart(2,'0')}T04:00:00Z`, content }));

describe('earlier published weather reports', () => {
  it('offers the three most recent earlier versions and excludes the current publication', () => {
    expect(previousReportVersions(rows, '2026-12-22T04:00:00.000+00:00').map(row => row.id)).toEqual(['1','2','3']);
  });
  it('has no invented historical reports when only the current snapshot exists', () => {
    expect(previousReportVersions(rows.slice(0,1), rows[0]!.published_at)).toEqual([]);
  });
  it('adopts all historical text and weekdays without automatic date changes or shared mutable days', () => {
    const version = { id: 'old', published_at: '2024-01-01T00:00:00Z', content };
    const adopted = reportVersionInput(version);
    expect(adopted).toEqual(content);
    adopted.days[0]!.text = 'Bearbeitet';
    expect(version.content.days[0]!.text).toBe('Sonne.');
    expect(adopted).not.toHaveProperty('published_at');
  });
});
