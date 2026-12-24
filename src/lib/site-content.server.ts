import { createClient } from '@supabase/supabase-js';
import { articleOrderTerms, storedArticleOrder } from './article-order';
import type { Database } from '@/integrations/supabase/types';
import { storedPartners } from './partners';
import { storedLogoSettings } from './brand-logo';
import { ANNOUNCEMENT_KEY, storedAnnouncement } from './announcement';
import { WHITE_CHRISTMAS_KEY, storedWhiteChristmas } from './white-christmas';
import { CHRISTMAS_FLIGHT_KEY, storedChristmasFlight } from './christmas-flight';
import { CONTENT_BUCKET, contentPath, storedWebcams, TWINT_KEY, twintLink, type Article, type ArticleCard, type ArticleKind, type GuestbookEntry, type GalleryItem, type PageKey, type Webcam } from './site-content';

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

export async function readPartners() {
  return storedPartners(await readContent('partner'));
}

export async function readBrandLogo() {
  return storedLogoSettings(await readContent('logo'));
}

export async function readAnnouncement() {
  return storedAnnouncement(await readContent(ANNOUNCEMENT_KEY));
}

export async function readWhiteChristmas() {
  return storedWhiteChristmas(await readContent(WHITE_CHRISTMAS_KEY));
}

export async function readChristmasFlight() {
  return storedChristmasFlight(await readContent(CHRISTMAS_FLIGHT_KEY));
}

export async function readPageText(key: PageKey): Promise<string> {
  const content = (await readContent(key)) as { body?: unknown; intro?: unknown } | null;
  const text = key === 'impressum' ? content?.body : content?.intro;
  return typeof text === 'string' ? text : '';
}

/** Veröffentlichter TWINT-Zahlungslink; ungültig Gespeichertes gilt als kein Link. */
export async function readTwintLink(): Promise<string | null> {
  const content = (await readContent(TWINT_KEY)) as { link?: unknown } | null;
  return twintLink(content?.link);
}

const GALLERY_COLUMNS = 'id,year,caption,image_url,thumb_url,width,height,video_url,sort_order';
export async function readGallery(): Promise<GalleryItem[]> {
  const { data, error } = await publicClient().from('gallery_items').select(GALLERY_COLUMNS).order('year', { ascending: false }).order('sort_order').limit(2000);
  if (error) throw new Error('Galerie momentan nicht verfügbar');
  return data ?? [];
}

export async function readArticleOrder(kind: ArticleKind) {
  return storedArticleOrder(await readContent(`article-order-${kind}`), kind);
}

/** Beide Rubriken folgen der von der Redaktion gespeicherten Sortierung. */
export async function readArticleCards(kind: ArticleKind): Promise<ArticleCard[]> {
  const mode = await readArticleOrder(kind);
  let base = publicClient().from('knowledge_articles').select('id,slug,title,summary,cover_url,published_at').eq('kind', kind);
  for (const term of articleOrderTerms(mode)) base = base.order(term.field, { ascending: term.ascending });
  const { data, error } = await base.limit(500);
  if (error) throw new Error('Artikel momentan nicht verfügbar');
  return data ?? [];
}

export const ARTICLE_COLUMNS = 'id,slug,title,summary,body,cover_url,sort_order,published,updated_at,created_at,kind,published_at';
const asArticle = <T extends { kind: string }>(row: T) => ({ ...row, kind: row.kind === 'news' ? 'news' as const : 'wissen' as const });
export async function readArticle(slug: string, kind: ArticleKind): Promise<Article | null> {
  const { data, error } = await publicClient().from('knowledge_articles').select(ARTICLE_COLUMNS).eq('slug', slug).eq('kind', kind).maybeSingle();
  if (error) throw new Error('Artikel momentan nicht verfügbar');
  return data ? asArticle(data) : null;
}
/** Alle öffentlich lesbaren Artikel einer Rubrik für die Sitemap, seitenweise bis zum Ende; Fehler brechen ab. */
export async function readArticleSitemapRows(kind: ArticleKind): Promise<{ slug: string; updated_at: string }[]> {
  const rows: { slug: string; updated_at: string }[] = [];
  const pageSize = 1000;
  for (let offset = 0; ; ) {
    const { data, error } = await publicClient().from('knowledge_articles').select('slug,updated_at').eq('kind', kind).order('id').range(offset, offset + pageSize - 1);
    if (error) throw new Error('Artikel momentan nicht verfügbar');
    if (data.length === 0) break;
    rows.push(...data);
    offset += data.length;
  }
  return rows;
}
export const toArticles = <T extends { kind: string }>(rows: T[]) => rows.map(asArticle);

/** Freigegebene Gästebucheinträge, neueste zuerst; die E-Mail-Adresse verlässt den Server nie. */
export async function readGuestbook(): Promise<GuestbookEntry[]> {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { data, error } = await supabaseAdmin.from('guestbook_entries').select('id,created_at,name,place,message,reply').eq('approved', true).order('created_at', { ascending: false }).limit(300);
  if (error) throw new Error('Gästebuch momentan nicht verfügbar');
  return data ?? [];
}

/** Eigene Dateien zu den Adressen löschen; fremde Adressen werden übergangen. */
export async function removeContentFiles(urls: (string | null | undefined)[]) {
  const paths = urls.map(contentPath).filter((path): path is string => path !== null);
  if (!paths.length) return;
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  await supabaseAdmin.storage.from(CONTENT_BUCKET).remove(paths);
}
