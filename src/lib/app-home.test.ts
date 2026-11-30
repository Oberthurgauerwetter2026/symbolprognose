import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

describe('main weather app opens on home', () => {
  it('launches at the start page', () => {
    const manifest = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8')) as { start_url: string };
    expect(manifest.start_url).toBe('/');
  });
});