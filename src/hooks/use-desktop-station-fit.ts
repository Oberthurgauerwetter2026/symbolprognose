import { useEffect, type RefObject } from 'react';

/** Fit only the station product, including its controls, legend and source line. */
export function useDesktopStationFit(ref: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const content = ref.current;
    if (!content) return;
    const media = window.matchMedia('(min-width: 1024px)');
    let frame = 0;
    let target: HTMLElement | null = null;
    const clear = () => {
      target?.removeAttribute('data-desktop-station-surface');
      target?.style.removeProperty('--desktop-station-height');
      target = null;
    };
    const measure = () => {
      frame = 0;
      if (!media.matches) { clear(); return; }
      const next = content.querySelector<HTMLElement>('[data-testid="series-chart"], [data-desktop-map], [data-mobile-fit-table]');
      if (next !== target) { clear(); target = next; }
      if (!target) return;
      const box = target.getBoundingClientRect();
      const tail = content.getBoundingClientRect().bottom - box.bottom;
      const height = Math.max(120, Math.floor(window.innerHeight - (box.top + window.scrollY) - tail - 8));
      target.setAttribute('data-desktop-station-surface', '');
      const value = `${height}px`;
      if (target.style.getPropertyValue('--desktop-station-height') !== value) target.style.setProperty('--desktop-station-height', value);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const observer = new ResizeObserver(schedule);
    observer.observe(content);
    const mutations = new MutationObserver(schedule);
    mutations.observe(content, { childList: true, subtree: true });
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
  }, [ref]);
}