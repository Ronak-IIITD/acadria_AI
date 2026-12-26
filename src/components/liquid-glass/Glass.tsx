import type { ComponentPropsWithoutRef, ReactNode } from 'react';

type Tone = 'forest' | 'clear';

interface GlassProps {
  tone?: Tone;
  hero?: boolean;
  compact?: boolean;
  className?: string;
}

const classes = ({ tone = 'clear', hero, compact, className = '' }: GlassProps) =>
  `glass-control is-${tone}${hero ? ' has-art' : ''}${compact ? ' is-compact' : ''} ${className}`.trim();

/** Aligned to the hero artwork by useHeroGlassAlignment; hidden once the sticky nav leaves the sky. */
export const GlassArtLayer = () => (
  <span className="glass-art-layer" data-glass-art aria-hidden="true" />
);

const Label = ({ children, wrap = true }: { children: ReactNode; wrap?: boolean }) =>
  wrap ? <span className="glass-label">{children}</span> : <>{children}</>;

export function GlassSurface({ tone, hero, compact, className, children, ...props }: ComponentPropsWithoutRef<'div'> & GlassProps) {
  return (
    <div className={classes({ tone, hero, compact, className })} {...props}>
      {hero && <GlassArtLayer />}
      <Label>{children}</Label>
    </div>
  );
}

export function GlassButton({ tone, hero, compact, className, children, type = 'button', ...props }: ComponentPropsWithoutRef<'button'> & GlassProps) {
  return (
    <button type={type} className={classes({ tone, hero, compact, className })} {...props}>
      {hero && <GlassArtLayer />}
      <Label>{children}</Label>
    </button>
  );
}

export function GlassLink({ tone, hero, compact, className, children, ...props }: ComponentPropsWithoutRef<'a'> & GlassProps) {
  return (
    <a className={classes({ tone, hero, compact, className })} {...props}>
      {hero && <GlassArtLayer />}
      <Label>{children}</Label>
    </a>
  );
}

export function GlassIconButton({ tone, hero, compact, className, children, type = 'button', ...props }: ComponentPropsWithoutRef<'button'> & GlassProps & { children: ReactNode }) {
  return (
    <button type={type} className={classes({ tone, hero, compact, className })} {...props}>
      {hero && <GlassArtLayer />}
      <Label>{children}</Label>
    </button>
  );
}

export function GlassNav({ className = '', children, art = false, ...props }: ComponentPropsWithoutRef<'header'> & { art?: boolean }) {
  return (
    <header className={`glass-nav${art ? ' has-art' : ''} ${className}`.trim()} {...props}>
      {art && <GlassArtLayer />}
      {children}
    </header>
  );
}

/** True edge refraction for hero controls; the sharp label stays in its own DOM layer. */
export const GlassFilterDefs = () => (
  <svg className="glass-filter-defs" aria-hidden="true" focusable="false" width="0" height="0">
    <defs>
      <filter id="acadira-glass-refract" x="-4%" y="-8%" width="108%" height="116%" colorInterpolationFilters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="0.025 0.14" numOctaves="2" seed="11" result="noise" />
        <feGaussianBlur in="noise" stdDeviation="0.8" result="soft" />
        <feDisplacementMap in="SourceGraphic" in2="soft" scale="6" xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </defs>
  </svg>
);
