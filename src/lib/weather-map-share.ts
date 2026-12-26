/** Öffentliche Kartenprodukte; Einbettungen und interne Vorschauen bleiben ohne Kopfzeilen-Teilen. */
export function weatherMapSharePath(pathname: string, searchStr = ''): string | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const isMap = path.startsWith('/karten/') || path === '/schneefallgrenze' || path === '/klimamonitor';
  return isMap ? `${path}${searchStr}` : null;
}
