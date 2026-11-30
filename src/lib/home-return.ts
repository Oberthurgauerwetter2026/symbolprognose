/**
 * Rückkehr an die Stelle der Übersicht, an der eine Kachel geöffnet wurde.
 * Gemerkt wird die angetippte Verknüpfung samt ihrer Höhe im Fenster; so stimmt
 * die Stelle auch dann, wenn darüber noch Inhalte nachladen und die Seite wächst.
 * Zurückgesprungen wird nur nach ausdrücklichem Schliessen (X) – ein App-Start
 * oder die Rückkehr aus dem Hintergrund zeigt die Übersicht von oben.
 */
export interface HomeAnchor {
  /** Pfad der angetippten Verknüpfung; leer, wenn kein Link getroffen wurde. */
  path: string;
  /** Position unter den sichtbaren Verknüpfungen mit demselben Pfad. */
  index: number;
  /** Abstand der Verknüpfung zum oberen Fensterrand beim Antippen. */
  top: number;
  /** Rollposition der Seite beim Antippen (Rückfall, wenn der Link fehlt). */
  scrollY: number;
}

let anchor: HomeAnchor | null = null;
let homeTab: 'karten' | 'region' | 'mehr' | null = null;
/** Zuletzt gezeigter Reiter der Startseite; nur im Browser setzen (Effekt), nie beim Server-Rendern. */
export function rememberHomeTab(tab: 'home' | 'karten' | 'region' | 'mehr'): void { homeTab = tab === 'home' ? null : tab; }
/** Suchparameter für das X: zurück in den Reiter, aus dem die Seite geöffnet wurde. */
export function homeReturnSearch(): { reiter?: 'karten' | 'region' | 'mehr' } { return homeTab ? { reiter: homeTab } : {}; }
let closing = false;

export function rememberHomeAnchor(next: HomeAnchor): void { anchor = next; closing = false; }
export const hasHomeAnchor = (): boolean => anchor !== null;
/** Der Nutzer schliesst die Detailseite mit dem X. */
export function markHomeReturn(): void { closing = anchor !== null; }

/** Längste Wartezeit auf die fertig aufgebaute Übersicht, bevor der Browser sie aufnimmt. */
export const HOME_RETURN_LIMIT_MS = 600;
const HOME_RETURN_POLL_MS = 25;
let homeShown: ((busy: () => boolean) => void) | null = null;
let reposition: (() => void) | null = null;
let returnFinished: Promise<void> | null = null;
/** Schwere Kachel-Einbettungen erst starten, wenn das Zurückschrumpfen beendet ist. */
export function afterHomeReturn(): Promise<void> { return returnFinished ?? Promise.resolve(); }
/**
 * Die Übersicht steht an ihrer Rückkehrstelle (Layout-Effekt der Startseite).
 * `busy` meldet, ob noch ein sichtbarer Platzhalter steht, der die Seite gleich verschiebt.
 */
export function notifyHomeShown(busy: () => boolean = () => false): void { homeShown?.(busy); }
/**
 * X mit Zurückschrumpfen in die Kachel: Der Browser hält das Bild der Detailseite
 * fest, bis die Übersicht aufgebaut ist, kein Platzhalter mehr nachrückt und sie an
 * der Öffnungsstelle steht – erst dann nimmt er sie auf. So ist nie ein
 * Zwischenzustand (Seitenanfang, andere Karte, Sprung) zu sehen. Ohne View
 * Transitions wird direkt gewechselt.
 */
