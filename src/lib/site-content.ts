import { z } from 'zod';

/** Regeln und Formate der redaktionellen Rubriken (Webcams, Galerie, Wissenswertes, Kontakt, Impressum). Rein und getestet. */

const httpsUrl = z.string().trim().max(500).regex(/^https:\/\/\S+$/, 'Adresse muss mit https:// beginnen');
const optionalHttps = z.union([z.literal(''), httpsUrl]);

export const webcamSchema = z.object({
  name: z.string().trim().min(1, 'Ort fehlt').max(60),
  source: z.string().trim().max(80),
  source_url: optionalHttps,
  image_url: httpsUrl,
  large_url: optionalHttps,
  /** Bildausschnitt bei Rundum-Kameras: 0 = linker Rand, 100 = rechter Rand des Panoramas. */
  focus: z.number().int().min(0).max(100).default(50),
  fog_enabled: z.boolean().optional(),
  lat: z.number().min(47.3).max(47.8).nullable().optional(),
  lon: z.number().min(9).max(9.6).nullable().optional(),
});
export type Webcam = z.infer<typeof webcamSchema>;
export const webcamsSchema = z.array(webcamSchema).max(40);

/** Gespeicherte Liste lesen; einzelne unbrauchbare Einträge fallen weg statt die ganze Seite. */
export function storedWebcams(content: unknown): Webcam[] {
  const items = (content as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return [];
  return items.flatMap((item) => {
    const parsed = webcamSchema.safeParse({ large_url: '', source_url: '', source: '', ...(item as object) });
    return parsed.success ? [parsed.data] : [];
  });
}

/** «wissen» = Wissenswertes (feste Reihenfolge), «news» = Beiträge mit Datum (neueste zuerst). */
export const ARTICLE_KINDS = ['wissen', 'news'] as const;
export type ArticleKind = (typeof ARTICLE_KINDS)[number];

export const articleSchema = z.object({
  slug: z.string().trim().min(1).max(80).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Adresse: nur Kleinbuchstaben, Zahlen und Bindestriche'),
  title: z.string().trim().min(1, 'Titel fehlt').max(120),
  summary: z.string().trim().max(240),
  body: z.string().max(60000),
  cover_url: z.union([z.null(), httpsUrl]),
  sort_order: z.number().int().min(0).max(9999),
  published: z.boolean(),
  kind: z.enum(ARTICLE_KINDS),
  published_at: z.string().datetime({ offset: true }),
});
export type ArticleInput = z.infer<typeof articleSchema>;
export interface Article extends ArticleInput { id: string; updated_at: string; created_at: string | null }
export type ArticleCard = Pick<Article, 'id' | 'slug' | 'title' | 'summary' | 'cover_url' | 'published_at'>;

/** Adresse aus einem Titel: Umlaute ausgeschrieben, nur a–z, 0–9 und Bindestriche. */
export function slugify(title: string): string {
  return title.toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}

export const galleryMetaSchema = z.object({
  year: z.number().int().min(1990).max(2100),
  caption: z.string().trim().max(200),
});
export interface GalleryItem { id: string; year: number; caption: string; image_url: string | null; thumb_url: string | null; width: number | null; height: number | null; video_url: string | null; sort_order: number }

/** Neueste Jahre zuerst; innerhalb des Jahres in der gespeicherten Reihenfolge. */
export function groupByYear<T extends { year: number; sort_order: number }>(items: T[]): { year: number; items: T[] }[] {
  const years = new Map<number, T[]>();
  for (const item of items) years.set(item.year, [...(years.get(item.year) ?? []), item]);
  return [...years.entries()].sort((a, b) => b[0] - a[0]).map(([year, list]) => ({ year, items: [...list].sort((a, b) => a.sort_order - b.sort_order) }));
}

export type VideoSource = { kind: 'frame'; src: string } | { kind: 'file'; src: string };
/** YouTube/Vimeo werden eingebettet, eine MP4-Adresse direkt abgespielt; alles andere ist kein Video. */
export function videoSource(url: string): VideoSource | null {
  const yt = url.match(/^https:\/\/(?:www\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{6,20})/);
  if (yt) return { kind: 'frame', src: `https://www.youtube-nocookie.com/embed/${yt[1]}` };
  const vimeo = url.match(/^https:\/\/(?:www\.)?vimeo\.com\/(\d+)/);
  if (vimeo) return { kind: 'frame', src: `https://player.vimeo.com/video/${vimeo[1]}` };
  if (/^https:\/\/\S+\.mp4$/i.test(url)) return { kind: 'file', src: url };
  return null;
}

export const contactSchema = z.object({
  name: z.string().trim().min(1, 'Bitte gib deinen Namen an.').max(100),
  email: z.string().trim().max(200).email('Bitte gib eine gültige E-Mail-Adresse an.'),
  subject: z.string().trim().max(150),
  message: z.string().trim().min(5, 'Bitte schreib eine Nachricht.').max(4000),
  /** Unsichtbares Feld: Menschen lassen es leer, automatische Absender füllen es aus. */
  website: z.string().max(0),
});
export type ContactInput = z.infer<typeof contactSchema>;
export const CONTACT_BURST = 10; // max. Nachrichten aller Besucher pro 10 Minuten
export interface ContactMessage { id: string; created_at: string; name: string; email: string; subject: string; message: string; handled: boolean }

export const guestbookSchema = z.object({
  name: z.string().trim().min(1, 'Bitte gib deinen Namen an.').max(80),
  place: z.string().trim().max(80),
  email: z.string().trim().max(200).email('Bitte gib eine gültige E-Mail-Adresse an.'),
  message: z.string().trim().min(5, 'Bitte schreib einen Eintrag.').max(2000),
  /** Unsichtbares Feld: Menschen lassen es leer, automatische Absender füllen es aus. */
  website: z.string().max(0),
});
export const GUESTBOOK_BURST = 6; // max. Einträge aller Besucher pro 10 Minuten
/** Öffentlich sichtbarer Teil eines Eintrags: nie die E-Mail-Adresse. */
export interface GuestbookEntry { id: string; created_at: string; name: string; place: string; message: string; reply: string }
export interface GuestbookAdminEntry extends GuestbookEntry { email: string; approved: boolean }

/** Offene Eingänge der Redaktion: neue Leserfotos, unerledigte Nachrichten, Gästebucheinträge ohne Freigabe. */
export interface AdminInbox { photos: number; contact: number; guestbook: number; tickerLikes: number; galleryLikes: number }
/** Speicher der Zeitpunkte, bis zu denen die Redaktion Likes gesehen hat (privat, nicht öffentlich lesbar). */
export const LIKES_SEEN_KEY = 'likes_seen';
/** Zahl je Reiter: Leserfotos und Ticker-Likes gehören zum Ticker, Nachrichten, Gästebuch und Galerie-Likes zu den Inhalten. */
export function inboxBadges(inbox: AdminInbox): { ticker: number; inhalte: number; total: number } {
  const n = (v: number | undefined) => Math.max(0, v ?? 0);
  const ticker = n(inbox.photos) + n(inbox.tickerLikes);
  const inhalte = n(inbox.contact) + n(inbox.guestbook) + n(inbox.galleryLikes);
  return { ticker, inhalte, total: ticker + inhalte };
}
/** Kurze Übersicht der Neuigkeiten für die Kopfzeile der Redaktion, nur Einträge mit Zahl. */
export function inboxSummary(inbox: AdminInbox): string[] {
  const likes = Math.max(0, inbox.tickerLikes ?? 0) + Math.max(0, inbox.galleryLikes ?? 0);
  const items: [number, string, string][] = [
    [likes, 'neues Like', 'neue Likes'],
    [inbox.photos, 'Leserfoto', 'Leserfotos'],
    [inbox.guestbook, 'Gästebucheintrag', 'Gästebucheinträge'],
    [inbox.contact, 'Nachricht', 'Nachrichten'],
  ];
  return items.filter(([c]) => c > 0).map(([c, one, many]) => `${c} ${c === 1 ? one : many}`);
}

export const pageTextSchema = z.string().max(20000);
/** Frei bearbeitbare Seitentexte; «post» ist der Hinweis auf der Post-Seite /tagesprognose-post-obt. */
export const PAGE_KEYS = ['impressum', 'kontakt', 'post'] as const;
export type PageKey = (typeof PAGE_KEYS)[number];

/** Speicherort des TWINT-Zahlungslinks der Seite «Unterstützen». */
export const TWINT_KEY = 'twint';
/**
 * Gültiger TWINT-Zahlungslink oder null. Nur offizielle TWINT- und RaiseNow-Zahlungsadressen gelten,
 * damit ein Tipp auf den Spendencode nie auf eine fremde Seite führt.
 */
export function twintLink(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value || value.length > 600 || /\s/.test(value)) return null;
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  const allowedHosts = ['go.twint.ch', 'pay.raisenow.io', 'donate.raisenow.io'];
  if (url.protocol !== 'https:' || !allowedHosts.includes(url.hostname) || url.port || url.username || url.password) return null;
  return url.pathname.length > 1 ? url.toString() : null;
}
/** Eingabe der Redaktion: leer (kein Link) oder ein gültiger TWINT-Zahlungslink. */
export const twintLinkSchema = z.string().trim().max(600).refine((v) => v === '' || twintLink(v) !== null, 'Bitte einen offiziellen HTTPS-Zahlungslink von go.twint.ch, pay.raisenow.io oder donate.raisenow.io eingeben.');

