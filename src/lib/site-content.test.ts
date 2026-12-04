import { describe, expect, it } from 'vitest';
import { articleSchema, guestbookSchema, inboxBadges, inboxSummary, contactSchema, contentPath, groupByYear, parseBody, parseInline, slugify, storedWebcams, twintLink, twintLinkSchema, videoSource, webcamSchema } from './site-content';

describe('webcams', () => {
  const cam = { name: 'Arbon', source: 'wetter-arbon.ch', source_url: 'https://www.wetter-arbon.ch', image_url: 'https://webcam.example/bild.jpg', large_url: '' };
  it('needs a place and a secure image address, the source link may stay empty', () => {
    expect(webcamSchema.safeParse(cam).success).toBe(true);
    expect(webcamSchema.safeParse({ ...cam, source_url: '' }).success).toBe(true);
    expect(webcamSchema.safeParse({ ...cam, name: ' ' }).success).toBe(false);
    expect(webcamSchema.safeParse({ ...cam, image_url: 'http://webcam.example/bild.jpg' }).success).toBe(false);
  });
  it('shows the middle of the picture unless a section between left (0) and right (100) is chosen', () => {
    expect(webcamSchema.parse(cam).focus).toBe(50);
    expect(webcamSchema.parse({ ...cam, focus: 20 }).focus).toBe(20);
    expect(webcamSchema.safeParse({ ...cam, focus: 120 }).success).toBe(false);
  });
  it('drops unusable stored entries instead of the whole list', () => {
    expect(storedWebcams({ items: [cam, { name: 'Ohne Bild' }, null] })).toEqual([{ ...cam, focus: 50 }]);
    expect(storedWebcams(null)).toEqual([]);
  });
});

describe('gallery', () => {
  it('shows the newest year first and keeps the saved order within a year', () => {
    const items = [{ year: 2012, sort_order: 2, id: 'c' }, { year: 2026, sort_order: 5, id: 'b' }, { year: 2026, sort_order: 1, id: 'a' }];
    expect(groupByYear(items).map((group) => [group.year, group.items.map((item) => item.id)])).toEqual([[2026, ['a', 'b']], [2012, ['c']]]);
  });
  it('embeds YouTube and Vimeo, plays MP4 files and refuses other addresses', () => {
    expect(videoSource('https://www.youtube.com/watch?v=dv0KHFcqE1c')).toEqual({ kind: 'frame', src: 'https://www.youtube-nocookie.com/embed/dv0KHFcqE1c' });
    expect(videoSource('https://vimeo.com/433275892')).toEqual({ kind: 'frame', src: 'https://player.vimeo.com/video/433275892' });
    expect(videoSource('https://example.ch/film.mp4')).toEqual({ kind: 'file', src: 'https://example.ch/film.mp4' });
    expect(videoSource('https://example.ch/seite')).toBeNull();
    expect(videoSource('javascript:alert(1)')).toBeNull();
  });
});

describe('contact form', () => {
  const message = { name: 'Anna Muster', email: 'anna@example.ch', subject: '', message: 'Grüezi, eine Frage zum Radar.', website: '' };
  it('requires name, valid e-mail and a message; the subject is optional', () => {
    expect(contactSchema.safeParse(message).success).toBe(true);
    expect(contactSchema.safeParse({ ...message, name: ' ' }).success).toBe(false);
    expect(contactSchema.safeParse({ ...message, email: 'anna@' }).success).toBe(false);
    expect(contactSchema.safeParse({ ...message, message: 'Hi' }).success).toBe(false);
  });
  it('rejects automatic senders that fill the hidden field and overlong messages', () => {
    expect(contactSchema.safeParse({ ...message, website: 'https://spam.example' }).success).toBe(false);
    expect(contactSchema.safeParse({ ...message, message: 'x'.repeat(4001) }).success).toBe(false);
  });
});

describe('articles', () => {
  it('builds an address from a title with umlauts', () => {
    expect(slugify('Föhn & «Schwarze Bise»')).toBe('foehn-schwarze-bise');
    expect(articleSchema.shape.slug.safeParse('Föhn').success).toBe(false);
  });
  it('splits a text into headings, paragraphs, lists and grouped pictures', () => {
    const blocks = parseBody('## Was ist die Bise?\n\nEin **kalter** Wind.\nZweite Zeile.\n\n- Norden\n- Osten\n\n![Karte](https://x.ch/a.jpg)\n\n![](https://x.ch/b.mp4)\n\nSchluss.');
    expect(blocks.map((block) => block.type)).toEqual(['heading', 'paragraph', 'list', 'media', 'paragraph']);
    expect(blocks[0]).toEqual({ type: 'heading', text: 'Was ist die Bise?' });
    expect(blocks[1]).toEqual({ type: 'paragraph', lines: [[{ text: 'Ein ' }, { text: 'kalter', bold: true }, { text: ' Wind.' }], [{ text: 'Zweite Zeile.' }]] });
    expect(blocks[3]).toEqual({ type: 'media', items: [{ url: 'https://x.ch/a.jpg', caption: 'Karte', video: false }, { url: 'https://x.ch/b.mp4', caption: '', video: true }] });
  });
  it('links only to pages of the site or secure addresses', () => {
    expect(parseInline('Mehr [hier](/wissenswertes/nebel).')).toEqual([{ text: 'Mehr ' }, { text: 'hier', href: '/wissenswertes/nebel' }, { text: '.' }]);
    expect(parseInline('[böse](javascript:alert(1))').some((part) => part.href)).toBe(false);
  });
});

