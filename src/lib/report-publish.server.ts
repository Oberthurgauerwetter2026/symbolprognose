import { reportDays, type ReportInput, type WeatherReport } from './weather-report';

/** Caller verifies the editorial password. The database trigger archives atomically. */
export async function savePublishedReport(report: ReportInput): Promise<WeatherReport> {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { data: saved, error } = await supabaseAdmin.from('weather_reports')
    .upsert({ id: 'current', ...report, published_at: new Date().toISOString() })
    .select('title,situation,forecast_title,forecast,outlook_title,days,trend,published_at').single();
  if (error) {
    console.error('weather report publish failed', error.code, error.message);
    throw new Error('Der Wetterbericht konnte nicht gespeichert werden. Bitte erneut versuchen.');
  }
  await supabaseAdmin.from('weather_report_drafts').delete().eq('id', 'current');
  return { ...saved, days: reportDays(saved.days) };
}
