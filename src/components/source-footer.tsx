import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** `minimal`: eine einzige knappe Zeile nur mit den nötigen Quellen- und Lizenzangaben (Radarkarte auf dem Handy). */
export function SourceFooter({ updated, data, map, minimal, children, className }: {
  updated?: string;
  data?: string;
  map?: boolean;
  minimal?: boolean;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <p data-source-footer className={cn(minimal ? "mt-1 truncate text-left text-[9px] leading-tight text-muted-foreground" : "mt-2.5 text-left text-[10px] leading-relaxed text-muted-foreground", className)}>
      {updated ? <>Aktualisiert {updated} · </> : null}
      {minimal ? null : "Oberthurgauer Wetter"}
      {data ? <>{minimal ? "" : " · "}Daten: {data}</> : null}
      {map ? <> · {minimal ? "" : "Karte: "}© <a href="https://www.swisstopo.admin.ch/" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">swisstopo</a>, © <a href="https://www.esri.com/" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">Esri</a></> : null}
      {children}
    </p>
  );
}