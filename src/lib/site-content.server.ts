import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { CONTENT_BUCKET, contentPath, storedWebcams, type Article, type ArticleCard, type GalleryItem, type PageKey, type Webcam } from './site-content';

/** Öffentlicher Lesezugriff auf die Rubriken; nur was die Zugriffsregeln freigeben. */
function publicClient() {
  const url = process.env['SUPABASE_URL'];
  const key = process.env['SUPABASE_PUBLISHABLE_KEY'];
  if (!url || !key) throw new Error('Inhalte momentan nicht verfügbar');
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      if (key.startsWith('sb_') && headers.get('Authorization') === `Bearer ${key}`) headers.delete('Authorization');
      headers.set('apikey', key);
      return fetch(input, { ...init, headers, signal: AbortSignal.timeout(8000) });
    } },
  });
}

async function readContent(key: string): Promise<unknown> {
  const { data, error } = await publicClient().from('site_content').select('content').eq('key', key).maybeSingle();
  if (error) throw new Error('Inhalte momentan nicht verfügbar');
  return data?.content ?? null;
}

/** Veröffentlichte Kachel-Anordnung der Startseite (roh; geprüft wird in tile-layout.ts). */
export async function readHomeLayout(): Promise<unknown> {
  return (await readContent('kacheln') as { layout?: unknown } | null)?.layout ?? null;
}

export async function readWebcams(): Promise<Webcam[]> {
  return storedWebcams(await readContent('webcams'));
}

export async function readPageText(key: PageKey): Promise<string> {
  const content = (await readContent(key)) as { body?: unknown; intro?: unknown } | null;
  const text = key === 'impressum' ? content?.body : content?.intro;
  return typeof text === 'string' ? text : '';
}

const GALLERY_COLUMNS = 'id,year,caption,image_url,thumb_url,width,height,video_url,sort_order';
export async function readGallery(): Promise<GalleryItem[]> {
  const { data, error } = await publicClient().from('gallery_items').select(GALLERY_COLUMNS).order('year', { ascending: false }).order('sort_order').limit(2000);
  if (error) throw new Error('Galerie momentan nicht verfügbar');
  return data ?? [];
}

export async function readArticleCards(): Promise<ArticleCard[]> {
  const { data, error } = await publicClient().from('knowledge_articles').select('slug,title,summary,cover_url').order('sort_order').order('title');
  if (error) throw new Error('Artikel momentan nicht verfügbar');
  return data ?? [];
}

export const ARTICLE_COLUMNS = 'id,slug,title,summary,body,cover_url,sort_order,published,updated_at';
export async function readArticle(slug: string): Promise<Article | null> {
  const { data, error } = await publicClient().from('knowledge_articles').select(ARTICLE_COLUMNS).eq('slug', slug).maybeSingle();
  if (error) throw new Error('Artikel momentan nicht verfügbar');
  return data;
}

/** Eigene Dateien zu den Adressen löschen; fremde Adressen werden übergangen. */
export async function removeContentFiles(urls: (string | null | undefined)[]) {
  const paths = urls.map(contentPath).filter((path): path is string => path !== null);
  if (!paths.length) return;
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  await supabaseAdmin.storage.from(CONTENT_BUCKET).remove(paths);
}