describe('stored files', () => {
  it('recognises own files and ignores foreign or unsafe addresses', () => {
    expect(contentPath('https://x.supabase.co/storage/v1/object/public/inhalte/galerie/2026/a-t.jpg')).toBe('galerie/2026/a-t.jpg');
    expect(contentPath('https://webcam.example/bild.jpg')).toBeNull();
    expect(contentPath('https://x.supabase.co/storage/v1/object/public/inhalte/../ticker/a.jpg')).toBeNull();
    expect(contentPath(null)).toBeNull();
  });
});

describe('guestbook and inbox', () => {
  const entry = { name: 'Heidi', place: 'Amriswil', email: 'heidi@example.ch', message: 'Tolle Wetterseite!', website: '' };
  it('needs a name, a valid e-mail and a text; the place may stay empty and the hidden field must be empty', () => {
    expect(guestbookSchema.safeParse(entry).success).toBe(true);
    expect(guestbookSchema.safeParse({ ...entry, place: '' }).success).toBe(true);
    expect(guestbookSchema.safeParse({ ...entry, name: ' ' }).success).toBe(false);
    expect(guestbookSchema.safeParse({ ...entry, email: 'heidi' }).success).toBe(false);
    expect(guestbookSchema.safeParse({ ...entry, website: 'https://spam.example' }).success).toBe(false);
  });
  it('shows new photos on the ticker tab and messages plus guestbook entries on the content tab', () => {
    expect(inboxBadges({ photos: 1, contact: 0, guestbook: 0, tickerLikes: 0, galleryLikes: 0 })).toEqual({ ticker: 1, inhalte: 0, total: 1 });
    expect(inboxBadges({ photos: 0, contact: 2, guestbook: 1, tickerLikes: 0, galleryLikes: 0 })).toEqual({ ticker: 0, inhalte: 3, total: 3 });
    expect(inboxBadges({ photos: 0, contact: 0, guestbook: 0, tickerLikes: 0, galleryLikes: 0 }).total).toBe(0);
  });
  it('counts new likes on the ticker and gallery tabs and summarises them', () => {
    const inbox = { photos: 0, contact: 0, guestbook: 1, tickerLikes: 2, galleryLikes: 1 };
    expect(inboxBadges(inbox)).toEqual({ ticker: 2, inhalte: 2, total: 4 });
    expect(inboxSummary(inbox)).toEqual(['3 neue Likes', '1 Gästebucheintrag']);
    expect(inboxSummary({ photos: 0, contact: 0, guestbook: 0, tickerLikes: 1, galleryLikes: 0 })).toEqual(['1 neues Like']);
  });
});

describe('TWINT payment link', () => {
  it('accepts only the official https://go.twint.ch/ payment link', () => {
    expect(twintLink(' https://go.twint.ch/1/e/tw?tw=acq.abc ')).toBe('https://go.twint.ch/1/e/tw?tw=acq.abc');
    expect(twintLink('http://go.twint.ch/1/e/tw?tw=acq.abc')).toBeNull();
    expect(twintLink('https://go.twint.ch.example.com/1/e')).toBeNull();
    expect(twintLink('https://twint.ch-verifia.com/pay')).toBeNull();
    expect(twintLink('https://user@go.twint.ch/1/e')).toBeNull();
    expect(twintLink('javascript:alert(1)')).toBeNull();
    expect(twintLink('https://go.twint.ch/')).toBeNull();
    expect(twintLink(undefined)).toBeNull();
  });
  it('lets the editor clear the link but not store a foreign address', () => {
    expect(twintLinkSchema.safeParse('').success).toBe(true);
    expect(twintLinkSchema.safeParse('https://go.twint.ch/1/e/tw?tw=acq.abc').success).toBe(true);
    expect(twintLinkSchema.safeParse('https://example.com/spende').success).toBe(false);
  });
  it('accepts the supplied RaiseNow PayLink on read and write', () => {
    expect(twintLink('https://pay.raisenow.io/wzcxh')).toBe('https://pay.raisenow.io/wzcxh');
    expect(twintLinkSchema.safeParse('https://pay.raisenow.io/wzcxh').success).toBe(true);
    expect(twintLink('https://donate.raisenow.io/wzcxh')).toBe('https://donate.raisenow.io/wzcxh');
  });
  it('rejects RaiseNow lookalikes, terminal links and unsafe payment addresses', () => {
    for (const value of ['https://terminal.raisenow.io/wzcxh', 'https://pay.raisenow.io.example.com/wzcxh', 'http://pay.raisenow.io/wzcxh', 'https://user@pay.raisenow.io/wzcxh', 'https://pay.raisenow.io:8443/wzcxh', 'https://pay.raisenow.io/']) {
      expect(twintLink(value)).toBeNull();
      expect(twintLinkSchema.safeParse(value).success).toBe(false);
    }
  });
});
