/**
 * Gemeinsames Ortssuchfeld für Regionskarte (Overlay) und Lokalprognose (Inline).
 * Teilt Favoriten und den Verlauf der letzten 3 Suchen über localStorage.
 */

import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Star, X } from "lucide-react";
import { searchLocations, type GeoLocation } from "@/lib/weather";
import { SITE_URL } from "@/lib/site-url";
import { useFavoritePlaces } from "@/lib/favorites";
import { cn } from "@/lib/utils";

const RECENT_KEY = "otw:lokal-recent";

export interface RecentPlace {
  name: string;
  latitude: number;
  longitude: number;
  admin1?: string;
}

export function readRecentPlaces(): RecentPlace[] {
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    const arr = raw ? (JSON.parse(raw) as RecentPlace[]) : [];
    return Array.isArray(arr) ? arr.filter((p) => p && p.name).slice(0, 3) : [];
  } catch {
    return [];
  }
}

function pushRecent(p: RecentPlace): RecentPlace[] {
  const next = [
    p,
    ...readRecentPlaces().filter(
      (r) =>
        r.name !== p.name ||
        Math.abs(r.latitude - p.latitude) > 1e-4 ||
        Math.abs(r.longitude - p.longitude) > 1e-4,
    ),
  ].slice(0, 3);
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* Speicher nicht verfügbar – Verlauf ist optional */
  }
  return next;
}

