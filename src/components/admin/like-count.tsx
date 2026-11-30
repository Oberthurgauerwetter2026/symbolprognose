import { useQuery } from "@tanstack/react-query";
import { Heart } from "lucide-react";
import { likesQuery } from "@/lib/likes.functions";
import type { LikeType } from "@/lib/likes";

/** Like-Zahl eines Eintrags für die Redaktion; nur Anzeige, kein eigenes Like. */
export function AdminLikeCount({ type, id }: { type: LikeType; id: string }) {
  const { data } = useQuery({ ...likesQuery(type, null), refetchInterval: 60_000 });
  if (!data) return null;
  const count = data.counts[id] ?? 0;
  return <span role="img" className={`inline-flex shrink-0 items-center gap-1 text-sm tabular-nums ${count ? "font-semibold text-foreground" : "text-muted-foreground"}`} aria-label={`${count} ${count === 1 ? "Like" : "Likes"}`}>
    <Heart className={`size-4 ${count ? "fill-stat-maximum text-stat-maximum" : ""}`} aria-hidden />{count}
  </span>;
}
