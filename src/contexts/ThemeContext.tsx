import React, { useCallback, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { ThemeContext, type Theme } from './theme';

interface ThemeProviderProps {
  children: ReactNode;
  studyActive?: boolean;
}

export const ThemeProvider: React.FC<ThemeProviderProps> = ({ children, studyActive }) => {
  const parent = React.useContext(ThemeContext);
  const key = studyActive === undefined ? 'theme' : 'study-theme';
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const storedTheme = window.localStorage.getItem(key);
      if (storedTheme === 'light' || storedTheme === 'dark') {
        return storedTheme;
      }
    } catch (e) {
      console.error("Could not read theme from localStorage", e);
    }
    return key === 'study-theme' || window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  useLayoutEffect(() => {
    if (studyActive === false) return;
    const root = window.document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(theme);
    try {
      window.localStorage.setItem(key, theme);
    } catch (e) {
      console.error("Could not save theme to localStorage", e);
    }
    if (studyActive) return () => {
      root.classList.remove('light', 'dark');
      root.classList.add(parent.theme);
    };
  }, [theme, key, studyActive, parent.theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prevTheme) => (prevTheme === 'light' ? 'dark' : 'light'));
  }, []);
  const value = useMemo(() => ({ theme, toggleTheme }), [theme, toggleTheme]);

  return (
    <ThemeContext.Provider value={studyActive === false ? parent : value}>
      {children}
    </ThemeContext.Provider>
  );
};
