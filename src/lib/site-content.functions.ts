import { createServerFn } from '@tanstack/react-start';
import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import { articleOrderSchema, articleOrderTerms } from './article-order';
import { partnersSchema } from './partners';
import { logoSettingsSchema } from './brand-logo';
import { ANNOUNCEMENT_KEY, announcementSchema } from './announcement';
import { WHITE_CHRISTMAS_KEY, whiteChristmasSchema } from './white-christmas';
import { CHRISTMAS_FLIGHT_KEY, christmasFlightSchema } from './christmas-flight';
import { LAYOUT_KEY, layoutSchema, normalizeLayout } from './tile-layout';
import { ARTICLE_KINDS, articleSchema, CONTACT_BURST, CONTENT_BUCKET, contactSchema, galleryMetaSchema, GUESTBOOK_BURST, guestbookSchema, LIKES_SEEN_KEY, PAGE_KEYS, pageTextSchema, TWINT_KEY, twintLinkSchema, videoSource, webcamsSchema, type AdminInbox, type Article, type ContactMessage, type GalleryItem, type GuestbookAdminEntry, type PageKey } from './site-content';

/* ---------- Öffentlich lesen ---------- */

export const getWebcams = createServerFn({ method: 'GET' }).handler(async () => {
  const { readWebcams } = await import('./site-content.server');
  return readWebcams();
});

export const getPartners = createServerFn({ method: 'GET' }).handler(async () => {
  const { readPartners } = await import('./site-content.server');
  return readPartners();
});
export const partnersQuery = () => queryOptions({ queryKey: ['site', 'partner'], queryFn: () => getPartners(), staleTime: 60_000 });

export const getBrandLogo = createServerFn({ method: 'GET' }).handler(async () => {
  const { readBrandLogo } = await import('./site-content.server');
  return readBrandLogo();
});
export const brandLogoQuery = () => queryOptions({ queryKey: ['site', 'logo'], queryFn: () => getBrandLogo(), staleTime: 60_000 });

export const getAnnouncement = createServerFn({ method: 'GET' }).handler(async () => {
  const { readAnnouncement } = await import('./site-content.server');
  return readAnnouncement();
});
export const announcementQuery = () => queryOptions({ queryKey: ['site', 'mitteilung'], queryFn: () => getAnnouncement(), staleTime: 60_000 });

export const getWhiteChristmas = createServerFn({ method: 'GET' }).handler(async () => {
  const { readWhiteChristmas } = await import('./site-content.server');
  return readWhiteChristmas();
});
export const whiteChristmasQuery = () => queryOptions({ queryKey: ['site', 'weihnachten'], queryFn: () => getWhiteChristmas(), staleTime: 60_000 });

export const getChristmasFlight = createServerFn({ method: 'GET' }).handler(async () => {
  const { readChristmasFlight } = await import('./site-content.server');
  return readChristmasFlight();
});
export const christmasFlightQuery = () => queryOptions({ queryKey: ['site', 'christmas-flight'], queryFn: () => getChristmasFlight(), staleTime: 60_000, refetchInterval: 60_000 });

export const getGallery = createServerFn({ method: 'GET' }).handler(async () => {
  const { readGallery } = await import('./site-content.server');
  return readGallery();
});

export const getArticleCards = createServerFn({ method: 'GET' }).handler(async () => {
  const { readArticleCards } = await import('./site-content.server');
  return readArticleCards('wissen');
});

export const getNewsCards = createServerFn({ method: 'GET' }).handler(async () => {
  const { readArticleCards } = await import('./site-content.server');
  return readArticleCards('news');
});

export const getGuestbook = createServerFn({ method: 'GET' }).handler(async () => {
  const { readGuestbook } = await import('./site-content.server');
  return readGuestbook();
});

export const getArticle = createServerFn({ method: 'GET' })
  .inputValidator((input: unknown) => z.object({ slug: z.string().max(80).regex(/^[a-z0-9-]+$/) }).parse(input))
  .handler(async ({ data }) => {
    const { readArticle } = await import('./site-content.server');
    return readArticle(data.slug, 'wissen');
  });

export const getNewsPost = createServerFn({ method: 'GET' })
  .inputValidator((input: unknown) => z.object({ slug: z.string().max(80).regex(/^[a-z0-9-]+$/) }).parse(input))
  .handler(async ({ data }) => {
    const { readArticle } = await import('./site-content.server');
    return readArticle(data.slug, 'news');
  });

