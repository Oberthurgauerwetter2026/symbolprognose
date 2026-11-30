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

describe('Zurückschrumpfen beim Schliessen', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  function stubDocument(withTransitions: boolean) {
    const classes = new Set<string>();
    let update: (() => Promise<void>) | null = null;
    let finish: () => void = () => undefined;
    const finished = new Promise<void>(resolve => { finish = resolve; });
    vi.stubGlobal('document', {
      documentElement: { classList: { add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name) } },
      ...(withTransitions ? { startViewTransition: (fn: () => Promise<void>) => { update = fn; return { finished }; } } : {}),
    });
    return { classes, run: () => { if (!update) throw new Error('Kein Übergang gestartet'); return update(); }, finish };
  }

  it('nimmt die Übersicht erst auf, wenn sie steht und kein Platzhalter mehr nachrückt', async () => {
    vi.useFakeTimers();
    const { notifyHomeShown, runHomeReturn } = await import('./home-return');
    const page = stubDocument(true);
    const navigate = vi.fn(async () => undefined);
    runHomeReturn(navigate);
    expect(page.classes.has('home-return')).toBe(true);
    let captured = false;
    const done = page.run().then(() => { captured = true; });
    await vi.advanceTimersByTimeAsync(100);
    expect(navigate).toHaveBeenCalledOnce();
    expect(captured).toBe(false);
    let placeholder = true;
    notifyHomeShown(() => placeholder);
    await vi.advanceTimersByTimeAsync(100);
    expect(captured).toBe(false);
    placeholder = false;
    await vi.advanceTimersByTimeAsync(50);
    await done;
    expect(captured).toBe(true);
    page.finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(page.classes.has('home-return')).toBe(false);
  });

  it('wartet höchstens die Obergrenze auf die Übersicht', async () => {
    vi.useFakeTimers();
    const { HOME_RETURN_LIMIT_MS, runHomeReturn } = await import('./home-return');
    const page = stubDocument(true);
    runHomeReturn(async () => undefined);
    let captured = false;
    void page.run().then(() => { captured = true; });
    await vi.advanceTimersByTimeAsync(HOME_RETURN_LIMIT_MS - 50);
    expect(captured).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    expect(captured).toBe(true);
  });

  it('wechselt ohne View Transitions direkt', async () => {
    const { runHomeReturn } = await import('./home-return');
    stubDocument(false);
    const navigate = vi.fn(async () => undefined);
    runHomeReturn(navigate);
    expect(navigate).toHaveBeenCalledOnce();
  });

  it('startet schwere Vorschauen erst nach der Schliessanimation', async () => {
    const { afterHomeReturn, runHomeReturn, notifyHomeShown } = await import('./home-return');
    const page = stubDocument(true);
    runHomeReturn(async () => { notifyHomeShown(); });
    const preview = vi.fn();
    const started = afterHomeReturn().then(preview);
    await page.run();
    expect(preview).not.toHaveBeenCalled();
    page.finish();
    await started;
    expect(preview).toHaveBeenCalledOnce();
  });
});
