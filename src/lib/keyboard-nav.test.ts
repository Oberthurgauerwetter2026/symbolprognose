import { describe, expect, it } from 'vitest';
import { timeKeyStep } from './keyboard-nav';

describe('timeKeyStep', () => {
  it('moves one step with the left and right arrows', () => {
    expect(timeKeyStep('ArrowRight', 3, 10)).toBe(4);
    expect(timeKeyStep('ArrowLeft', 3, 10)).toBe(2);
  });
  it('stops at both ends instead of wrapping', () => {
    expect(timeKeyStep('ArrowLeft', 0, 10)).toBe(0);
    expect(timeKeyStep('ArrowRight', 9, 10)).toBe(9);
    expect(timeKeyStep('PageUp', 7, 10)).toBe(9);
    expect(timeKeyStep('PageDown', 2, 10)).toBe(0);
  });
  it('jumps to the first and last step', () => {
    expect(timeKeyStep('Home', 5, 10)).toBe(0);
    expect(timeKeyStep('End', 5, 10)).toBe(9);
  });
  it('ignores other keys and empty timelines', () => {
    expect(timeKeyStep('Enter', 5, 10)).toBeNull();
    expect(timeKeyStep('ArrowUp', 5, 10)).toBeNull();
    expect(timeKeyStep('ArrowRight', 0, 0)).toBeNull();
  });
});
