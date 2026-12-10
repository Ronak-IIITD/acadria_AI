import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Login from '../Login';
import { clerkAppearance } from '../../lib/clerkAppearance';

const { openSignIn, openSignUp } = vi.hoisted(() => ({
  openSignIn: vi.fn(),
  openSignUp: vi.fn(),
}));
vi.mock('@clerk/react', () => ({
  useClerk: () => ({ openSignIn, openSignUp }),
}));

beforeEach(() => {
  openSignIn.mockReset();
  openSignUp.mockReset();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('allows retry after opening sign-in with a supported fallback redirect', async () => {
  render(<Login onLogin={vi.fn()} onClose={vi.fn()} />);
  const google = screen.getByRole('button', { name: 'Continue with Google' });
  fireEvent.click(google);
  await waitFor(() => expect(google).toBeEnabled());
  expect(screen.getByRole('button', { name: 'Sign In' })).toBeEnabled();
  expect(openSignIn).toHaveBeenCalledWith({
    fallbackRedirectUrl: window.location.origin,
    appearance: clerkAppearance,
  });
  fireEvent.click(google);
  await waitFor(() => expect(openSignIn).toHaveBeenCalledTimes(2));
});

it('opens email sign-in and sign-up with supported fallback redirects', async () => {
  render(<Login onLogin={vi.fn()} onClose={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
  await waitFor(() => expect(openSignIn).toHaveBeenCalledWith({
    fallbackRedirectUrl: window.location.origin,
    appearance: clerkAppearance,
  }));
  fireEvent.click(screen.getByRole('button', { name: 'Sign up' }));
  fireEvent.click(screen.getByRole('button', { name: 'Create Account' }));
  await waitFor(() => expect(openSignUp).toHaveBeenCalledWith({
    fallbackRedirectUrl: window.location.origin,
    appearance: clerkAppearance,
  }));
});

it('shows Clerk errors and re-enables sign-in after failure', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  openSignIn.mockRejectedValue(new Error('Could not open sign-in'));
  render(<Login onLogin={vi.fn()} onClose={vi.fn()} />);
  const google = screen.getByRole('button', { name: 'Continue with Google' });
  fireEvent.click(google);
  expect(await screen.findByText('Could not open sign-in')).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('Could not open sign-in');
  expect(google).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Sign In' })).toBeEnabled();
});

it('keeps Back and theme controls available without changing auth', () => {
  const onClose = vi.fn();
  render(<Login onLogin={vi.fn()} onClose={onClose} />);
  expect(screen.getByRole('button', { name: /Switch to .* mode/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Back to Home' }));
  expect(onClose).toHaveBeenCalledOnce();
  expect(openSignIn).not.toHaveBeenCalled();
  expect(openSignUp).not.toHaveBeenCalled();
});

it('uses shared theme variables and the installed Clerk appearance names', () => {
  expect(clerkAppearance.variables).toMatchObject({
    fontFamily: 'var(--font-sans)',
    fontFamilyButtons: 'var(--font-sans)',
    fontFamilyMono: 'var(--font-mono)',
    fontSize: '1rem',
    colorBackground: 'var(--color-bg-elevated)',
    colorForeground: 'var(--color-text-primary)',
    colorInput: 'var(--color-bg-primary)',
    colorInputForeground: 'var(--color-text-primary)',
    colorPrimary: 'var(--color-action)',
    colorPrimaryForeground: 'var(--color-on-action)',
    colorRing: 'var(--color-focus)',
  });
});
