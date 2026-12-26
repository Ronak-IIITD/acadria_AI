/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { useContext } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import SettingsPanel from '../components/SettingsPanel';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ThemeToggle from '../components/ThemeToggle';
import { ThemeProvider } from './ThemeContext';
import { ThemeContext } from './theme';

describe('site theme', () => {
  afterEach(() => {
    cleanup();
    document.querySelector('meta[name="theme-color"]')?.remove();
    document.documentElement.classList.remove('light', 'dark');
    vi.mocked(window.localStorage.getItem).mockReset();
    vi.mocked(window.localStorage.setItem).mockReset();
    vi.mocked(window.localStorage.removeItem).mockReset();
    vi.restoreAllMocks();
  });

  it('follows live system changes until a manual choice and resumes from Settings', () => {
    const media = Object.assign(new EventTarget(), { matches: false });
    vi.spyOn(window, 'matchMedia').mockReturnValue(media as MediaQueryList);
    const change = (matches: boolean) => act(() => {
      media.matches = matches;
      media.dispatchEvent(new Event('change'));
    });
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.append(meta);
    render(<ThemeProvider>
      <SettingsPanel isOpen activeSection="personalization" onClose={vi.fn()} onNavigate={vi.fn()} />
    </ThemeProvider>);
    const select = screen.getByRole('combobox', { name: 'Theme' });
    expect(select).toHaveValue('system');
    expect(screen.getByRole('option', { name: 'System' })).toBeVisible();
    change(true);
    expect(document.documentElement).toHaveClass('dark');
    expect(meta.content).toBe('#101F19');
    expect(localStorage.setItem).not.toHaveBeenCalled();
    fireEvent.change(select, { target: { value: 'dark' } });
    expect(localStorage.setItem).toHaveBeenCalledWith('theme', 'dark');
    change(false);
    expect(document.documentElement).toHaveClass('dark');
    fireEvent.change(select, { target: { value: 'system' } });
    expect(localStorage.removeItem).toHaveBeenCalledWith('theme');
    expect(document.documentElement).toHaveClass('light');
    expect(meta.content).toBe('#F7F6EF');
    change(true);
    expect(document.documentElement).toHaveClass('dark');
  });

  it.each([
    ['light', true, 'light', '#F7F6EF'],
    ['dark', false, 'dark', '#101F19'],
    [null, true, 'dark', '#101F19'],
  ] as const)('sets the initial canvas before the app loads with preference %s', (saved, matches, theme, color) => {
    const page = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
    const script = page.head.querySelector('script[src="/theme-init.js"]');
    expect(script).not.toBeNull();
    expect(script?.matches('[defer], [async], [type="module"]')).toBe(false);
    runInNewContext(readFileSync('public/theme-init.js', 'utf8'), {
      document: page, matchMedia: () => ({ matches }),
      localStorage: { getItem: () => {
        if (saved === null) throw new Error('blocked');
        return saved;
      } },
    });
    expect(page.documentElement.classList.contains(theme)).toBe(true);
    expect(page.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(color);
    expect(page.documentElement.style.backgroundColor).toBeTruthy();
  });

  it('uses the system theme when the saved value is invalid', () => {
    vi.mocked(window.localStorage.getItem).mockReturnValue('outdated');
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    vi.spyOn(window, 'matchMedia').mockReturnValue({ ...media, matches: true });

    render(<ThemeProvider><ThemeToggle /></ThemeProvider>);

    expect(document.documentElement).toHaveClass('dark');
    expect(screen.getByRole('button', { name: 'Switch to light mode' })).toBeVisible();
  });

  it('applies and persists an explicit switch for the whole site', () => {
    vi.mocked(window.localStorage.getItem).mockReturnValue('light');
    render(<ThemeProvider><ThemeToggle /></ThemeProvider>);

    fireEvent.click(screen.getByRole('button', { name: 'Switch to dark mode' }));

    expect(document.documentElement).toHaveClass('dark');
    expect(document.documentElement).not.toHaveClass('light');
    expect(window.localStorage.setItem).toHaveBeenLastCalledWith('theme', 'dark');
    expect(screen.getByRole('button', { name: 'Switch to light mode' })).toBeVisible();
  });

  it('keeps its value stable on parent rerenders and toggle stable on theme changes', () => {
    vi.mocked(window.localStorage.getItem).mockReturnValue('light');
    const observe = vi.fn();
    function Consumer() {
      const value = useContext(ThemeContext);
      observe(value);
      return <ThemeToggle />;
    }
    const { rerender } = render(<ThemeProvider><Consumer /></ThemeProvider>);
    const initialValue = observe.mock.lastCall![0];

    rerender(<ThemeProvider><Consumer /></ThemeProvider>);
    expect(observe.mock.lastCall![0]).toBe(initialValue);

    fireEvent.click(screen.getByRole('button', { name: 'Switch to dark mode' }));
    const nextValue = observe.mock.lastCall![0];
    expect(nextValue.theme).toBe('dark');
    expect(nextValue.toggleTheme).toBe(initialValue.toggleTheme);
  });
});
