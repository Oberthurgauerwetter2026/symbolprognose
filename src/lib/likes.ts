/** Likes der Besucher auf Galerie-Einträge, Ticker-Meldungen und Beiträge (News, Wissenswertes). Rein und getestet. */

export const LIKE_TYPES = ['gallery', 'ticker', 'article'] as const;
export type LikeType = (typeof LIKE_TYPES)[number];
/** Höchstzahl neuer Likes aller Besucher pro Minute; darüber wird abgelehnt (Schutz vor Automaten). */
export const LIKE_BURST = 120;
export const VISITOR_STORAGE = 'owt-visitor';

export interface LikeState { counts: Record<string, number>; mine: string[] }
export const NO_LIKES: LikeState = { counts: {}, mine: [] };

/** Ein Besucher gibt pro Eintrag höchstens ein Like; ein zweiter Klick nimmt es wieder weg. */
export function toggleLike(state: LikeState, id: string): LikeState {
  const liked = state.mine.includes(id);
  const count = Math.max(0, (state.counts[id] ?? 0) + (liked ? -1 : 1));
  const counts = { ...state.counts };
  if (count > 0) counts[id] = count; else delete counts[id];
  return { counts, mine: liked ? state.mine.filter((item) => item !== id) : [...state.mine, id] };
}
