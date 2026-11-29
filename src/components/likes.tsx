import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Heart } from 'lucide-react';
import { NO_LIKES, toggleLike, VISITOR_STORAGE, type LikeState, type LikeType } from '@/lib/likes';
import { likesQuery, setLike } from '@/lib/likes.functions';

interface Likes { state: LikeState; toggle: (id: string) => void; error: string }
const LikesContext = createContext<Likes | null>(null);

function storedVisitor(create: boolean): string | null {
  try {
    const found = localStorage.getItem(VISITOR_STORAGE);
    if (found || !create) return found;
    const next = crypto.randomUUID();
    localStorage.setItem(VISITOR_STORAGE, next);
    return next;
  } catch { return null; }
}

/** Stellt Zähler und eigene Likes einer Rubrik bereit. Ohne diesen Rahmen (Einbettungen) erscheint kein Like-Knopf. */
export function LikesProvider({ type, children }: { type: LikeType; children: ReactNode }) {
  const [visitor, setVisitor] = useState<string | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { setVisitor(storedVisitor(false)); }, []);
  const queryClient = useQueryClient();
  const { data } = useQuery(likesQuery(type, visitor));
  const save = useServerFn(setLike);
  const mutation = useMutation({
    mutationFn: (input: { id: string; visitor: string; on: boolean }) => save({ data: { type, ...input } }),
    onError: (cause, input) => {
      setError(cause instanceof Error && cause.message.startsWith('Momentan') ? cause.message : 'Das Like konnte nicht gespeichert werden.');
      void queryClient.invalidateQueries({ queryKey: ['likes', type, input.visitor] });
    },
  });
  const state = data ?? NO_LIKES;
  function toggle(id: string) {
    const who = visitor ?? storedVisitor(true);
    if (!who) { setError('Likes brauchen den Gerätespeicher deines Browsers.'); return; }
    setError('');
    const key = likesQuery(type, who).queryKey;
    const on = !state.mine.includes(id);
    queryClient.setQueryData(key, toggleLike(state, id));
    if (who !== visitor) setVisitor(who);
    mutation.mutate({ id, visitor: who, on });
  }
  return <LikesContext.Provider value={{ state, toggle, error }}>{children}</LikesContext.Provider>;
}

export function LikeButton({ id, className = '' }: { id: string; className?: string }) {
  const likes = useContext(LikesContext);
  if (!likes) return null;
  const liked = likes.state.mine.includes(id);
  const count = likes.state.counts[id] ?? 0;
  return <button type="button" aria-pressed={liked} aria-label={`Gefällt mir${count ? ` (${count})` : ''}`} title={liked ? 'Gefällt mir nicht mehr' : 'Gefällt mir'}
    onClick={(event) => { event.stopPropagation(); likes.toggle(id); }}
    className={`inline-flex min-h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold tabular-nums transition-colors ${className}`}>
    <Heart className={`size-4 ${liked ? 'fill-stat-maximum text-stat-maximum' : ''}`} aria-hidden />{count > 0 && count}
  </button>;
}

export function LikesError() {
  const likes = useContext(LikesContext);
  return <p role="status" className="min-h-5 text-xs">{likes?.error}</p>;
}
