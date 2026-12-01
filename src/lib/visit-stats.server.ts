import { lastDays, zurichDay, type VisitDay, type VisitStats } from './visit-stats';

async function client() {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  return supabaseAdmin;
}

/** Zählt einen Seitenaufruf für den heutigen Tag; der Tag kommt vom Server, nie vom Browser. */
export async function countVisit(visit: boolean): Promise<void> {
  const sb = await client();
  const { error } = await sb.rpc('count_visit', { p_day: zurichDay(new Date()), p_visit: visit });
  if (error) throw new Error('Besuch konnte nicht gezählt werden');
}

/** Tageszahlen der letzten 30 Tage und die Summe seit Beginn der Zählung. */
export async function readVisitStats(): Promise<VisitStats> {
  const sb = await client();
  const { data, error } = await sb.from('visit_days').select('day,visits,views').order('day', { ascending: false }).limit(1000);
  if (error) throw new Error('Die Besucherzahlen konnten nicht geladen werden.');
  const rows: VisitDay[] = (data ?? []).map((row) => ({ day: row.day, visits: row.visits, views: row.views }));
  const today = zurichDay(new Date());
  return {
    today,
    days: lastDays(rows, today, 30),
    totalVisits: rows.reduce((sum, row) => sum + row.visits, 0),
    totalViews: rows.reduce((sum, row) => sum + row.views, 0),
    since: rows.at(-1)?.day ?? null,
  };
}
