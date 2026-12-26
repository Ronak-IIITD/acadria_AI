import React, { useCallback, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { ThemeContext, type ThemePreference } from './theme';

interface ThemeProviderProps {
  children: ReactNode;
}

export const ThemeProvider: React.FC<ThemeProviderProps> = ({ children }) => {
  const [media] = useState(() => window.matchMedia('(prefers-color-scheme: dark)'));
  const [systemDark, setSystemDark] = useState(media.matches);
  const [preference, setPreference] = useState<ThemePreference>(() => {
    try {
      const storedTheme = window.localStorage.getItem('theme');
      if (storedTheme === 'light' || storedTheme === 'dark') {
        return storedTheme;
      }
    } catch {
      // Storage may be blocked. System preferences still work.
    }
    return 'system';
  });
  const theme = preference === 'system' ? (systemDark ? 'dark' : 'light') : preference;

  useLayoutEffect(() => {
    if (preference !== 'system') return;
    const sync = () => setSystemDark(media.matches);
    sync();
    if (typeof media.addEventListener !== 'function') return;
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, [media, preference]);

  useLayoutEffect(() => {
    const root = window.document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(theme);
    root.style.removeProperty('background-color');
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta) meta.content = theme === 'dark' ? '#101F19' : '#F7F6EF';
  }, [theme]);

  useLayoutEffect(() => {
    try {
      if (preference === 'system') localStorage.removeItem('theme');
      else localStorage.setItem('theme', preference);
    } catch {
      // Keep the selected theme for this page even if persistence is unavailable.
    }
  }, [preference]);

  const toggleTheme = useCallback(() => {
    const dark = media.matches;
    setPreference(previous => (previous === 'system' ? dark : previous === 'dark') ? 'light' : 'dark');
  }, [media]);
  const value = useMemo(() => ({ theme, preference, setPreference, toggleTheme }), [theme, preference, toggleTheme]);

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
};