/* ---------- Textformat der Artikel ---------- */

export type Inline = { text: string; bold?: true; href?: string };
export type Block =
  | { type: 'heading'; text: string }
  | { type: 'paragraph'; lines: Inline[][] }
  | { type: 'list'; items: Inline[][] }
  | { type: 'media'; items: { url: string; caption: string; video: boolean }[] };

const SAFE_HREF = /^(\/[\w\-/]*|https:\/\/\S+)$/;

/** `**fett**` und `[Text](Adresse)`; Adressen nur seitenintern (`/…`) oder https. */
export function parseInline(text: string, bold = false): Inline[] {
  const out: Inline[] = [];
  const pattern = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  const plain = (value: string) => { if (value) out.push(bold ? { text: value, bold: true } : { text: value }); };
  for (const match of text.matchAll(pattern)) {
    plain(text.slice(last, match.index));
    if (match[1] !== undefined) out.push(...parseInline(match[1], true));
    else if (match[2] !== undefined && match[3] !== undefined && SAFE_HREF.test(match[3])) out.push(bold ? { text: match[2], bold: true, href: match[3] } : { text: match[2], href: match[3] });
    else plain(match[2] ?? '');
    last = match.index + match[0].length;
  }
  plain(text.slice(last));
  return out;
}

const MEDIA = /^!\[([^\]]*)\]\((https:\/\/[^)\s]+)\)$/;

