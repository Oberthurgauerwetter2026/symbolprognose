import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const migration = readFileSync('drizzle/migrations/0026_white_christmas_public_read.sql', 'utf8');

describe('Weihnachtskachel: öffentliche Leseregel', () => {
  it('macht nur den Eintrag weihnachten für Besucher lesbar, ohne Schreibrechte', () => {
    expect(migration).toContain("FOR SELECT\nTO anon, authenticated\nUSING (key = 'weihnachten')");
    expect(migration).not.toMatch(/FOR (INSERT|UPDATE|DELETE|ALL)/);
  });
});
