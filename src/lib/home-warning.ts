/**
 * Warnhinweis im Standortblock der Startseite: die wichtigste Warnung am Ort,
 * sonst die wichtigste der Region (als «in der Region» gekennzeichnet).
 */
import type { WarningDTO } from "@/lib/warnings.functions";

export interface HomeWarning {
  warning: WarningDTO;
  /** true: gilt für die Gemeinde des Standorts. */
  local: boolean;
}

function top(list: WarningDTO[]): WarningDTO | null {
  return [...list].sort((a, b) => Number(a.advisory) - Number(b.advisory) || b.level - a.level || new Date(a.validTo).getTime() - new Date(b.validTo).getTime())[0] ?? null;
}

export function pickHomeWarning(warnings: WarningDTO[], regionId: string | null): HomeWarning | null {
  const local = regionId ? top(warnings.filter((w) => w.regionIds.includes(regionId))) : null;
  if (local) return { warning: local, local: true };
  const any = top(warnings);
  return any ? { warning: any, local: false } : null;
}
