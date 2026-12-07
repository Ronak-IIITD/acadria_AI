import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import AuthGate from '../AuthGate';

const clerk = vi.hoisted(() => ({
  auth: { isLoaded: false, isSignedIn: false, getToken: vi.fn() },
  user: { isLoaded: false, user: null as any },
}));

vi.mock('@clerk/react', () => ({
  useAuth: () => clerk.auth,
  useUser: () => clerk.user,
}));
vi.mock('../LandingPage', () => ({ default: ({ onGetStarted }: { onGetStarted: () => void }) => <button onClick={onGetStarted}>Landing page</button> }));
vi.mock('../Login', () => ({ default: () => <div>Login</div> }));
vi.mock('../AdminLogin', () => ({ default: () => null }));
vi.mock('../Onboarding', () => ({ default: () => <div>Onboarding</div> }));
vi.mock('../Dashboard', () => ({ default: () => <div>Dashboard</div> }));

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  clerk.auth.isLoaded = false;
  clerk.auth.isSignedIn = false;
  clerk.auth.getToken.mockReset();
  clerk.user.isLoaded = false;
  clerk.user.user = null;
});

afterEach(() => {
  cleanup();
  document.documentElement.classList.remove('light', 'dark');
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('leaves the selected root theme untouched through loading, landing, and login', async () => {
  document.documentElement.classList.add('dark');
  const { rerender } = render(<AuthGate />);
  expect(document.documentElement).toHaveClass('dark');
  expect(document.documentElement).not.toHaveClass('light');

  clerk.auth.isLoaded = true;
  clerk.user.isLoaded = true;
  await act(async () => rerender(<AuthGate />));
  expect(document.documentElement).toHaveClass('dark');
  fireEvent.click(screen.getByRole('button', { name: 'Landing page' }));
  expect(screen.getByText('Login')).toBeInTheDocument();
  expect(document.documentElement).toHaveClass('dark');
  expect(document.documentElement).not.toHaveClass('light');
});

it('remounts the view wrapper when navigating so the page transition replays', async () => {
  clerk.auth.isLoaded = true;
  clerk.user.isLoaded = true;
  const { container, rerender } = render(<AuthGate />);
  await act(async () => rerender(<AuthGate />));

  const landingView = container.querySelector('.app-view');
  expect(landingView).not.toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Landing page' }));

  expect(container.querySelector('.app-view')).not.toBe(landingView);
  expect(screen.getByText('Login')).toBeInTheDocument();
});

it('bounds unresolved startup with an actionable error, without bypassing auth', () => {
  const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {});
  render(<AuthGate />);

  act(() => vi.advanceTimersByTime(11_999));
  expect(screen.getByText('Loading Acadira AI...')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();

  act(() => vi.advanceTimersByTime(1));
  expect(screen.getByRole('alert')).toHaveTextContent('Sign-in is taking longer than expected');
  expect(screen.queryByText('Loading Acadira AI...')).not.toBeInTheDocument();
  expect(screen.queryByText('Landing page')).not.toBeInTheDocument();
  expect(screen.queryByText('Dashboard')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Reload and try again' }));
  expect(reload).toHaveBeenCalledOnce();
});

it.each(['auth', 'user'] as const)('waits for the %s hook before showing signed-out content', async (pending) => {
  clerk.auth.isLoaded = pending !== 'auth';
  clerk.user.isLoaded = pending !== 'user';
  const { rerender } = render(<AuthGate />);
  act(() => vi.advanceTimersByTime(12_000));
  expect(screen.getByRole('alert')).toBeInTheDocument();

  clerk.auth.isLoaded = true;
  clerk.user.isLoaded = true;
  await act(async () => rerender(<AuthGate />));
  expect(screen.getByText('Landing page')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('allows ordinary readiness before the timeout and cancels the fallback', async () => {
  const { rerender } = render(<AuthGate />);
  act(() => vi.advanceTimersByTime(1_000));
  clerk.auth.isLoaded = true;
  clerk.user.isLoaded = true;
  await act(async () => rerender(<AuthGate />));
  act(() => vi.advanceTimersByTime(12_000));
  expect(screen.getByText('Landing page')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(vi.getTimerCount()).toBe(0);
});

it('keeps a pending signed-in token guarded and recovers when it resolves', async () => {
  let resolveToken!: (token: string) => void;
  clerk.auth.isLoaded = true;
  clerk.auth.isSignedIn = true;
  clerk.auth.getToken.mockImplementation(() => new Promise<string>((resolve) => { resolveToken = resolve; }));
  clerk.user.isLoaded = true;
  clerk.user.user = { id: 'user-1', firstName: 'Ada', lastName: 'Lovelace', fullName: 'Ada Lovelace', emailAddresses: [] };
  render(<AuthGate />);
  act(() => vi.advanceTimersByTime(12_000));
  expect(screen.getByRole('alert')).toBeInTheDocument();
  expect(screen.queryByText('Dashboard')).not.toBeInTheDocument();

  await act(async () => resolveToken('session-token'));
  expect(screen.getByText('Dashboard')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('cleans up the startup timeout on unmount', () => {
  const { unmount } = render(<AuthGate />);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});
