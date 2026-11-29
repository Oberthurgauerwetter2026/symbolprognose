import { describe, expect, it } from 'vitest';
import { NO_LIKES, toggleLike } from './likes';

describe('likes', () => {
  it('counts one like per visitor and entry', () => {
    const liked = toggleLike({ counts: { a: 3 }, mine: [] }, 'a');
    expect(liked.counts['a']).toBe(4);
    expect(liked.mine).toEqual(['a']);
  });
  it('takes the like back on the second click', () => {
    const state = toggleLike(toggleLike(NO_LIKES, 'a'), 'a');
    expect(state.counts['a']).toBeUndefined();
    expect(state.mine).toEqual([]);
  });
  it('never drops below zero', () => {
    expect(toggleLike({ counts: {}, mine: ['a'] }, 'a').counts['a']).toBeUndefined();
  });
});
