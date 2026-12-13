import { useEffect, type RefObject } from 'react';

/** Keep the full map product visible; controls and sources count towards its height. */
export function useDesktopMapFit(ref: RefObject<HTMLElement | null>, enabled: boolean) {
  useEffect(() => {
    const main = ref.current;
    if (!main || !enabled) return;
    const media = window.matchMedia('(min-width: 1024px)');
    let frame = 0;
    let target: HTMLElement | null = null;
    const clear = () => {
      target?.removeAttribute('data-desktop-product-surface');
      main.style.removeProperty('--desktop-map-height');
      main.removeAttribute('data-desktop-map-fit');
      target = null;
    };
    const measure = () => {
      frame = 0;
      if (!media.matches) { clear(); return; }
      const content = main.querySelector<HTMLElement>(':scope > :not([data-weather-title])');
      if (!content || content.hasAttribute('data-station-product')) { clear(); return; }
      const next = content.querySelector<HTMLElement>('[data-desktop-map], [data-sums-map-frame]');
      if (target !== next) { clear(); target = next; }
      if (!target) return;
      const box = target.getBoundingClientRect();
      // A warning sidebar shares the map's row, rather than being content below it.
      const rowBottom = target.nextElementSibling?.tagName === 'ASIDE'
        ? Math.max(box.bottom, target.nextElementSibling.getBoundingClientRect().bottom)
        : box.bottom;
      const tail = content.getBoundingClientRect().bottom - rowBottom;
      const height = Math.max(160, Math.floor(window.innerHeight - (box.top + window.scrollY) - tail - 8));
      main.setAttribute('data-desktop-map-fit', '');
      target.setAttribute('data-desktop-product-surface', '');
      const value = `${height}px`;
      if (main.style.getPropertyValue('--desktop-map-height') !== value) main.style.setProperty('--desktop-map-height', value);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const observer = new ResizeObserver(schedule);
    observer.observe(main);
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
    };
  }, [ref, enabled]);
}