import { z } from 'zod';
import type { ArticleKind } from './site-content';

export const ARTICLE_ORDERS = ['published_desc', 'published_asc', 'created_desc', 'created_asc', 'manual'] as const;
export const articleOrderSchema = z.enum(ARTICLE_ORDERS);
export type ArticleOrder = z.infer<typeof articleOrderSchema>;
export const ORDER_LABELS: Record<ArticleOrder, string> = {
  published_desc: 'Beitragsdatum – neueste zuerst', published_asc: 'Beitragsdatum – älteste zuerst',
  created_desc: 'Hinzugefügt am – neueste zuerst', created_asc: 'Hinzugefügt am – älteste zuerst', manual: 'Eigene Reihenfolge',
};
export function storedArticleOrder(raw: unknown, kind: ArticleKind): ArticleOrder {
  const result = z.object({ mode: articleOrderSchema }).safeParse(raw);
  return result.success ? result.data.mode : kind === 'news' ? 'published_desc' : 'manual';
}
export function articleOrderTerms(mode: ArticleOrder): { field: 'published_at' | 'created_at' | 'sort_order' | 'title' | 'id'; ascending: boolean }[] {
  if (mode === 'manual') return [{ field: 'sort_order', ascending: true }, { field: 'title', ascending: true }, { field: 'id', ascending: true }];
  return [{ field: mode.startsWith('created') ? 'created_at' : 'published_at', ascending: mode.endsWith('_asc') }, { field: 'id', ascending: true }];
}
export function moveArticle<T extends { id: string }>(rows: T[], id: string, direction: -1 | 1): T[] {
  const at = rows.findIndex(row => row.id === id), to = at + direction;
  const result = [...rows];
  if (at < 0 || to < 0 || to >= rows.length) return result;
  const row = result.splice(at, 1)[0];
  if (row) result.splice(to, 0, row);
  return result;
}