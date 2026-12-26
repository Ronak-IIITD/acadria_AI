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
  expect(screen.queryByText(/google|email/i)).not.toBeInTheDocument();
  const signIn = screen.getByRole('button', { name: 'Sign in' });
  fireEvent.click(signIn);
  await waitFor(() => expect(signIn).toBeEnabled());
  expect(openSignIn).toHaveBeenCalledWith({
    fallbackRedirectUrl: window.location.origin,
    appearance: clerkAppearance,
  });
  fireEvent.click(signIn);
  await waitFor(() => expect(openSignIn).toHaveBeenCalledTimes(2));
});

it('opens registration directly and leaves session handling to AuthGate', async () => {
  const onLogin = vi.fn();
  render(<Login onLogin={onLogin} onClose={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled();
  expect(screen.getByRole('button', { name: /Opening/ })).toBeDisabled();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Create account' })).toBeEnabled());
  await waitFor(() => expect(openSignUp).toHaveBeenCalledWith({
    fallbackRedirectUrl: window.location.origin,
    appearance: clerkAppearance,
  }));
  expect(openSignIn).not.toHaveBeenCalled();
  expect(onLogin).not.toHaveBeenCalled();
});

it.each([
  ['Sign in', openSignIn, 'sign-in'],
  ['Create account', openSignUp, 'registration'],
] as const)('announces a safe error and restores focus for %s retry', async (label, open, action) => {
  open.mockRejectedValueOnce(new Error('Private provider details'));
  render(<Login onLogin={vi.fn()} onClose={vi.fn()} />);
  const button = screen.getByRole('button', { name: label });
  fireEvent.click(button);
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent(`We couldn’t open ${action}. Check your connection and try again.`);
  expect(alert).not.toHaveTextContent('Private provider details');
  expect(button).toHaveFocus();
  expect(button).toBeEnabled();
  fireEvent.click(button);
  await waitFor(() => expect(button).toBeEnabled());
  expect(open).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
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
