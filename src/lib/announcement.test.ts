import { describe, expect, it } from 'vitest';
import { announcementId, announcementLive, announcementSchema, installationAnnouncement, newYearAnnouncement, warningInfoAnnouncement, shouldShowAnnouncement, storedAnnouncement, type Announcement } from './announcement';

const base: Announcement = { active: true, title: 'Neue Webseite', body: 'Viel Spass!', from: '2026-12-01T06:00:00.000Z', until: '2026-12-08T06:00:00.000Z', share: true, installation: false, warningInfo: false, confetti: false };
const at = (iso: string) => Date.parse(iso);

describe('Mitteilung auf der Startseite', () => {
  it('übernimmt bestehende Mitteilungen ohne Konfetti unverändert', () => {
    const { confetti, ...legacy } = base;
    expect(storedAnnouncement(legacy)).toEqual(base);
    expect(confetti).toBe(false);
  });

  it('setzt die Neujahrsvorlage mit Konfetti, ohne Zeitraum oder Freigabe zu ändern', () => {
    const current = { ...base, active: false, share: false };
    const result = newYearAnnouncement(current);
    expect(result.title).toBe('Frohes neues Jahr!');
    expect(result.body).toContain('gesundes, glückliches');
    expect(result.confetti).toBe(true);
    expect(result.active).toBe(false);
    expect(result.share).toBe(false);
    expect(result.from).toBe(current.from);
    expect(result.until).toBe(current.until);
  });

  it('zeigt eine Mitteilung wegen Konfetti allein nicht erneut', () => {
    expect(announcementId({ ...base, confetti: true })).toBe(announcementId(base));
  });

  it('lässt den Warnungshinweis bei bestehenden Mitteilungen ausgeschaltet', () => {
    const { warningInfo, ...legacy } = base;
    expect(storedAnnouncement(legacy).warningInfo).toBe(false);
    expect(warningInfo).toBe(false);
  });

  it('schaltet den Warnungshinweis ohne Änderungen am eigenen Inhalt hinzu', () => {
    const current = { ...base, active: false, installation: true };
    expect(warningInfoAnnouncement(current)).toEqual({ ...current, warningInfo: true });
    expect(announcementLive(warningInfoAnnouncement(current), at('2026-12-02T10:00:00Z'))).toBe(false);
  });

  it('schaltet nur den Warnungszusatz wieder aus', () => {
    expect(warningInfoAnnouncement(warningInfoAnnouncement(base), false)).toEqual(base);
  });

  it('kann den Warnungshinweis allein im gewählten Zeitraum anzeigen', () => {
    const onlyWarning = { ...base, title: '', body: '', warningInfo: true };
    expect(announcementSchema.safeParse(onlyWarning).success).toBe(true);
    expect(announcementLive(onlyWarning, at('2026-12-02T10:00:00Z'))).toBe(true);
    expect(announcementLive(onlyWarning, at('2026-12-08T06:00:00Z'))).toBe(false);
  });

  it('zeigt einen neu zugeschalteten Warnungszusatz einmal pro Gerät', () => {
    const next = warningInfoAnnouncement(base);
    const now = at('2026-12-02T10:00:00Z');
    expect(shouldShowAnnouncement(next, now, announcementId(base))).toBe(true);
    expect(shouldShowAnnouncement(next, now, announcementId(next))).toBe(false);
  });

  it('schaltet die Installationsvorlage hinzu ohne die eigene Mitteilung zu ersetzen', () => {
    const current = { ...base, active: false, share: false };
    const result = installationAnnouncement(current);
    expect(result.title).toBe('Neue Webseite');
    expect(result.body).toBe('Viel Spass!');
    expect(result.installation).toBe(true);
    expect(result.active).toBe(false);
    expect(result.share).toBe(false);
    expect(result.from).toBe('2026-12-01T06:00:00.000Z');
    expect(result.until).toBe('2026-12-08T06:00:00.000Z');
    expect(announcementLive(result, at('2026-12-02T10:00:00Z'))).toBe(false);
    expect(announcementLive({ ...result, active: true }, at('2026-12-02T10:00:00Z'))).toBe(true);
    expect(announcementLive({ ...result, active: true }, at('2026-12-08T06:00:00Z'))).toBe(false);
  });

  it('entfernt nur den Zusatz beim Ausschalten', () => {
    expect(installationAnnouncement(installationAnnouncement(base), false)).toEqual(base);
  });

  it('übernimmt bestehende Mitteilungen ohne Zusatz unverändert', () => {
    const { installation, ...legacy } = base;
    expect(storedAnnouncement(legacy)).toEqual(base);
    expect(installation).toBe(false);
  });

  it('kann den Installationshinweis auch ohne eigene Mitteilung anzeigen', () => {
    const onlyInstallation = { ...base, title: '', body: '', installation: true };
    expect(announcementSchema.safeParse(onlyInstallation).success).toBe(true);
    expect(announcementLive(onlyInstallation, at('2026-12-02T10:00:00Z'))).toBe(true);
  });

  it('zeigt den neu zugeschalteten Inhalt einmal auch nach geschlossener eigener Mitteilung', () => {
    const withInstallation = installationAnnouncement(base);
    expect(shouldShowAnnouncement(withInstallation, at('2026-12-02T10:00:00Z'), announcementId(base))).toBe(true);
    expect(shouldShowAnnouncement(withInstallation, at('2026-12-02T10:00:00Z'), announcementId(withInstallation))).toBe(false);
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
