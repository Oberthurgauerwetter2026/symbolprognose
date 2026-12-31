/** Direktlink einer Warn-Push-Meldung zur betroffenen abonnierten Gemeinde. */

/** Erste abonnierte Gemeinde, die von dieser Warnung betroffen ist. */
export function subscribedWarningRegion(
  subscription: { region_ids?: readonly string[] | null },
  warningRegionIds: readonly string[],
): string | null {
  const affected = new Set(warningRegionIds);
  return subscription.region_ids?.find((id) => affected.has(id)) ?? null;
}

/** Warnung und Gemeinde bleiben beim Öffnen der Warnkarte erhalten. */
export function warningPushUrl(baseUrl: string, warningId: string, regionId: string | null): string {
  const url = new URL(baseUrl);
  url.searchParams.set("warnung", warningId);
  if (regionId) url.searchParams.set("gemeinde", regionId);
  return url.toString();
}
