import React, { useContext } from 'react';
import { ThemeContext } from '../contexts/theme';
import SunIcon from './icons/SunIcon';
import MoonIcon from './icons/MoonIcon';

const ThemeToggle: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { theme, toggleTheme } = useContext(ThemeContext);
  const label = `Switch to ${theme === 'light' ? 'dark' : 'light'} mode`;

  return (
    <button
      type="button"
      onClick={toggleTheme}
      className={`theme-toggle ${className}`.trim()}
      aria-label={label}
      title={label}
    >
      {theme === 'light' ? (
        <MoonIcon aria-hidden="true" className="h-5 w-5" />
      ) : (
        <SunIcon aria-hidden="true" className="h-5 w-5" />
      )}
    </button>
  );
};

export default ThemeToggle;
