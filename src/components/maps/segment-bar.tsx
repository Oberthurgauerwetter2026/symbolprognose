import { cn } from "@/lib/utils";

/** Auswahlleiste über einer Karte, im Aussehen der Messgrössen-Leiste der Live-Messwerte. */
export function SegmentBar<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn("grid h-12 w-full gap-1 rounded-md bg-accent/10 p-1", className)}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "h-10 min-w-0 truncate rounded-sm px-1 text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring sm:text-sm",
              active ? "bg-accent text-accent-foreground shadow-sm" : "text-foreground hover:bg-accent/10",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