export const getPageText = createServerFn({ method: 'GET' })
  .inputValidator((input: unknown) => z.object({ key: z.enum(PAGE_KEYS) }).parse(input))
  .handler(async ({ data }) => {
    const { readPageText } = await import('./site-content.server');
    return { text: await readPageText(data.key) };
  });

export const getTwintLink = createServerFn({ method: 'GET' }).handler(async () => {
  const { readTwintLink } = await import('./site-content.server');
  // Ein Lesefehler darf die Spendenseite nie leeren: dann bleibt der Code ein Bild.
  try { return { link: await readTwintLink() }; } catch { return { link: null }; }
});

export const getHomeLayout = createServerFn({ method: 'GET' }).handler(async () => {
  const { readHomeLayout } = await import('./site-content.server');
  return normalizeLayout(await readHomeLayout());
});

export const homeLayoutQuery = () => queryOptions({ queryKey: ['site', 'home-layout'], queryFn: () => getHomeLayout(), staleTime: 60_000 });
export const webcamsQuery = () => queryOptions({ queryKey: ['site', 'webcams'], queryFn: () => getWebcams(), staleTime: 60_000 });
export const galleryQuery = () => queryOptions({ queryKey: ['site', 'gallery'], queryFn: () => getGallery(), staleTime: 60_000 });
export const articleCardsQuery = () => queryOptions({ queryKey: ['site', 'articles'], queryFn: () => getArticleCards(), staleTime: 60_000 });
export const articleQuery = (slug: string) => queryOptions({ queryKey: ['site', 'article', slug], queryFn: () => getArticle({ data: { slug } }), staleTime: 60_000 });
export const newsCardsQuery = () => queryOptions({ queryKey: ['site', 'news'], queryFn: () => getNewsCards(), staleTime: 60_000 });
export const newsPostQuery = (slug: string) => queryOptions({ queryKey: ['site', 'news', slug], queryFn: () => getNewsPost({ data: { slug } }), staleTime: 60_000 });
export const guestbookQuery = () => queryOptions({ queryKey: ['site', 'guestbook'], queryFn: () => getGuestbook(), staleTime: 60_000 });
export const twintLinkQuery = () => queryOptions({ queryKey: ['site', 'twint'], queryFn: () => getTwintLink(), staleTime: 60_000 });
export const pageTextQuery = (key: PageKey) => queryOptions({ queryKey: ['site', 'page', key], queryFn: () => getPageText({ data: { key } }), staleTime: 60_000 });

/* ---------- Öffentlich schreiben: Kontakt ---------- */

export const sendContactMessage = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => contactSchema.parse(input))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const since = new Date(Date.now() - 10 * 60_000).toISOString();
    const { count } = await supabaseAdmin.from('contact_messages').select('id', { count: 'exact', head: true }).gte('created_at', since);
    if ((count ?? 0) >= CONTACT_BURST) return { ok: false as const, error: 'Gerade gehen sehr viele Nachrichten ein. Bitte versuch es in ein paar Minuten nochmals.' };
    const { data: row, error } = await supabaseAdmin.from('contact_messages').insert({ name: data.name, email: data.email, subject: data.subject, message: data.message }).select('id').single();
    if (error) {
      console.error('contact message failed', error.code, error.message);
      return { ok: false as const, error: 'Die Nachricht konnte nicht gesendet werden. Bitte versuch es erneut.' };
    }
    try {
      const { notifyInboxEntry } = await import('@/lib/push.server');
      await notifyInboxEntry('contact', { id: row.id, name: data.name, subject: data.subject, message: data.message });
    } catch {
      // The entry is saved; a failed phone notification must not invite a second submission.
      console.warn('contact notification failed');
    }
    return { ok: true as const };
  });

/* ---------- Öffentlich schreiben: Gästebuch ---------- */

/** Ein neuer Eintrag wartet immer auf die Freigabe der Redaktion. */
export const sendGuestbookEntry = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => guestbookSchema.parse(input))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const since = new Date(Date.now() - 10 * 60_000).toISOString();
    const { count } = await supabaseAdmin.from('guestbook_entries').select('id', { count: 'exact', head: true }).gte('created_at', since);
    if ((count ?? 0) >= GUESTBOOK_BURST) return { ok: false as const, error: 'Gerade gehen sehr viele Einträge ein. Bitte versuch es in ein paar Minuten nochmals.' };
    const { data: row, error } = await supabaseAdmin.from('guestbook_entries').insert({ name: data.name, place: data.place, email: data.email, message: data.message }).select('id').single();
    if (error) {
      console.error('guestbook entry failed', error.code, error.message);
      return { ok: false as const, error: 'Der Eintrag konnte nicht gesendet werden. Bitte versuch es erneut.' };
    }
    try {
      const { notifyInboxEntry } = await import('@/lib/push.server');
      await notifyInboxEntry('guestbook', { id: row.id, name: data.name, message: data.message });
    } catch {
      // The entry is saved; a failed phone notification must not invite a second submission.
      console.warn('guestbook notification failed');
    }
    return { ok: true as const };
  });

