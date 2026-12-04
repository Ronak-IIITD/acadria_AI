import type { PropsWithChildren, PointerEvent } from 'react';

// Adapted from React Bits SpotlightCard; see reactbits.LICENSE.txt.
export default function SpotlightCard({ children, className = '' }: PropsWithChildren<{ className?: string }>) {
  const moveLight = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'mouse' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const box = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty('--spotlight-x', `${event.clientX - box.left}px`);
    event.currentTarget.style.setProperty('--spotlight-y', `${event.clientY - box.top}px`);
  };

  return <div className={`study-spotlight ${className}`} onPointerMove={moveLight}>{children}</div>;
}
