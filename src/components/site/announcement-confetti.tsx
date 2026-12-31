import type { CSSProperties } from 'react';

const COLORS = ['#f6c343', '#38bdf8', '#ffffff', '#fb7185', '#34d399'];
const PIECES = Array.from({ length: 44 }, (_, i) => ({
  left: `${(i * 37) % 100}%`,
  delay: `${-((i * 13) % 40) / 10}s`,
  duration: `${5.2 + (i % 5) * 0.45}s`,
  drift: `${((i % 7) - 3) * 9}px`,
  spin: `${240 + (i % 6) * 120}deg`,
  color: COLORS[i % COLORS.length] ?? '#f6c343',
  round: i % 4 === 0,
}));

type ConfettiStyle = CSSProperties & {
  '--confetti-drift': string;
  '--confetti-spin': string;
};

/** Kurzer, dekorativer Konfettiregen; keine Interaktion und keine Bewegung bei reduzierter Bewegung. */
export function AnnouncementConfetti() {
  return <div className="announcement-confetti" aria-hidden="true" data-testid="announcement-confetti">
    {PIECES.map((piece, i) => <span
      key={i}
      className="announcement-confetti-track"
      style={{
        left: piece.left,
        animationDelay: piece.delay,
        animationDuration: piece.duration,
        '--confetti-drift': piece.drift,
        '--confetti-spin': piece.spin,
      } as ConfettiStyle}
    >
      <span className="announcement-confetti-piece" style={{ background: piece.color, borderRadius: piece.round ? '50%' : '1px' }} />
    </span>)}
  </div>;
}
