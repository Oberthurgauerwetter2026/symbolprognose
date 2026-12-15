import { describe, expect, it } from 'vitest';
import { articleOrderTerms, moveArticle, storedArticleOrder } from './article-order';

describe('editorial article order', () => {
  it('preserves the existing defaults until the editor chooses', () => {
    expect(storedArticleOrder(null, 'news')).toBe('published_desc');
    expect(storedArticleOrder(null, 'wissen')).toBe('manual');
    expect(storedArticleOrder({ mode: 'invalid' }, 'news')).toBe('published_desc');
  });
  it.each(['published_desc', 'published_asc', 'created_desc', 'created_asc'] as const)('orders by the selected date and direction: %s', mode => {
    expect(articleOrderTerms(mode)).toEqual([{ field: mode.startsWith('created') ? 'created_at' : 'published_at', ascending: mode.endsWith('_asc') }, { field: 'id', ascending: true }]);
    expect(storedArticleOrder({ mode }, 'wissen')).toBe(mode);
  });
  it('uses the manual position with deterministic ties', () => {
    expect(articleOrderTerms('manual')).toEqual([{ field: 'sort_order', ascending: true }, { field: 'title', ascending: true }, { field: 'id', ascending: true }]);
  });
  it('moves only the selected item and keeps all entries', () => {
    const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(moveArticle(rows, 'b', -1).map(x => x.id)).toEqual(['b', 'a', 'c']);
    expect(moveArticle(rows, 'b', 1).map(x => x.id)).toEqual(['a', 'c', 'b']);
    expect(moveArticle(rows, 'a', -1)).toEqual(rows);
    expect(moveArticle(rows, 'c', 1)).toEqual(rows);
    expect(moveArticle(rows, 'missing', 1)).toEqual(rows);
    expect(rows.map(x => x.id)).toEqual(['a', 'b', 'c']);
  });
});