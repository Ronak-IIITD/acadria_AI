import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Login from '../Login';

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
  });
  fireEvent.click(google);
  await waitFor(() => expect(openSignIn).toHaveBeenCalledTimes(2));
});

it('opens email sign-in and sign-up with supported fallback redirects', async () => {
  render(<Login onLogin={vi.fn()} onClose={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
  await waitFor(() => expect(openSignIn).toHaveBeenCalledWith({
    fallbackRedirectUrl: window.location.origin,
  }));
  fireEvent.click(screen.getByRole('button', { name: 'Sign up' }));
  fireEvent.click(screen.getByRole('button', { name: 'Create Account' }));
  await waitFor(() => expect(openSignUp).toHaveBeenCalledWith({
    fallbackRedirectUrl: window.location.origin,
  }));
});

it('shows Clerk errors and re-enables sign-in after failure', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  openSignIn.mockRejectedValue(new Error('Could not open sign-in'));
  render(<Login onLogin={vi.fn()} onClose={vi.fn()} />);
  const google = screen.getByRole('button', { name: 'Continue with Google' });
  fireEvent.click(google);
  expect(await screen.findByText('Could not open sign-in')).toBeInTheDocument();
  expect(google).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Sign In' })).toBeEnabled();
});
