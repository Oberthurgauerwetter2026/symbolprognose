import { describe, expect, it } from 'vitest';
import { DEFAULT_ARCHIVE_CONFIG, archiveConfigSchema, formatBytes, nextCleanup, steadyState, storedArchiveConfig, toggleProtected, usageLevel, type StorageReport } from './front-archive-config';

describe('Aufbewahrung des Frontenarchivs', () => {
  it('gibt die verlangten Fristen und das Budget von 3 GB vor', () => {
    expect(DEFAULT_ARCHIVE_CONFIG.days).toEqual({ model: 60, debug: 60, reference: 90, geojson: 365 });
    expect(DEFAULT_ARCHIVE_CONFIG.budget_gb).toBe(3);
    expect(storedArchiveConfig(null)).toEqual(DEFAULT_ARCHIVE_CONFIG);
  });

  it('warnt bei 80 und 90 Prozent und meldet die Überschreitung', () => {
    expect([79, 80, 89, 90, 100, 101].map((v) => usageLevel(v, 100))).toEqual(['ok', 'warn80', 'warn80', 'warn90', 'warn90', 'over']);
  });

  it('lässt keine Frist zu, die der laufenden 30-Tage-Prüfung Daten entzieht', () => {
    const short = { ...DEFAULT_ARCHIVE_CONFIG, days: { ...DEFAULT_ARCHIVE_CONFIG.days, model: 20 } };
    expect(archiveConfigSchema.safeParse(short).success).toBe(false);
    expect(storedArchiveConfig(short)).toEqual(DEFAULT_ARCHIVE_CONFIG);
    expect(archiveConfigSchema.safeParse({ ...DEFAULT_ARCHIVE_CONFIG, days: { ...DEFAULT_ARCHIVE_CONFIG.days, model: 35 } }).success).toBe(true);
  });

  it('begrenzt den Schutz auf das Gesamtlimit', () => {
    expect(archiveConfigSchema.safeParse({ ...DEFAULT_ARCHIVE_CONFIG, protected_gb: 4 }).success).toBe(false);
  });

  it('schützt eine Wetterlage und hebt den Schutz wieder auf', () => {
    const on = toggleProtected(toggleProtected(DEFAULT_ARCHIVE_CONFIG, 7), 3);
    expect(on.protected_regimes).toEqual([3, 7]);
    expect(toggleProtected(on, 7).protected_regimes).toEqual([3]);
    expect(DEFAULT_ARCHIVE_CONFIG.protected_regimes).toEqual([]);
  });

  it('nennt die nächste tägliche Bereinigung um 03:50 UTC', () => {
    expect(nextCleanup(new Date('2026-12-02T21:45:00Z')).toISOString()).toBe('2026-12-03T03:50:00.000Z');
    expect(nextCleanup(new Date('2026-12-03T03:49:59Z')).toISOString()).toBe('2026-12-03T03:50:00.000Z');
    expect(nextCleanup(new Date('2026-12-03T03:50:00Z')).toISOString()).toBe('2026-12-04T03:50:00.000Z');
    expect(nextCleanup(new Date('2026-12-31T12:00:00Z')).toISOString()).toBe('2027-01-01T03:50:00.000Z');
  });

  it('schätzt den Dauerzustand aus der gemessenen Grösse je Termin', () => {
    const mb = 1024 ** 2;
    const cat = (bytes: number) => ({ files: 1, bytes });
    const report = { by_category: { model: cat(2 * mb), debug: cat(mb), reference: cat(5 * mb), geojson: cat(0), stats: cat(0) } } as StorageReport;
    // Ein Termin gemessen: 4 pro Tag × (2 MB × 60 + 1 MB × 60 + 5 MB × 90) = 2520 MB.
    expect(steadyState(report, 1, DEFAULT_ARCHIVE_CONFIG)).toBe(2520 * mb);
    expect(steadyState(report, 0, DEFAULT_ARCHIVE_CONFIG)).toBeNull();
    expect(formatBytes(2520 * mb)).toBe('2.46 GB');
  });
});
