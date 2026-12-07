import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import LandingPage from '../LandingPage';

let reduced = false;
let position = 0;
let preferenceChange: () => void;
let frames: Map<number, FrameRequestCallback>;
let nextFrame: number;
let observer: { callback: IntersectionObserverCallback; observe: ReturnType<typeof vi.fn>; unobserve: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> };

const flush = () => act(() => {
  const pending = [...frames.values()];
  frames.clear();
  pending.forEach(callback => callback(0));
});
const enter = (target: Element) => act(() => observer.callback([
  { target, isIntersecting: true } as IntersectionObserverEntry,
], observer as unknown as IntersectionObserver));
const mount = () => render(<LandingPage onGetStarted={vi.fn()} onAdminLogin={vi.fn()} />);

beforeEach(() => {
  reduced = false;
  position = 0;
  nextFrame = 0;
  frames = new Map();
  vi.stubGlobal('matchMedia', vi.fn(() => ({
    get matches() { return reduced; },
    addEventListener: vi.fn((_event, callback) => { preferenceChange = callback; }),
    removeEventListener: vi.fn(),
  })));
  vi.stubGlobal('requestAnimationFrame', vi.fn(callback => {
    frames.set(++nextFrame, callback);
    return nextFrame;
  }));
  vi.stubGlobal('cancelAnimationFrame', vi.fn(id => frames.delete(id)));
  vi.stubGlobal('IntersectionObserver', class {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
    constructor(callback: IntersectionObserverCallback) {
      observer = { callback, observe: this.observe, unobserve: this.unobserve, disconnect: this.disconnect };
    }
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const index = Array.from(document.querySelectorAll('[data-story-step]')).indexOf(this);
    const top = (index >= 0 ? 1200 + index * 300 : 1600) - position;
    return { top, bottom: top + 300, height: 300, width: 500, left: 0, right: 500, x: 0, y: top, toJSON() {} };
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('landing scroll enhancement', () => {
  it('reveals supporting content once, without touching the approved hero', () => {
    mount();
    expect(document.querySelector('.landing-hero [data-landing-reveal]')).toBeNull();
    const target = document.querySelector('[data-landing-reveal]')!;
    expect(target).toHaveAttribute('data-reveal-state', 'pending');
    enter(target);
    expect(target).toHaveAttribute('data-reveal-state', 'visible');
    expect(observer.unobserve).toHaveBeenCalledWith(target);
  });

  it('ties the source, explanation and practice to scroll position in both directions', () => {
    mount();
    const scene = document.querySelector<HTMLElement>('[data-landing-story]')!;
    expect(scene).toHaveAttribute('data-story-motion', 'scroll');
    enter(scene);
    flush();
    const panels = scene.querySelectorAll<HTMLElement>('[data-story-panel]');
    expect(panels).toHaveLength(3);
    expect(panels[0].style.opacity).toBe('1');
    position = 1350 - innerHeight * .5;
    fireEvent.scroll(window);
    fireEvent.scroll(window);
    expect(frames.size).toBe(1);
    flush();
    const start = panels[0].style.transform;
    position += 300;
    fireEvent.scroll(window);
    flush();
    expect(panels[1].style.opacity).toBe('1');
    position += 300;
    fireEvent.scroll(window);
    flush();
    expect(panels[2].style.opacity).toBe('1');
    position -= 600;
    fireEvent.scroll(window);
    flush();
    expect(panels[0].style.opacity).toBe('1');
    expect(panels[0].style.transform).toBe(start);
    expect(scene.querySelector('[data-story-progress]')).toHaveStyle({ transform: 'scaleX(0)' });
  });

  it('keeps exactly one story panel readable through a handoff', () => {
    mount();
    const scene = document.querySelector<HTMLElement>('[data-landing-story]')!;
    enter(scene);
    flush();
    const panels = [...scene.querySelectorAll<HTMLElement>('[data-story-panel]')];
    const base = 1350 - innerHeight * .5;
    for (const progress of [.75, 1.25, 1.75]) {
      position = base + 300 * progress;
      fireEvent.scroll(window);
      flush();
      const visible = panels.filter(panel => Number(panel.style.opacity) > 0.001);
      expect(visible).toHaveLength(1);
      expect(visible[0]).toBe(panels[Math.min(2, Math.floor(progress + .5))]);
    }
  });

  it('immediately exposes all content on preference changes and cleans up pending work', () => {
    const { unmount } = mount();
    const scene = document.querySelector('[data-landing-story]')!;
    enter(scene);
    expect(frames.size).toBe(1);
    act(() => { reduced = true; preferenceChange(); });
    expect(frames.size).toBe(0);
    expect(observer.disconnect).toHaveBeenCalled();
    expect(scene).not.toHaveAttribute('data-story-motion');
    expect(document.querySelector('[data-reveal-state="pending"]')).toBeNull();
    for (const panel of scene.querySelectorAll<HTMLElement>('[data-story-panel]')) {
      expect(panel.style.opacity).toBe('');
      expect(panel.style.transform).toBe('');
    }
    act(() => { reduced = false; preferenceChange(); });
    expect(scene).toHaveAttribute('data-story-motion', 'scroll');
    enter(scene);
    const remove = vi.spyOn(window, 'removeEventListener');
    unmount();
    expect(frames.size).toBe(0);
    expect(observer.disconnect).toHaveBeenCalled();
    expect(remove).toHaveBeenCalledWith('scroll', expect.any(Function));
    expect(remove).toHaveBeenCalledWith('resize', expect.any(Function));
  });

  it('keeps a reduced-motion initial visit complete and static', () => {
    reduced = true;
    mount();
    expect(document.querySelector('[data-story-motion]')).toBeNull();
    expect(document.querySelector('[data-reveal-state="pending"]')).toBeNull();
    expect(document.querySelectorAll('[data-story-panel]')).toHaveLength(3);
  });

  it.each(['IntersectionObserver', 'requestAnimationFrame', 'matchMedia'])('leaves content readable without %s', api => {
    vi.stubGlobal(api, undefined);
    mount();
    expect(document.querySelectorAll('[data-landing-reveal]').length).toBeGreaterThan(0);
    expect(document.querySelectorAll('[data-story-panel]')).toHaveLength(3);
    expect(document.querySelector('[data-story-motion]')).toBeNull();
    expect(document.querySelector('[data-reveal-state="pending"]')).toBeNull();
  });

  it('never leaves keyboard-focused content waiting for an observer', () => {
    mount();
    const action = document.querySelector<HTMLButtonElement>('.landing-closing button')!;
    const reveal = action.closest('[data-landing-reveal]')!;
    expect(reveal).toHaveAttribute('data-reveal-state', 'pending');
    fireEvent.focusIn(action);
    expect(reveal).toHaveAttribute('data-reveal-state', 'visible');
  });
});