export function runHomeReturn(navigate: () => Promise<unknown>): void {
  markHomeReturn();
  if (typeof document.startViewTransition !== 'function') { void navigate(); return; }
  const html = document.documentElement;
  const source = document.querySelector?.('.morph-card')?.getBoundingClientRect();
  html.classList.add('home-return');
  const transition = document.startViewTransition(async () => {
    const deadline = Date.now() + HOME_RETURN_LIMIT_MS;
    const pause = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms); });
    let busy: (() => boolean) | null = null;
    homeShown = next => { busy = next; };
    try {
      await navigate();
      // Zeitgesteuert statt über Bildwechsel: während der Aufnahme ruht das Rendern der Seite.
      while ((busy === null || (busy as () => boolean)()) && Date.now() < deadline) await pause(HOME_RETURN_POLL_MS);
      reposition?.();
      const target = document.querySelector?.('.morph-card')?.getBoundingClientRect();
      if (source && target && window.matchMedia('(min-width: 1024px)').matches && target.width > 0 && target.height > 0) {
        // Nur Verschieben/Skalieren statt Breite/Höhe pro Frame neu zu zeichnen.
        html.style.setProperty('--home-return-from', `translate(${source.left}px, ${source.top}px) scale(${source.width / target.width}, ${source.height / target.height})`);
        html.style.setProperty('--home-return-to', `translate(${target.left}px, ${target.top}px)`);
        html.classList.add('home-return-transform');
      }
    } finally { homeShown = null; }
  });
  const finished = transition.finished.catch(() => undefined).finally(() => {
    html.classList.remove('home-return');
    html.classList.remove('home-return-transform');
    html.style?.removeProperty('--home-return-from');
    html.style?.removeProperty('--home-return-to');
    if (returnFinished === finished) returnFinished = null;
  });
  returnFinished = finished;
}

/** Liefert die gemerkte Stelle genau einmal und nur nach einem Schliessen. */
export function takeHomeReturn(): HomeAnchor | null {
  const result = closing ? anchor : null;
  anchor = null; closing = false;
  return result;
}

function visibleLinks(root: HTMLElement, path: string): HTMLAnchorElement[] {
  if (!path) return [];
  return Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href]')).filter(a => a.getClientRects().length > 0 && a.origin === window.location.origin && a.pathname === path);
}

/** Beschreibt die Stelle eines Klicks innerhalb der Übersicht. */
export function describeHomeClick(root: HTMLElement, target: EventTarget | null): HomeAnchor {
  const link = target instanceof Element ? target.closest<HTMLAnchorElement>('a[href]') : null;
  const fallback: HomeAnchor = { path: '', index: 0, top: 0, scrollY: window.scrollY };
  if (!link || link.origin !== window.location.origin) return fallback;
  const index = visibleLinks(root, link.pathname).indexOf(link);
  if (index < 0) return fallback;
  return { path: link.pathname, index, top: link.getBoundingClientRect().top, scrollY: window.scrollY };
}

/**
 * Stellt die gemerkte Stelle her und hält sie kurz nach, solange die Seite noch
 * wächst; die erste Eingabe des Nutzers beendet das Nachführen sofort.
 */
export function restoreHomePosition(root: HTMLElement, target: HomeAnchor, done: () => void): () => void {
  const previousMinHeight = root.style.minHeight;
  const previousOverflowAnchor = root.style.overflowAnchor;
  root.style.overflowAnchor = 'none';
  const apply = () => {
    const links = visibleLinks(root, target.path);
    const link = links[target.index] ?? links[0];
    const scrollY = Math.max(0, link ? window.scrollY + link.getBoundingClientRect().top - target.top : target.scrollY);
    // Platz vor dem ersten Scrollen reservieren: noch ladende Inhalte dürfen
    // die Zielposition nicht an einer vorübergehend zu kurzen Seite abschneiden.
    const rootTop = root.getBoundingClientRect().top + window.scrollY;
    root.style.minHeight = `${Math.max(root.getBoundingClientRect().height, scrollY + window.innerHeight - rootTop)}px`;
    window.scrollTo({ top: scrollY, behavior: 'instant' });
  };
  const events = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
  const observer = new ResizeObserver(apply);
  reposition = apply;
  const release = () => {
    if (reposition === apply) reposition = null;
    observer.disconnect();
    window.clearTimeout(timer);
    for (const name of events) window.removeEventListener(name, finish);
    root.style.minHeight = previousMinHeight;
    root.style.overflowAnchor = previousOverflowAnchor;
  };
  const finish = () => { release(); done(); };
  const timer = window.setTimeout(finish, 3000);
  for (const name of events) window.addEventListener(name, finish, { passive: true });
  apply();
  observer.observe(root);
  // Der reservierte Platz kann Grössenänderungen am Root verdecken.
  // Deshalb auch die Inhaltsbänder beobachten, insbesondere den Standortblock.
  for (const child of root.children) observer.observe(child);
  return release;
}
