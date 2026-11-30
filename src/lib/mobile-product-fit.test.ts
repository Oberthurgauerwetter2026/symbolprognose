import { describe, expect, it } from 'vitest';
import { mobileProductHeight } from './mobile-product-fit';

describe('mobile product space', () => {
  it('reserves all controls and a bottom touch margin on a small phone', () => {
    expect(mobileProductHeight(591, 64, 761, 560)).toBe(314);
  });
  it('remains stable after resizing the map', () => {
    expect(mobileProductHeight(591, 64, 515, 314)).toBe(314);
  });
  it('preserves a usable map when extra controls exceed the screen', () => {
    expect(mobileProductHeight(400, 64, 700, 300)).toBe(160);
  });
});