import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import AdminLogin from '../AdminLogin';

afterEach(cleanup);

it('preserves the hosted admin sign-in path and Back action', () => {
  const onCancel = vi.fn();
  render(<AdminLogin onLogin={vi.fn()} onCancel={onCancel} />);
  expect(screen.getByRole('button', { name: /Switch to .* mode/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Sign in with Clerk' }));
  expect(window.location.pathname).toBe('/admin/sign-in');
  fireEvent.click(screen.getByRole('button', { name: 'Back to App' }));
  expect(onCancel).toHaveBeenCalledOnce();
  window.history.replaceState({}, '', '/');
});
