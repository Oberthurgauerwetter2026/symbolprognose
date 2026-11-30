import { describe, expect, it } from 'vitest';
import { announcementId, announcementLive, announcementSchema, installationAnnouncement, shouldShowAnnouncement, storedAnnouncement, type Announcement } from './announcement';

const base: Announcement = { active: true, title: 'Neue Webseite', body: 'Viel Spass!', from: '2026-12-01T06:00:00.000Z', until: '2026-12-08T06:00:00.000Z', share: true };
const at = (iso: string) => Date.parse(iso);

describe('Mitteilung auf der Startseite', () => {
  it('lädt die Installationsvorlage ohne Einschaltung, Zeitraum oder Teilen zu ändern', () => {
    const current = { ...base, active: false, share: false };
    const result = installationAnnouncement(current);
    expect(result.active).toBe(false);
    expect(result.share).toBe(false);
    expect(result.from).toBe('2026-12-01T06:00:00.000Z');
    expect(result.until).toBe('2026-12-08T06:00:00.000Z');
    expect(announcementLive(result, at('2026-12-02T10:00:00Z'))).toBe(false);
    expect(announcementLive({ ...result, active: true }, at('2026-12-02T10:00:00Z'))).toBe(true);
    expect(announcementLive({ ...result, active: true }, at('2026-12-08T06:00:00Z'))).toBe(false);
  });

  it('ist nur im gewählten Zeitraum aktiv', () => {
    expect(announcementLive(base, at('2026-12-01T05:59:59Z'))).toBe(false);
    expect(announcementLive(base, at('2026-12-01T06:00:00Z'))).toBe(true);
    expect(announcementLive(base, at('2026-12-08T05:59:59Z'))).toBe(true);
    expect(announcementLive(base, at('2026-12-08T06:00:00Z'))).toBe(false);
  });

  it('gilt ohne Grenzen, solange sie eingeschaltet ist', () => {
    expect(announcementLive({ ...base, from: '', until: '' }, at('2030-01-01T00:00:00Z'))).toBe(true);
    expect(announcementLive({ ...base, active: false }, at('2026-12-02T00:00:00Z'))).toBe(false);
  });

  it('erscheint nach dem Wegklicken nicht wieder', () => {
    const now = at('2026-12-02T10:00:00Z');
    expect(shouldShowAnnouncement(base, now, null)).toBe(true);
    expect(shouldShowAnnouncement(base, now, announcementId(base))).toBe(false);
    expect(shouldShowAnnouncement(base, now + 6 * 3600_000, announcementId(base))).toBe(false);
  });

  it('zeigt eine neue Mitteilung wieder allen einmal', () => {
    const next = { ...base, body: 'Jetzt mit Seetemperatur.' };
    expect(shouldShowAnnouncement(next, at('2026-12-02T10:00:00Z'), announcementId(base))).toBe(true);
    // Nur der Teilen-Knopf oder das Ende geändert: keine neue Mitteilung.
    expect(announcementId({ ...base, share: false, until: '' })).toBe(announcementId(base));
  });

  it('zeigt bei fehlendem oder ungültigem Inhalt nichts', () => {
    expect(announcementLive(storedAnnouncement(null), Date.now())).toBe(false);
    expect(announcementLive(storedAnnouncement({ active: true, title: 5 }), Date.now())).toBe(false);
    expect(announcementSchema.safeParse({ ...base, title: '', body: '' }).success).toBe(false);
    expect(announcementSchema.safeParse({ ...base, until: base.from }).success).toBe(false);
  });
});