/* ---------- Redaktion ---------- */

const password = z.string().max(200);
const adminOnly = z.object({ password });
const jpegBase64 = z.string().min(100).max(4_200_000);

async function admin(pw: string) {
  const { assertAdmin } = await import('./warnings.server');
  assertAdmin(pw);
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  return supabaseAdmin;
}

function decodeJpeg(base64: string): Uint8Array {
  const bin = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  if (bin.length > 3_000_000 || bin[0] !== 0xff || bin[1] !== 0xd8 || bin[2] !== 0xff) throw new Error('Ungültiges Bild');
  return bin;
}

async function storeJpeg(sb: Awaited<ReturnType<typeof admin>>, path: string, base64: string): Promise<string> {
  const { error } = await sb.storage.from(CONTENT_BUCKET).upload(path, decodeJpeg(base64), { contentType: 'image/jpeg', cacheControl: '31536000' });
  if (error) throw new Error('Das Bild konnte nicht hochgeladen werden.');
  return sb.storage.from(CONTENT_BUCKET).getPublicUrl(path).data.publicUrl;
}

export const saveWebcams = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => adminOnly.extend({ items: webcamsSchema }).parse(input))
  .handler(async ({ data }) => {
    const sb = await admin(data.password);
    const { error } = await sb.from('site_content').upsert({ key: 'webcams', content: { items: data.items }, updated_at: new Date().toISOString() });
    if (error) throw new Error('Die Webcams konnten nicht gespeichert werden.');
    return { ok: true };
  });

export const saveAnnouncement = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => adminOnly.extend({ content: announcementSchema }).parse(input))
  .handler(async ({ data }) => {
    const sb = await admin(data.password);
    const { error } = await sb.from('site_content').upsert({ key: ANNOUNCEMENT_KEY, content: data.content, updated_at: new Date().toISOString() });
    if (error) throw new Error('Die Mitteilung konnte nicht gespeichert werden.');
    return { ok: true };
  });

export const saveChristmasFlight = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => adminOnly.extend({ content: christmasFlightSchema }).parse(input))
  .handler(async ({ data }) => {
    const sb = await admin(data.password);
    const { error } = await sb.from('site_content').upsert({ key: CHRISTMAS_FLIGHT_KEY, content: data.content, updated_at: new Date().toISOString() });
    if (error) throw new Error('Die Weihnachtsanimation konnte nicht gespeichert werden.');
    return { ok: true };
  });

/** Der Stand der Einschätzung ist immer der Zeitpunkt des Speicherns. */
export const saveWhiteChristmas = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => adminOnly.extend({ content: whiteChristmasSchema }).parse(input))
  .handler(async ({ data }) => {
    const sb = await admin(data.password);
    const now = new Date().toISOString();
    const content = { ...data.content, updated: now };
    const { error } = await sb.from('site_content').upsert({ key: WHITE_CHRISTMAS_KEY, content, updated_at: now });
    if (error) throw new Error('Die Kachel konnte nicht gespeichert werden.');
    return { ok: true, content };
  });

export const savePartners = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => adminOnly.extend({ content: partnersSchema }).parse(input))
  .handler(async ({ data }) => {
    const sb = await admin(data.password);
    const { error } = await sb.from('site_content').upsert({ key: 'partner', content: data.content, updated_at: new Date().toISOString() });
    if (error) throw new Error('Die Partner konnten nicht gespeichert werden.');
    return { ok: true };
  });

export const saveBrandLogo = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => adminOnly.extend({ content: logoSettingsSchema }).parse(input))
  .handler(async ({ data }) => {
    const sb = await admin(data.password);
    const { error } = await sb.from('site_content').upsert({ key: 'logo', content: data.content, updated_at: new Date().toISOString() });
    if (error) throw new Error('Das Logo konnte nicht gespeichert werden.');
    return { ok: true };
  });

