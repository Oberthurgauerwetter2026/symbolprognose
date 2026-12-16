/** Tastaturbedienung der Zeitleisten: reine Schrittregel und die Frage, wem die Pfeiltasten gerade gehören. */

/** Neuer Index für eine Zeitleisten-Taste; `null`, wenn die Taste die Zeit nicht bewegt. Hält an den Enden an. */
export function timeKeyStep(key: string, index: number, count: number, page = 6): number | null {
  if (count < 1) return null;
  const last = count - 1, at = Math.max(0, Math.min(last, index));
  switch (key) {
    case 'ArrowLeft': return Math.max(0, at - 1);
    case 'ArrowRight': return Math.min(last, at + 1);
    case 'PageDown': return Math.max(0, at - page);
    case 'PageUp': return Math.min(last, at + page);
    case 'Home': return 0;
    case 'End': return last;
    default: return null;
  }
}

/** Elemente, die Pfeiltasten selbst brauchen (Eingaben, Regler, Reiter, Menüs, Karten, Diagramme, Rollbereiche). */
export const ARROW_OWNERS = 'input,textarea,select,[contenteditable="true"],[role="slider"],[role="tablist"],[role="radiogroup"],[role="menu"],[role="listbox"],[role="dialog"],[role="region"],.leaflet-container,.recharts-wrapper,[data-arrow-keys]';

/** Seitenweite Pfeiltasten gelten nur, wenn das fokussierte Element sie nicht selbst verwendet. */
export function ownsArrowKeys(target: EventTarget | null): boolean {
  return typeof Element !== 'undefined' && target instanceof Element && target.closest(ARROW_OWNERS) !== null;
}

/**
 * Merkt am Wurzelelement, ob zuletzt Tastatur oder Zeiger benutzt wurde (`data-input`).
 * Nötig für Karten: Leaflet fokussiert sie bei jedem Mausklick per Skript, und der Browser wertet das als Tastaturfokus.
 */
export function trackInputModality(): () => void {
  const root = document.documentElement;
  const set = (mode: 'keyboard' | 'pointer') => () => { if (root.dataset['input'] !== mode) root.dataset['input'] = mode; };
  const key = set('keyboard'), pointer = set('pointer');
  window.addEventListener('keydown', key, true);
  window.addEventListener('pointerdown', pointer, true);
  return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('pointerdown', pointer, true); };
}

/** Wurde zuletzt die Tastatur benutzt? */
export const keyboardInput = () => typeof document !== 'undefined' && document.documentElement.dataset['input'] === 'keyboard';
