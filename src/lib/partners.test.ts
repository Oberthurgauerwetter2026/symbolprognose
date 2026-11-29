import { describe, expect, it } from 'vitest';
import { partnerSchema, storedPartners } from './partners';

describe('partner content', () => {
  it('retains the published partner order and Instagram destination', () => {
    const items = ['https://baerenmost.ch', 'https://fischerei-leuch.ch'].map((url) => ({ name: url, url, image_url: '/__l5e/assets-v1/abc/logo.png' }));
    expect(storedPartners({ title: 'Partner', instagram_url: 'https://www.instagram.com/oberthurgauerwetter', items }).items.map((item) => item.url)).toEqual(['https://baerenmost.ch', 'https://fischerei-leuch.ch']);
  });
  it('rejects unsafe link destinations and non-asset relative images', () => {
    expect(partnerSchema.safeParse({ name: 'Partner', url: 'javascript:alert(1)', image_url: 'https://example.org/logo.png' }).success).toBe(false);
    expect(partnerSchema.safeParse({ name: 'Partner', url: 'https://example.org', image_url: '//example.org/logo.png' }).success).toBe(false);
  });
  it('keeps absent content empty', () => {
    expect(storedPartners(null)).toEqual({ title: '', instagram_url: '', items: [] });
  });
});