/** Kachel-Anordnung der Startseite für alle Besucher freischalten. */
export const saveHomeLayout = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => adminOnly.extend({ layout: layoutSchema }).parse(input))
  .handler(async ({ data }) => {
    const sb = await admin(data.password);
    const { error } = await sb.from('site_content').upsert({ key: LAYOUT_KEY, content: { layout: data.layout }, updated_at: new Date().toISOString() });
    if (error) throw new Error('Die Anordnung konnte nicht veröffentlicht werden.');
    return { ok: true };
  });

export const savePageText = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => adminOnly.extend({ key: z.enum(PAGE_KEYS), text: pageTextSchema }).parse(input))
  .handler(async ({ data }) => {
    const sb = await admin(data.password);
    const content = data.key === 'impressum' ? { body: data.text } : { intro: data.text };
    const { error } = await sb.from('site_content').upsert({ key: data.key, content, updated_at: new Date().toISOString() });
    if (error) throw new Error('Der Text konnte nicht gespeichert werden.');
    return { ok: true };
  });

export const saveTwintLink = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => adminOnly.extend({ link: twintLinkSchema }).parse(input))
  .handler(async ({ data }) => {
    const sb = await admin(data.password);
    const { error } = await sb.from('site_content').upsert({ key: TWINT_KEY, content: { link: data.link }, updated_at: new Date().toISOString() });
    if (error) throw new Error('Der Link konnte nicht gespeichert werden.');
    return { ok: true };
  });

/** Bild für einen Artikel (Text oder Titelbild) hochladen; liefert die Bildadresse. */
export const uploadArticleImage = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => adminOnly.extend({ imageBase64: jpegBase64 }).parse(input))
  .handler(async ({ data }) => {
    const sb = await admin(data.password);
    return { url: await storeJpeg(sb, `wissen/uploads/${crypto.randomUUID()}.jpg`, data.imageBase64) };
  });

export const listArticlesAdmin = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => adminOnly.extend({ kind: z.enum(ARTICLE_KINDS) }).parse(input))
  .handler(async ({ data }): Promise<Article[]> => {
    const sb = await admin(data.password);
    const { ARTICLE_COLUMNS, toArticles, readArticleOrder } = await import('./site-content.server');
    const mode = await readArticleOrder(data.kind);
    let base = sb.from('knowledge_articles').select(ARTICLE_COLUMNS).eq('kind', data.kind);
    for (const term of articleOrderTerms(mode)) base = base.order(term.field, { ascending: term.ascending });
    const { data: rows, error } = await base.limit(1000);
    if (error) throw new Error('Die Artikel konnten nicht geladen werden.');
    return toArticles(rows ?? []);
  });

export const getArticleOrder = createServerFn({ method: 'GET' })
  .inputValidator((input: unknown) => z.object({ kind: z.enum(ARTICLE_KINDS) }).parse(input))
  .handler(async ({ data }) => {
    const { readArticleOrder } = await import('./site-content.server');
    return readArticleOrder(data.kind);
  });

export const saveArticleOrder = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => adminOnly.extend({ kind: z.enum(ARTICLE_KINDS), mode: articleOrderSchema, ids: z.array(z.string().uuid()).max(1000) }).parse(input))
  .handler(async ({ data }) => {
    const sb = await admin(data.password);
    const { error } = await sb.rpc('save_article_order', { p_kind: data.kind, p_mode: data.mode, p_ids: data.ids });
    if (error) throw new Error('Die Anordnung konnte nicht gespeichert werden. Bitte die Liste neu laden und erneut versuchen.');
    return { ok: true };
  });

export const saveArticle = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => adminOnly.extend({ id: z.string().uuid().nullable(), article: articleSchema }).parse(input))
  .handler(async ({ data }): Promise<{ ok: true; id: string } | { ok: false; error: string }> => {
    const sb = await admin(data.password);
    const row = { ...data.article, updated_at: new Date().toISOString() };
    const query = data.id ? sb.from('knowledge_articles').update(row).eq('id', data.id) : sb.from('knowledge_articles').insert(row);
    const { data: saved, error } = await query.select('id').single();
    if (error?.code === '23505') return { ok: false, error: 'Diese Adresse wird schon von einem anderen Artikel verwendet.' };
    if (error || !saved) throw new Error('Der Artikel konnte nicht gespeichert werden.');
    return { ok: true, id: saved.id };
  });

