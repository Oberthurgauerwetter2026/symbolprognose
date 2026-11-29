import { Link } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";
import { useActiveWarnings } from "@/hooks/use-warnings";
import { LEVELS } from "@/lib/warnings-config";

/** Roter Knopf «Aktuelle Warnungen» für die Kopfzeile: nur bei aktiver Warnung, öffnet die Warnkarte der App. */
export function HeaderWarningButton() {
  const active = useActiveWarnings().length > 0;
  if (!active) return null;
  return (
    <Link
      to="/karten/warnungen"
      title="Aktive Warnung – Warnkarte öffnen"
      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold shadow-md ring-2 ring-white/70 sm:h-10 sm:gap-2 sm:px-4 sm:text-sm"
      style={{ backgroundColor: LEVELS[3].color, color: LEVELS[3].textOnColor }}
    >
      <TriangleAlert className="size-4 shrink-0 sm:size-5" aria-hidden />
      Aktuelle Warnungen
    </Link>
  );
}
