import { useEffect, type RefObject } from 'react';

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));

export default function useLandingMotion(root: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const page = root.current;
    if (!page || typeof matchMedia !== 'function' || typeof IntersectionObserver !== 'function' ||
      typeof requestAnimationFrame !== 'function' || typeof cancelAnimationFrame !== 'function') return;

    const preference = matchMedia('(prefers-reduced-motion: reduce), (max-height: 679px)');
    if (typeof preference.addEventListener !== 'function') return;
    const reveals = [...page.querySelectorAll<HTMLElement>('[data-landing-reveal]')];
    const scene = page.querySelector<HTMLElement>('[data-landing-story]');
    const steps = [...page.querySelectorAll<HTMLElement>('[data-story-step]')];
    const panels = [...page.querySelectorAll<HTMLElement>('[data-story-panel]')];
    const progressLine = page.querySelector<HTMLElement>('[data-story-progress]');
    const seen = new Set<HTMLElement>();
    let stop = () => {};

    const updatePreference = () => {
      stop();
      if (preference.matches) return;
      let frame = 0;
      let inView = false;
      const show = (element: HTMLElement) => {
        seen.add(element);
        element.dataset.revealState = 'visible';
        observer.unobserve(element);
      };
      const update = () => {
        frame = 0;
        if (!scene || steps.length !== 3) return;
        const first = steps[0].getBoundingClientRect();
        const last = steps[2].getBoundingClientRect();
        const anchor = innerHeight * (innerWidth < 768 ? .76 : .5);
        const progress = clamp((anchor - first.top - first.height / 2) /
          (last.top + last.height / 2 - first.top - first.height / 2)) * 2;
        const stage = Math.min(2, Math.floor(progress + .5));
        panels.forEach((panel, index) => {
          const active = index === stage;
          panel.style.opacity = active ? '1' : '0';
          panel.style.transform = `translateY(${active ? 0 : (index < stage ? -14 : 14)}px)`;
        });
        if (progressLine) progressLine.style.transform = `scaleX(${progress / 2})`;
        scene.dataset.storyStage = String(stage);
      };
      const schedule = () => {
        if (inView && !frame) frame = requestAnimationFrame(update);
      };
      const observer = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (entry.target === scene) {
            inView = entry.isIntersecting;
            if (!inView && frame) {
              cancelAnimationFrame(frame);
              frame = 0;
            }
            schedule();
          } else if (entry.isIntersecting) show(entry.target as HTMLElement);
        });
      }, { rootMargin: '0px 0px -32px 0px' });
      const focus = (event: FocusEvent) => {
        const target = (event.target as Element).closest<HTMLElement>('[data-landing-reveal]');
        if (target) show(target);
      };
      reveals.forEach(element => {
        // Only below-fold content can wait; deep links and restored scroll stay readable.
        if (seen.has(element) || element.getBoundingClientRect().top < innerHeight) {
          seen.add(element);
          element.dataset.revealState = 'visible';
        } else {
          element.dataset.revealState = 'pending';
          observer.observe(element);
        }
      });
      if (scene) {
        update();
        scene.dataset.storyMotion = 'scroll';
        observer.observe(scene);
      }
      window.addEventListener('scroll', schedule, { passive: true });
      window.addEventListener('resize', schedule);
      page.addEventListener('focusin', focus);
      stop = () => {
        observer.disconnect();
        cancelAnimationFrame(frame);
        window.removeEventListener('scroll', schedule);
        window.removeEventListener('resize', schedule);
        page.removeEventListener('focusin', focus);
        reveals.forEach(element => element.removeAttribute('data-reveal-state'));
        scene?.removeAttribute('data-story-motion');
        scene?.removeAttribute('data-story-stage');
        panels.forEach(panel => {
          panel.style.removeProperty('opacity');
          panel.style.removeProperty('transform');
        });
        progressLine?.style.removeProperty('transform');
      };
    };
    updatePreference();
    preference.addEventListener('change', updatePreference);
    return () => {
      stop();
      preference.removeEventListener('change', updatePreference);
    };
  }, [root]);
}
