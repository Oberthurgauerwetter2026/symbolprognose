import { useEffect, useState } from 'react';
import { ArrowUp } from 'lucide-react';

/** Ab dieser Scrolltiefe erscheint der Knopf; kurze Seiten und bildschirmfüllende Karten bleiben so frei davon. */
const SHOW_AFTER_PX = 400;

/**
 * Schwebender «Nach oben»-Knopf für lange Seiten auf dem Handy (ab lg per CSS ausgeblendet).
 * `aboveTabbar` hebt ihn über die gläserne Reiterleiste der Startseite.
 */
export function ScrollTopButton({ aboveTabbar = false }: { aboveTabbar?: boolean }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const update = () => setVisible(window.scrollY > SHOW_AFTER_PX);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);
  return <button
    type="button"
    className="scroll-top-button"
    data-visible={visible ? '' : undefined}
    data-above-tabbar={aboveTabbar ? '' : undefined}
    aria-label="Nach oben"
    title="Nach oben"
    aria-hidden={visible ? undefined : true}
    tabIndex={visible ? 0 : -1}
    onClick={() => {
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
    }}
  ><ArrowUp aria-hidden="true" /></button>;
}
