import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ upsert: vi.fn(), single: vi.fn(), remove: vi.fn(), eq: vi.fn() }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  from: (name: string) => name === 'weather_reports'
    ? { upsert: mocks.upsert }
    : { delete: mocks.remove },
} }));
import { savePublishedReport } from './report-publish.server';
const report = { title: 'Historischer Bericht', situation: 'Alte Lage.', forecast_title: 'Montag', forecast: 'Regen.', outlook_title: 'Aussichten', days: [], trend: 'Kühler.' };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.upsert.mockReturnValue({ select: () => ({ single: mocks.single }) });
  mocks.remove.mockReturnValue({ eq: mocks.eq });
  mocks.eq.mockResolvedValue({ error: null });
});
describe('publishing restored weather report text', () => {
  it('publishes exactly the selected text with a new publication time, then removes the superseded draft', async () => {
    mocks.single.mockResolvedValue({ data: { ...report, published_at: '2026-12-22T04:00:00Z' }, error: null });
    const saved = await savePublishedReport(report);
    expect(mocks.upsert).toHaveBeenCalledWith({ id: 'current', ...report, published_at: expect.any(String) });
    expect(saved.title).toBe(report.title);
    expect(mocks.eq).toHaveBeenCalledWith('id', 'current');
    expect(mocks.single.mock.invocationCallOrder[0]).toBeLessThan(mocks.remove.mock.invocationCallOrder[0]!);
  });
  it('does not discard the draft when publication or atomic archiving fails', async () => {
    mocks.single.mockResolvedValue({ data: null, error: { code: 'test', message: 'test failure' } });
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(savePublishedReport(report)).rejects.toThrow('konnte nicht gespeichert');
    expect(mocks.remove).not.toHaveBeenCalled();
    log.mockRestore();
  });
});