export const deleteArticle = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => adminOnly.extend({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data }) => {
    const sb = await admin(data.password);
    const { data: row } = await sb.from('knowledge_articles').select('body,cover_url').eq('id', data.id).maybeSingle();
    const { error } = await sb.from('knowledge_articles').delete().eq('id', data.id);
    if (error) throw new Error('Der Artikel konnte nicht gelöscht werden.');
    if (row) {
      const { removeContentFiles } = await import('./site-content.server');
      await removeContentFiles([row.cover_url, ...[...row.body.matchAll(/\]\((https:\/\/[^)\s]+)\)/g)].map((m) => m[1])]);
    }
    return { ok: true };
  });

export const addGalleryPhoto = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => adminOnly.extend(galleryMetaSchema.shape).extend({ imageBase64: jpegBase64, thumbBase64: jpegBase64, width: z.number().int().positive().max(10000), height: z.number().int().positive().max(10000) }).parse(input))
  .handler(async ({ data }) => {
    const sb = await admin(data.password);
    const base = `galerie/${data.year}/${crypto.randomUUID()}`;
    const image_url = await storeJpeg(sb, `${base}.jpg`, data.imageBase64);
    const thumb_url = await storeJpeg(sb, `${base}-t.jpg`, data.thumbBase64);
    // Neue Bilder stehen im Jahr zuvorderst.
    const { data: first } = await sb.from('gallery_items').select('sort_order').eq('year', data.year).order('sort_order').limit(1).maybeSingle();
    const { error } = await sb.from('gallery_items').insert({ year: data.year, caption: data.caption, image_url, thumb_url, width: data.width, height: data.height, sort_order: (first?.sort_order ?? 0) - 1 });
    if (error) throw new Error('Das Foto konnte nicht gespeichert werden.');
    return { ok: true };
  });

export const addGalleryVideo = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => adminOnly.extend(galleryMetaSchema.shape).extend({ video_url: z.string().trim().max(500).refine((url) => videoSource(url) !== null, 'Bitte eine YouTube-, Vimeo- oder MP4-Adresse angeben.') }).parse(input))
  .handler(async ({ data }) => {
    const sb = await admin(data.password);
    const { data: last } = await sb.from('gallery_items').select('sort_order').eq('year', data.year).order('sort_order', { ascending: false }).limit(1).maybeSingle();
    const { error } = await sb.from('gallery_items').insert({ year: data.year, caption: data.caption, video_url: data.video_url, sort_order: (last?.sort_order ?? 0) + 1 });
    if (error) throw new Error('Das Video konnte nicht gespeichert werden.');
    return { ok: true };
  });

export const updateGalleryItem = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => adminOnly.extend(galleryMetaSchema.shape).extend({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data }) => {
    const sb = await admin(data.password);
    const { error } = await sb.from('gallery_items').update({ year: data.year, caption: data.caption }).eq('id', data.id);
    if (error) throw new Error('Die Änderung konnte nicht gespeichert werden.');
    return { ok: true };
  });

export const deleteGalleryItem = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => adminOnly.extend({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data }) => {
    const sb = await admin(data.password);
    const { data: row } = await sb.from('gallery_items').select('image_url,thumb_url,video_url').eq('id', data.id).maybeSingle();
    const { error } = await sb.from('gallery_items').delete().eq('id', data.id);
    if (error) throw new Error('Der Eintrag konnte nicht gelöscht werden.');
    if (row) {
      const { removeContentFiles } = await import('./site-content.server');
      await removeContentFiles([row.image_url, row.thumb_url, row.video_url]);
    }
    return { ok: true };
  });

export const listContactMessages = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => adminOnly.parse(input))
  .handler(async ({ data }): Promise<ContactMessage[]> => {
    const sb = await admin(data.password);
    const { data: rows, error } = await sb.from('contact_messages').select('id,created_at,name,email,subject,message,handled').order('created_at', { ascending: false }).limit(200);
    if (error) throw new Error('Die Nachrichten konnten nicht geladen werden.');
    return rows ?? [];
  });

export const setContactHandled = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => adminOnly.extend({ id: z.string().uuid(), handled: z.boolean() }).parse(input))
  .handler(async ({ data }) => {
    const sb = await admin(data.password);
    const { error } = await sb.from('contact_messages').update({ handled: data.handled }).eq('id', data.id);
    if (error) throw new Error('Die Änderung konnte nicht gespeichert werden.');
    return { ok: true };
  });

export const deleteContactMessage = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => adminOnly.extend({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data }) => {
    const sb = await admin(data.password);
    const { error } = await sb.from('contact_messages').delete().eq('id', data.id);
    if (error) throw new Error('Die Nachricht konnte nicht gelöscht werden.');
    return { ok: true };
  });

