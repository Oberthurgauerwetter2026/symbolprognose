import { LIKE_BURST, type LikeState, type LikeType } from './likes';

async function client() {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  return supabaseAdmin;
}

/** Zähler je Eintrag und die eigenen Likes des Besuchers. */
export async function readLikes(type: LikeType, visitor: string | null): Promise<LikeState> {
  const sb = await client();
  const [counts, mine] = await Promise.all([
    sb.rpc('like_counts', { p_type: type }),
    visitor ? sb.from('likes').select('target_id').eq('target_type', type).eq('visitor_id', visitor).limit(2000) : Promise.resolve({ data: [], error: null }),
  ]);
  if (counts.error || mine.error) throw new Error('Likes momentan nicht verfügbar');
  return {
    counts: Object.fromEntries((counts.data ?? []).map((row) => [row.target_id, Number(row.likes)])),
    mine: (mine.data ?? []).map((row) => row.target_id),
  };
}

/** Like setzen oder zurücknehmen; nur für vorhandene Einträge und mit Mengenbremse. */
export async function writeLike(type: LikeType, id: string, visitor: string, on: boolean): Promise<void> {
  const sb = await client();
  if (!on) {
    const { error } = await sb.from('likes').delete().eq('target_type', type).eq('target_id', id).eq('visitor_id', visitor);
    if (error) throw new Error('Like konnte nicht gespeichert werden');
    return;
  }
  const [target, recent] = await Promise.all([
    type === 'ticker'
      ? sb.from('ticker_posts').select('id,body').eq('id', id).maybeSingle()
      : type === 'article'
        ? sb.from('knowledge_articles').select('id,title').eq('id', id).eq('published', true).maybeSingle()
        : sb.from('gallery_items').select('id,caption').eq('id', id).maybeSingle(),
    sb.from('likes').select('id', { count: 'exact', head: true }).gt('created_at', new Date(Date.now() - 60_000).toISOString()),
  ]);
  if (target.error || !target.data) throw new Error('Eintrag nicht gefunden');
  if ((recent.count ?? 0) >= LIKE_BURST) throw new Error('Momentan zu viele Likes. Bitte später nochmals versuchen.');
  const { data: added, error } = await sb.from('likes').upsert({ target_type: type, target_id: id, visitor_id: visitor }, { onConflict: 'target_type,target_id,visitor_id', ignoreDuplicates: true }).select('id');
  if (error) throw new Error('Like konnte nicht gespeichert werden');
  // Nur ein wirklich neues Like meldet sich in der Redaktion; das Like selbst ist schon gespeichert.
  if (!added?.length) return;
  try {
    const row = target.data as { body?: string; caption?: string; title?: string };
    const { count } = await sb.from('likes').select('id', { count: 'exact', head: true }).eq('target_type', type).eq('target_id', id);
    const { notifyLike } = await import('./push.server');
    await notifyLike(type, { id, text: row.body ?? row.caption ?? row.title ?? '', count: count ?? 1 });
  } catch (cause) {
    console.error('Like-Mitteilung fehlgeschlagen', cause);
  }
}