/** Absätze durch Leerzeilen getrennt; `## Titel`, `- Punkt`, `![Legende](Bildadresse)`. Aufeinanderfolgende Bilder bilden eine Gruppe. */
export function parseBody(body: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of body.replace(/\r/g, '').split(/\n{2,}/)) {
    const part = raw.trim();
    if (!part) continue;
    const lines = part.split('\n').map((line) => line.trim()).filter(Boolean);
    const media = lines.map((line) => line.match(MEDIA));
    if (media.every(Boolean)) {
      const items = media.map((m) => ({ caption: m![1] ?? '', url: m![2]!, video: /\.mp4$/i.test(m![2]!) }));
      const previous = blocks[blocks.length - 1];
      if (previous?.type === 'media') previous.items.push(...items); else blocks.push({ type: 'media', items });
    } else if (part.startsWith('## ')) {
      blocks.push({ type: 'heading', text: lines.join(' ').replace(/^##\s+/, '').replace(/\*\*/g, '') });
    } else if (lines.every((line) => line.startsWith('- '))) {
      blocks.push({ type: 'list', items: lines.map((line) => parseInline(line.slice(2))) });
    } else {
      blocks.push({ type: 'paragraph', lines: lines.map((line) => parseInline(line)) });
    }
  }
  return blocks;
}

export const CONTENT_BUCKET = 'inhalte';
/** Pfad einer eigenen Datei in der Bildablage; fremde Adressen (z. B. Webcams) ergeben null. */
export function contentPath(url: string | null | undefined): string | null {
  const marker = `/storage/v1/object/public/${CONTENT_BUCKET}/`;
  const at = url?.indexOf(marker) ?? -1;
  if (!url || at < 0) return null;
  const path = decodeURIComponent(url.slice(at + marker.length));
  return /^[\w\-./]+$/.test(path) && !path.includes('..') ? path : null;
}
