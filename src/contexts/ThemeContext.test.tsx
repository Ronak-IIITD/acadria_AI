import { useContext } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ThemeToggle from '../components/ThemeToggle';
import { ThemeProvider } from './ThemeContext';
import { ThemeContext } from './theme';

describe('site theme', () => {
  afterEach(() => {
    document.documentElement.classList.remove('light', 'dark');
    vi.mocked(window.localStorage.getItem).mockReset();
    vi.mocked(window.localStorage.setItem).mockClear();
    vi.restoreAllMocks();
  });

  it('starts study in dark mode and restores the library preference on return', () => {
    vi.mocked(window.localStorage.getItem).mockImplementation(key => key === 'theme' ? 'light' : null);
    const view = (active: boolean) => <ThemeProvider><ThemeProvider studyActive={active}><ThemeToggle /></ThemeProvider></ThemeProvider>;
    const { rerender } = render(view(false));
    rerender(view(true));
    expect(document.documentElement).toHaveClass('dark');
    rerender(view(false));
    expect(document.documentElement).toHaveClass('light');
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
