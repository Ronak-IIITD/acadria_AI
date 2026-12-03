import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import ThemeToggle from './components/ThemeToggle';

const { mount } = vi.hoisted(() => ({ mount: vi.fn() }));
vi.mock('react-dom/client', () => ({ default: { createRoot: () => ({ render: mount }) } }));
vi.mock('./App', () => ({ default: () => null }));
vi.mock('./components/LandingPage', () => ({ default: () => <ThemeToggle /> }));

afterEach(() => {
  cleanup();
  document.getElementById('root')?.remove();
  document.documentElement.classList.remove('light', 'dark');
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it('lets ThemeProvider own the selected theme on missing-config startup and warning dismissal', async () => {
  vi.stubEnv('VITE_CLERK_PUBLISHABLE_KEY', '');
  vi.stubEnv('VITE_CONVEX_URL', '');
  vi.mocked(localStorage.getItem).mockImplementation((key) => key === 'theme' ? 'dark' : null);
  const root = document.createElement('div');
  root.id = 'root';
  document.body.append(root);
  await import('./main');
  render(mount.mock.calls[0][0] as ReactNode);
  expect(document.documentElement).toHaveClass('dark');
  expect(document.documentElement).not.toHaveClass('light');
  expect(screen.getByRole('status')).toHaveTextContent('Missing frontend config');
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss missing config warning' }));
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(document.documentElement).toHaveClass('dark');
  fireEvent.click(screen.getByRole('button', { name: 'Switch to light mode' }));
  expect(document.documentElement).toHaveClass('light');
  expect(document.documentElement).not.toHaveClass('dark');
});
