import { useEffect, type RefObject } from 'react';
import { mobileProductHeight } from '@/lib/mobile-product-fit';

/** Only app product pages opt in; embeds and long editorial pages stay untouched. */
export function useMobileProductFit(ref: RefObject<HTMLElement | null>, enabled: boolean) {
  useEffect(() => {
    const main = ref.current;
    if (!main || !enabled) return;
    const media = window.matchMedia('(max-width: 639px)');
    let frame = 0;
    let target: HTMLElement | null = null;
    let grown: HTMLElement | null = null;
    const clearGrow = () => {
      grown?.style.removeProperty('--mobile-fit-spare');
      grown = null;
    };
    const clear = () => {
      target?.removeAttribute('data-mobile-fit-surface');
      target?.style.removeProperty('--mobile-product-height');
      target = null;
    };
    const measure = () => {
      frame = 0;
      if (!media.matches) { clear(); clearGrow(); return; }
      // The desktop-only title precedes the product but has no height on phones.
      const content = main.querySelector(':scope > :not([data-weather-title])');
      if (!(content instanceof HTMLElement)) return;
      const leaflet = content.querySelector<HTMLElement>('.leaflet-container');
      // Station maps have an h-full inner wrapper: resize the fixed outer frame.
      const mapFrame = leaflet?.parentElement?.classList.contains('h-full')
        ? leaflet.parentElement.parentElement
        : leaflet?.parentElement;
      const next = content.querySelector<HTMLElement>('[data-testid="series-chart"], [data-mobile-fit-table], [data-desktop-map]')
        ?? mapFrame;
      if (!next) {
        clear();
        // Pages without a map or chart (local forecast): hand the free height to the layout instead.
        if (!content.querySelector('[data-mobile-fit-grow]')) { clearGrow(); return; }
        grown = content;
        const box = content.getBoundingClientRect();
        const applied = Number.parseFloat(content.style.getPropertyValue('--mobile-fit-spare')) || 0;
        const spare = `${mobileProductHeight(window.innerHeight, box.top + window.scrollY, box.height, applied, 0)}px`;
        if (content.style.getPropertyValue('--mobile-fit-spare') !== spare) content.style.setProperty('--mobile-fit-spare', spare);
        return;
      }
      clearGrow();
      if (target !== next) { clear(); target = next; }
      const bounds = content.getBoundingClientRect();
      const minimum = target.matches('[data-testid="series-chart"]') ? 140 : 160;
      const height = mobileProductHeight(window.innerHeight, bounds.top + window.scrollY, bounds.height, target.getBoundingClientRect().height, minimum);
      target.setAttribute('data-mobile-fit-surface', '');
      const value = `${height}px`;
      if (target.style.getPropertyValue('--mobile-product-height') !== value) target.style.setProperty('--mobile-product-height', value);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const observer = new ResizeObserver(schedule);
    observer.observe(main);
    const content = main.querySelector(':scope > :not([data-weather-title])');
    if (content) observer.observe(content);
    const mutations = new MutationObserver(schedule);
    mutations.observe(main, { childList: true, subtree: true });
    window.addEventListener('resize', schedule);
    media.addEventListener('change', schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      mutations.disconnect();
      window.removeEventListener('resize', schedule);
      media.removeEventListener('change', schedule);
      clear();
      clearGrow();
    };
  }, [ref, enabled]);
}