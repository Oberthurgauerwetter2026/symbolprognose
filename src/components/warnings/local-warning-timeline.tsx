/**
 * Warnungen in der Lokalprognose der App: Knopf neben dem Ort, Bänder über
 * der Stundenleiste (eine Zeile pro Warnung) und ein Fenster mit den Details.
 */
import { Link } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatRange, getHazard, LEVELS, type HazardId, type WarnLevel } from "@/lib/warnings-config";
import { warningSlotSpan, type BandSlot } from "@/lib/warning-bands";
import type { WarningDTO } from "@/lib/warnings.functions";
import { cn } from "@/lib/utils";

const levelOf = (w: WarningDTO) => LEVELS[Math.max(1, Math.min(3, Math.round(w.level))) as WarnLevel];
const titleOf = (w: WarningDTO) => w.title || `${getHazard(w.hazard as HazardId).title} (Stufe ${w.level})`;

/** Vorinformationen sind schraffiert, Warnungen deckend. */
function surface(w: WarningDTO): React.CSSProperties {
  const lvl = levelOf(w);
  return w.advisory
    ? {
        backgroundImage: `repeating-linear-gradient(135deg, ${lvl.color} 0 6px, color-mix(in srgb, ${lvl.color} 62%, white) 6px 12px)`,
        color: lvl.textOnColor,
      }
    : { backgroundColor: lvl.color, color: lvl.textOnColor };
}

/** Zeitbänder lassen die dunkle Seitenfläche leicht durchscheinen. */
function bandSurface(w: WarningDTO): React.CSSProperties {
  const lvl = levelOf(w);
  const solid = `color-mix(in srgb, ${lvl.color} 82%, transparent)`;
  return w.advisory
    ? {
        backgroundImage: `repeating-linear-gradient(135deg, ${solid} 0 6px, color-mix(in srgb, ${lvl.color} 52%, transparent) 6px 12px)`,
        color: lvl.textOnColor,
      }
    : { backgroundColor: solid, color: lvl.textOnColor };
}

export function LocalWarningButton({ warnings }: { warnings: WarningDTO[] }) {
  const top = warnings[0];
  if (!top) return null;
  const single = warnings.length === 1;
  return (
    <Button asChild variant="ghost" size="icon"
      className="size-9 shrink-0 rounded-full p-0 shadow-md ring-2 ring-white/70 [&_svg]:size-5"
      style={{ backgroundColor: LEVELS[3].color, color: LEVELS[3].textOnColor }}
    >
    <Link
      to="/karten/warnungen"
      data-local-warning-button
      title={`${single ? titleOf(top) : `${warnings.length} aktive Warnungen`} – Warnkarte öffnen`}
      aria-label="Warnkarte öffnen"
    >
      <TriangleAlert className="size-5" aria-hidden />
    </Link>
    </Button>
  );
}

export interface WarningBandSlot extends BandSlot {
  /** Breitenklasse der zugehörigen Stundenspalte. */
  className: string;
  /** Breite Spalte: Beschriftung hat schon in einer Spalte Platz. */
  wide?: boolean;
}

export function WarningBands({
  warnings,
  slots,
  growMinPx,
  onOpen,
  className,
}: {
  warnings: WarningDTO[];
  slots: WarningBandSlot[];
  /** Spalten teilen sich die Breite (mit dieser Mindestbreite) statt fester Breiten. */
  growMinPx?: number;
  onOpen: () => void;
  className?: string;
}) {
  const rows = warnings.flatMap((w) => {
    const span = warningSlotSpan(slots, Date.parse(w.validFrom), Date.parse(w.validTo));
    return span ? [{ w, span }] : [];
  });
  if (!rows.length) return null;
  const spacer = (slot: WarningBandSlot, key: number) => <span key={key} aria-hidden className={cn("block shrink-0", slot.className)} />;
  return (
    <div data-warning-bands className={cn("relative z-10 flex flex-col gap-1 py-1.5", className)}>
      {rows.map(({ w, span }) => {
        const covered = slots.slice(span.first, span.last + 1);
        const Icon = getHazard(w.hazard as HazardId).icon;
        const showText = covered.length >= 2 || covered.some((s) => s.wide);
        return (
          <div key={w.id} className="flex">
            {slots.slice(0, span.first).map(spacer)}
            <button
              type="button"
              onClick={onOpen}
              data-warning-band
              title={`${titleOf(w)} · ${formatRange(w.validFrom, w.validTo)}`}
              aria-label={`${titleOf(w)}, ${formatRange(w.validFrom, w.validTo)}`}
              className={cn(
                "relative flex h-6 overflow-clip rounded-none p-0 text-left",
                growMinPx ? "" : "shrink-0",
              )}
              style={{
                ...bandSurface(w),
                ...(growMinPx ? { flex: `${covered.length} 1 0%`, minWidth: covered.length * growMinPx } : {}),
              }}
            >
              {covered.map(spacer)}
              <span className="absolute inset-0 flex items-center">
                <span className="sticky left-0 inline-flex max-w-full items-center gap-1 px-2 text-[11px] font-semibold leading-none whitespace-nowrap">
                  <Icon width={14} height={14} strokeWidth={2.2} aria-hidden className="shrink-0" />
                  {showText && <span className="truncate">{titleOf(w)}</span>}
                </span>
              </span>
            </button>
            {slots.slice(span.last + 1).map(spacer)}
          </div>
        );
      })}
    </div>
  );
}

export function LocalWarningDialog({
  warnings,
  open,
  onOpenChange,
  placeName,
}: {
  warnings: WarningDTO[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  placeName: string | null;
}) {
  return (
    <Dialog open={open && warnings.length > 0} onOpenChange={onOpenChange}>
      <DialogContent className="weather-detail max-h-[85svh] overflow-y-auto bg-card text-card-foreground sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{warnings.length === 1 ? "Aktive Warnung" : "Aktive Warnungen"}</DialogTitle>
          <DialogDescription>{placeName ? `Gültig für ${placeName}` : "Gültig für den gewählten Ort"}</DialogDescription>
        </DialogHeader>
        <ul className="space-y-4">
          {warnings.map((w) => {
            const Icon = getHazard(w.hazard as HazardId).icon;
            return (
              <li key={w.id} className="space-y-1.5 border-t border-border pt-4 first:border-t-0 first:pt-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold" style={surface(w)}>
                    <Icon width={16} height={16} strokeWidth={2.2} aria-hidden />
                    {titleOf(w)}
                  </span>
                  {w.advisory && <span className="text-xs font-semibold text-muted-foreground">Vorinformation</span>}
                </div>
                <p className="text-xs font-semibold text-muted-foreground">{formatRange(w.validFrom, w.validTo)}</p>
                {w.description && <p className="text-sm">{w.description}</p>}
                {w.impact && <p className="text-sm text-muted-foreground">{w.impact}</p>}
              </li>
            );
          })}
        </ul>
        <Link to="/karten/warnungen" className="inline-flex h-10 items-center justify-center rounded-md bg-accent px-4 text-sm font-semibold text-accent-foreground">
          Zur Warnkarte
        </Link>
      </DialogContent>
    </Dialog>
  );
}