export function LocationSearch({
  variant = "inline",
  bare = false,
  preventMobileZoom = false,
  onSelect,
  placeholder = "Ort, PLZ suchen",
  className,
}: {
  /** overlay = schwebendes Band über der Karte, inline = Formularfeld im Header, glass = halbtransparentes Feld in der Karte. */
  variant?: "overlay" | "inline" | "glass";
  /** Embed-Modus: Navigation öffnet einen neuen Tab (nur ohne onSelect). */
  bare?: boolean;
  /** Home opts in; existing embedded search fields retain their presentation. */
  preventMobileZoom?: boolean;
  /** Wenn gesetzt, wird der Ort direkt übernommen statt navigiert. */
  onSelect?: (loc: GeoLocation) => void;
  placeholder?: string;
  className?: string;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [debounced, setDebounced] = useState("");
  const [recent, setRecent] = useState<RecentPlace[]>([]);
  const { favorites, remove: removeFavorite } = useFavoritePlaces();
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => setRecent(readRecentPlaces()), []);

  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(query), 300);
    return () => window.clearTimeout(id);
  }, [query]);

  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const results = useQuery({
    queryKey: ["geo-search", debounced],
    queryFn: () => searchLocations(debounced),
    enabled: debounced.trim().length >= 2,
    staleTime: 5 * 60 * 1000,
  });

  const go = (p: RecentPlace) => {
    setRecent(pushRecent(p));
    setQuery("");
    setDebounced("");
    setOpen(false);

    if (onSelect) {
      onSelect({
        id: Math.round((p.latitude + p.longitude) * 1e5),
        name: p.name,
        latitude: p.latitude,
        longitude: p.longitude,
        admin1: p.admin1,
      });
      return;
    }

    const qs = new URLSearchParams({
      lat: String(p.latitude),
      lon: String(p.longitude),
      name: p.name,
    });
    if (bare) {
      window.open(`${SITE_URL}/karten/lokal?${qs.toString()}`, "_blank", "noopener");
      return;
    }
    router
      .navigate({
        to: "/karten/lokal",
        search: { lat: p.latitude, lon: p.longitude, name: p.name },
      })
      .catch(() => window.location.assign(`/karten/lokal?${qs.toString()}`));
  };

  const searching = debounced.trim().length >= 2;

  const toItem = (
    r: { name: string; latitude: number; longitude: number; admin1?: string },
    key: string,
  ) => ({
    key,
    name: r.name,
    admin1: r.admin1,
    latitude: r.latitude,
    longitude: r.longitude,
  });

  const searchItems = searching
    ? (results.data ?? []).map((r) => toItem(r, String(r.id)))
    : [];
  const favItems = searching
    ? []
    : favorites.map((f, i) => toItem(f, `fav-${i}-${f.name}`));
  // Zuletzt gesuchte Orte, die bereits Favorit sind, nicht doppelt anzeigen.
  const recentItems = searching
    ? []
    : recent
        .filter(
          (r) =>
            !favorites.some(
              (f) =>
                Math.abs(f.latitude - r.latitude) <= 1e-3 &&
                Math.abs(f.longitude - r.longitude) <= 1e-3,
            ),
        )
        .map((r, i) => toItem(r, `recent-${i}-${r.name}`));

  const list = searching ? searchItems : [...favItems, ...recentItems];

  const showList = open && list.length > 0;
  const overlay = variant === "overlay";
  const glass = variant === "glass";

  return (
    <div
      ref={boxRef}
      className={cn(
        overlay
          ? "pointer-events-auto absolute left-2 right-2 top-2 z-[900] rounded-lg"
          : "relative w-full",
        className,
      )}
      onWheel={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div
        className={cn(
          "relative rounded-lg",
          overlay
            ? "bg-primary/15 px-3 py-2 shadow-sm backdrop-blur-md"
            : glass
              ? "map-search-glass px-3"
              : "border border-zinc-200 bg-zinc-50 px-3 focus-within:border-accent/50 focus-within:ring-2 focus-within:ring-accent/30",
        )}
      >
        <div className="flex items-center gap-2">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            className={cn(
              "shrink-0",
              overlay ? "text-primary-foreground/90" : glass ? "text-white/85" : "text-zinc-500",
            )}
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setOpen(false);
              if (e.key === "Enter" && list.length > 0) go(list[0]);
            }}
            placeholder={placeholder}
            aria-label="Ort für Lokalprognose suchen"
            className={cn(
              "w-full min-w-0 border-0 bg-transparent font-medium focus:outline-none",
              preventMobileZoom ? "text-base lg:text-sm" : "text-sm",
              overlay
                ? "h-8 text-primary-foreground placeholder:text-primary-foreground/70"
                : glass
                  ? "h-9 text-white placeholder:text-white/75"
                  : "h-10 text-zinc-900 placeholder:text-zinc-500",
            )}
          />
        </div>

        {showList && (
          <ul
            className={cn(
              "absolute max-h-64 overflow-y-auto border border-border/60 bg-card shadow-xl",
              overlay
                ? "inset-x-2 top-[calc(100%-2px)] rounded-b-lg"
                : "inset-x-0 top-[calc(100%+4px)] z-20 rounded-md",
            )}
          >
            {!searching && favItems.length > 0 && (
              <>
                <li className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <Star className="h-3 w-3 fill-current" aria-hidden />
                  Favoriten
                </li>
                {favItems.map((r) => (
                  <li key={r.key} className="group relative">
                    <button
                      type="button"
                      onClick={() => go(r)}
                      className="flex w-full items-baseline justify-between gap-3 px-3 py-2 pr-9 text-left text-sm hover:bg-muted"
                    >
                      <span className="font-semibold text-foreground">{r.name}</span>
                      <span className="text-xs font-medium text-muted-foreground">
                        {r.admin1 ?? "CH"}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeFavorite(r);
                      }}
                      title="Favorit entfernen"
                      aria-label={`${r.name} aus Favoriten entfernen`}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-muted-foreground/10 hover:text-foreground focus-visible:bg-muted-foreground/10 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </li>
                ))}
              </>
            )}
            {!searching && recentItems.length > 0 && (
              <li className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Zuletzt gesucht
              </li>
            )}
            {(searching ? searchItems : recentItems).map((r) => (
              <li key={r.key}>
                <button
                  type="button"
                  onClick={() => go(r)}
                  className="flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted"
                >
                  <span className="font-semibold text-foreground">{r.name}</span>
                  <span className="text-xs font-medium text-muted-foreground">
                    {r.admin1 ?? "CH"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
