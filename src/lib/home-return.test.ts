import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasHomeAnchor, markHomeReturn, rememberHomeAnchor, restoreHomePosition, takeHomeReturn, type HomeAnchor } from './home-return';

const tile: HomeAnchor = { path: '/karten/warnungen', index: 0, top: 412, scrollY: 980 };

describe('Rückkehr an die Stelle der geöffneten Kachel', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('reserviert vor dem ersten Scrollen Platz, wenn die Startseite noch zu kurz ist', () => {
    const style = { minHeight: '', overflowAnchor: '' };
    let scrollY = 0;
    const scrollTo = vi.fn(({ top }: { top: number }) => {
      const availableHeight = Math.max(1000, Number.parseFloat(style.minHeight) || 0);
      scrollY = Math.min(top, availableHeight + 64 - 900);
    });
    const root = {
      style,
      children: [],
      getBoundingClientRect: () => ({ top: 64 - scrollY, height: Math.max(936, Number.parseFloat(style.minHeight) || 0) }),
      querySelectorAll: () => [],
    } as unknown as HTMLElement;
    const disconnect = vi.fn();
    vi.stubGlobal('ResizeObserver', class { observe = vi.fn(); disconnect = disconnect; });
    vi.stubGlobal('window', {
      get scrollY() { return scrollY; }, innerHeight: 900, scrollTo,
      addEventListener: vi.fn(), removeEventListener: vi.fn(),
      setTimeout: vi.fn(() => 1), clearTimeout: vi.fn(),
    });
    const cleanup = restoreHomePosition(root, { ...tile, path: '', scrollY: 600 }, vi.fn());
    expect(scrollY).toBe(600);
    expect(scrollTo).toHaveBeenCalledWith({ top: 600, behavior: 'instant' });
    cleanup();
    expect(style.minHeight).toBe('');
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it('kehrt nach dem Schliessen an die Stelle zurück, an der die Kachel geöffnet wurde', () => {
    rememberHomeAnchor(tile);
    markHomeReturn();
    expect(takeHomeReturn()).toEqual(tile);
  });

  it('zeigt die Übersicht von oben, wenn die Kachel nicht mit dem X geschlossen wurde', () => {
    rememberHomeAnchor(tile);
    expect(takeHomeReturn()).toBeNull();
    expect(hasHomeAnchor()).toBe(false);
  });

  it('springt nur einmal zurück', () => {
    rememberHomeAnchor(tile);
    markHomeReturn();
    takeHomeReturn();
    markHomeReturn();
    expect(takeHomeReturn()).toBeNull();
  });

  it('merkt sich jeweils die zuletzt geöffnete Kachel', () => {
    rememberHomeAnchor(tile);
    rememberHomeAnchor({ ...tile, path: '/karten/radar', scrollY: 120 });
    markHomeReturn();
    expect(takeHomeReturn()?.path).toBe('/karten/radar');
  });
});
