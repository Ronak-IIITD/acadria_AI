import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import LandingPage from '../LandingPage';

let reduced = false;
let nearTop = false;
let preferenceChange: () => void;
let observer: {
  callback: IntersectionObserverCallback;
  observe: ReturnType<typeof vi.fn>;
  unobserve: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
};

const enter = (target: Element) => act(() => observer.callback([
  { target, isIntersecting: true } as IntersectionObserverEntry,
], observer as unknown as IntersectionObserver));
const mount = () => render(<LandingPage onGetStarted={vi.fn()} />);

beforeEach(() => {
  reduced = false;
  nearTop = false;
  vi.stubGlobal('matchMedia', vi.fn(() => ({
    get matches() { return reduced; },
    addEventListener: vi.fn((_event, callback) => { preferenceChange = callback; }),
    removeEventListener: vi.fn(),
  })));
  vi.stubGlobal('IntersectionObserver', class {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
    constructor(callback: IntersectionObserverCallback) {
      observer = { callback, observe: this.observe, unobserve: this.unobserve, disconnect: this.disconnect };
    }
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const index = Array.from(document.querySelectorAll('[data-landing-reveal]')).indexOf(this);
    const top = nearTop ? 100 : index >= 0 ? 1600 + index * 300 : 0;
    return { top, bottom: top + 300, height: 300, width: 500, left: 0, right: 500, x: 0, y: top, toJSON() {} };
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('landing scroll enhancement', () => {
  it('reveals below-fold content once, without touching the hero', () => {
    mount();
    expect(document.querySelector('.landing-hero [data-landing-reveal]')).toBeNull();
    const target = document.querySelector('[data-landing-reveal]')!;
    expect(target).toHaveAttribute('data-reveal-state', 'pending');
    expect(observer.observe).toHaveBeenCalledWith(target);
    enter(target);
    expect(target).toHaveAttribute('data-reveal-state', 'visible');
    expect(observer.unobserve).toHaveBeenCalledWith(target);
  });

  it('shows content already in the viewport without waiting for an observer', () => {
    nearTop = true;
    mount();
    const reveals = [...document.querySelectorAll<HTMLElement>('[data-landing-reveal]')];
    expect(reveals.length).toBeGreaterThan(0);
    reveals.forEach(element => expect(element).toHaveAttribute('data-reveal-state', 'visible'));
    expect(observer.observe).not.toHaveBeenCalled();
  });

  it('never leaves keyboard-focused content waiting for an observer', () => {
    mount();
    const action = document.querySelector<HTMLButtonElement>('.landing-closing button')!;
    const reveal = action.closest<HTMLElement>('[data-landing-reveal]')!;
    expect(reveal).toHaveAttribute('data-reveal-state', 'pending');
    fireEvent.focusIn(action);
    expect(reveal).toHaveAttribute('data-reveal-state', 'visible');
    expect(observer.unobserve).toHaveBeenCalledWith(reveal);
  });

  it('exposes all pending content immediately when reduced motion is requested', () => {
    const { unmount } = mount();
    expect(document.querySelectorAll('[data-reveal-state="pending"]').length).toBeGreaterThan(0);
    act(() => { reduced = true; preferenceChange(); });
    expect(observer.disconnect).toHaveBeenCalled();
    expect(document.querySelector('[data-reveal-state="pending"]')).toBeNull();
    act(() => { reduced = false; preferenceChange(); });
    expect(document.querySelectorAll('[data-reveal-state="pending"]').length).toBeGreaterThan(0);
    const remove = vi.mocked(matchMedia).mock.results[0].value.removeEventListener;
    unmount();
    expect(observer.disconnect).toHaveBeenCalled();
    expect(remove).toHaveBeenCalledWith('change', preferenceChange);
    expect(document.querySelector('[data-reveal-state]')).toBeNull();
  });

  it('keeps a reduced-motion initial visit complete and static', () => {
    reduced = true;
    mount();
    expect(document.querySelector('[data-reveal-state="pending"]')).toBeNull();
    expect(document.querySelectorAll('[data-landing-reveal]').length).toBeGreaterThan(0);
  });

  it.each(['IntersectionObserver', 'matchMedia'])('leaves content readable without %s', api => {
    vi.stubGlobal(api, undefined);
    mount();
    expect(document.querySelectorAll('[data-landing-reveal]').length).toBeGreaterThan(0);
    expect(document.querySelector('[data-reveal-state="pending"]')).toBeNull();
  });

  it('does nothing when matchMedia has no change listener (legacy browsers)', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
    mount();
    expect(document.querySelectorAll('[data-landing-reveal]').length).toBeGreaterThan(0);
    expect(document.querySelector('[data-reveal-state="pending"]')).toBeNull();
  });
});