export type { GalleryItem };

/* ---------- Redaktion: Gästebuch ---------- */

export const listGuestbookAdmin = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => adminOnly.parse(input))
  .handler(async ({ data }): Promise<GuestbookAdminEntry[]> => {
    const sb = await admin(data.password);
    const { data: rows, error } = await sb.from('guestbook_entries').select('id,created_at,name,place,email,message,reply,approved').order('created_at', { ascending: false }).limit(500);
    if (error) throw new Error('Das Gästebuch konnte nicht geladen werden.');
    return rows ?? [];
  });

/** Freigeben, wieder verbergen oder beantworten. */
export const updateGuestbookEntry = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => adminOnly.extend({ id: z.string().uuid(), approved: z.boolean(), reply: z.string().trim().max(2000) }).parse(input))
  .handler(async ({ data }) => {
    const sb = await admin(data.password);
    const { error } = await sb.from('guestbook_entries').update({ approved: data.approved, reply: data.reply }).eq('id', data.id);
    if (error) throw new Error('Die Änderung konnte nicht gespeichert werden.');
    return { ok: true };
  });

export const deleteGuestbookEntry = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => adminOnly.extend({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data }) => {
    const sb = await admin(data.password);
    const { error } = await sb.from('guestbook_entries').delete().eq('id', data.id);
    if (error) throw new Error('Der Eintrag konnte nicht gelöscht werden.');
    return { ok: true };
  });

/* ---------- Redaktion: offene Eingänge ---------- */

/** Was auf die Redaktion wartet: neue Leserfotos, unerledigte Nachrichten, Gästebucheinträge ohne Freigabe, neue Likes. */
export const getAdminInbox = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => adminOnly.parse(input))
  .handler(async ({ data }): Promise<AdminInbox> => {
    const sb = await admin(data.password);
    const seen = await readLikesSeen(sb);
    const likesSince = (type: 'ticker' | 'gallery') => sb.from('likes').select('id', { count: 'exact', head: true }).eq('target_type', type).gt('created_at', seen[type]);
    const [photos, contact, guestbook, tickerLikes, galleryLikes] = await Promise.all([
      sb.from('photo_submissions').select('id', { count: 'exact', head: true }).eq('seen', false),
      sb.from('contact_messages').select('id', { count: 'exact', head: true }).eq('handled', false),
      sb.from('guestbook_entries').select('id', { count: 'exact', head: true }).eq('approved', false),
      likesSince('ticker'),
      likesSince('gallery'),
    ]);
    if (photos.error || contact.error || guestbook.error) throw new Error('Die Eingänge konnten nicht geladen werden.');
    return { photos: photos.count ?? 0, contact: contact.count ?? 0, guestbook: guestbook.count ?? 0, tickerLikes: tickerLikes.count ?? 0, galleryLikes: galleryLikes.count ?? 0 };
  });

type LikesSeen = { ticker: string; gallery: string };
/** Bis wann die Redaktion Likes gesehen hat; beim ersten Mal ab jetzt, damit alte Likes nicht als neu erscheinen. */
async function readLikesSeen(sb: Awaited<ReturnType<typeof admin>>): Promise<LikesSeen> {
  const { data: row } = await sb.from('site_content').select('content').eq('key', LIKES_SEEN_KEY).maybeSingle();
  const c = (row?.content ?? null) as Partial<LikesSeen> | null;
  const now = new Date().toISOString();
  const seen = { ticker: typeof c?.ticker === 'string' ? c.ticker : now, gallery: typeof c?.gallery === 'string' ? c.gallery : now };
  if (!row) await sb.from('site_content').upsert({ key: LIKES_SEEN_KEY, content: seen, updated_at: now });
  return seen;
}

/** Likes eines Bereichs gelten als gesehen, sobald die Redaktion ihn öffnet. */
export const markLikesSeen = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => adminOnly.extend({ type: z.enum(['ticker', 'gallery']) }).parse(input))
  .handler(async ({ data }) => {
    const sb = await admin(data.password);
    const seen = await readLikesSeen(sb);
    const now = new Date().toISOString();
    const { error } = await sb.from('site_content').upsert({ key: LIKES_SEEN_KEY, content: { ...seen, [data.type]: now }, updated_at: now });
    if (error) throw new Error('Speichern fehlgeschlagen');
    return { ok: true };
  });
