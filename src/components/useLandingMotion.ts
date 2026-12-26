import { useEffect, type RefObject } from 'react';

/** Reveals below-fold sections once; skips motion for reduced-motion and short viewports. */
export default function useLandingMotion(root: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const page = root.current;
    if (!page || typeof matchMedia !== 'function' || typeof IntersectionObserver !== 'function') return;
    const preference = matchMedia('(prefers-reduced-motion: reduce), (max-height: 679px)');
    if (typeof preference.addEventListener !== 'function') return;
    const reveals = [...page.querySelectorAll<HTMLElement>('[data-landing-reveal]')];
    let observer: IntersectionObserver | undefined;

    const show = (element: HTMLElement) => {
      element.dataset.revealState = 'visible';
      observer?.unobserve(element);
    };
    const onFocus = (event: FocusEvent) => {
      const target = (event.target as Element).closest<HTMLElement>('[data-landing-reveal]');
      if (target?.dataset.revealState === 'pending') show(target);
    };
    const start = () => {
      observer = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (entry.isIntersecting) show(entry.target as HTMLElement);
        });
      }, { rootMargin: '0px 0px -32px 0px' });
      reveals.forEach(element => {
        if (element.getBoundingClientRect().top < innerHeight) show(element);
        else {
          element.dataset.revealState = 'pending';
          observer!.observe(element);
        }
      });
      page.addEventListener('focusin', onFocus);
    };
    const stop = () => {
      observer?.disconnect();
      observer = undefined;
      page.removeEventListener('focusin', onFocus);
      reveals.forEach(element => element.removeAttribute('data-reveal-state'));
    };
    const update = () => {
      stop();
      if (!preference.matches) start();
    };

    update();
    preference.addEventListener('change', update);
    return () => {
      stop();
      preference.removeEventListener('change', update);
    };
  }, [root]);
}
