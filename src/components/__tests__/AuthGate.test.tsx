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
vi.mock('../LandingPage', () => ({
  default: ({ onGetStarted }: { onGetStarted: () => void }) => (
    <main>
      <button onClick={onGetStarted}>Landing page</button>
    </main>
  ),
}));
vi.mock('../Login', () => ({ default: ({ onClose }: { onClose: () => void }) => <button onClick={onClose}>Login</button> }));
vi.mock('../Onboarding', () => ({ default: ({ onComplete }: { onComplete: () => void }) => <button onClick={onComplete}>Onboarding</button> }));
vi.mock('../Dashboard', () => ({ default: () => <div>Dashboard</div> }));

beforeEach(() => {
  vi.useFakeTimers();
  const stored = new Map<string, string>();
  vi.mocked(localStorage.getItem).mockReset().mockImplementation((key) => stored.get(key) ?? null);
  vi.mocked(localStorage.setItem).mockReset().mockImplementation((key, value) => { stored.set(key, value); });
  vi.mocked(localStorage.removeItem).mockReset().mockImplementation((key) => { stored.delete(key); });
  vi.mocked(localStorage.clear).mockReset().mockImplementation(() => stored.clear());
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

it('leaves the selected root theme untouched through startup, landing, and login', async () => {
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

it('keeps unsent work mounted across connectivity changes', () => {
  render(<AuthGate />);
  fireEvent.click(screen.getByText('Landing page'));
  const form = screen.getByText('Login');
  fireEvent(window, new Event('offline'));
  expect(screen.getByRole('status')).toHaveTextContent(/offline/i);
  fireEvent(window, new Event('online'));
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.getByText('Login')).toBe(form);
});

it('offers a safe home link for unknown destinations', () => {
  window.history.replaceState(null, '', '/missing-course');
  try {
    render(<AuthGate />);
    expect(screen.getByRole('link', { name: 'Return home' })).toHaveAttribute('href', '/');
    expect(screen.queryByText('Dashboard')).toBeNull();
  } finally {
    window.history.replaceState(null, '', '/');
  }
});

it('shows public content immediately without a startup spinner', () => {
  const { container } = render(<AuthGate />);
  expect(screen.getByRole('button', { name: 'Landing page' })).toBeInTheDocument();
  expect(screen.queryByText('Loading Acadira AI...')).not.toBeInTheDocument();
  expect(container.querySelector('.auth-spinner')).toBeNull();
  expect(screen.queryByText('Dashboard')).not.toBeInTheDocument();
  expect(screen.queryByText('Onboarding')).not.toBeInTheDocument();
});

it('bounds unresolved startup with an actionable notice without hiding public content or bypassing auth', () => {
  const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {});
  render(<AuthGate />);

  act(() => vi.advanceTimersByTime(11_999));
  expect(screen.getByText('Landing page')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();

  act(() => vi.advanceTimersByTime(1));
  expect(screen.getByRole('alert')).toHaveTextContent('Sign-in is taking longer than expected');
  expect(screen.queryByText('Loading Acadira AI...')).not.toBeInTheDocument();
  expect(screen.getByText('Landing page')).toBeInTheDocument();
  expect(screen.queryByText('Dashboard')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Reload and try again' }));
  expect(reload).toHaveBeenCalledOnce();
});

it.each(['auth', 'user'] as const)('keeps public content available while the %s hook is unresolved and recovers in place', async (pending) => {
  clerk.auth.isLoaded = pending !== 'auth';
  clerk.user.isLoaded = pending !== 'user';
  const { container, rerender } = render(<AuthGate />);
  const landing = screen.getByRole('button', { name: 'Landing page' });
  const view = container.querySelector('.app-view');
  act(() => vi.advanceTimersByTime(12_000));
  expect(screen.getByRole('alert')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Landing page' })).toBe(landing);

  clerk.auth.isLoaded = true;
  clerk.user.isLoaded = true;
  await act(async () => rerender(<AuthGate />));
  expect(screen.getByText('Landing page')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Landing page' })).toBe(landing);
  expect(container.querySelector('.app-view')).toBe(view);
});

it('opens login before identity is ready and preserves the choice when signed out', async () => {
  const { rerender } = render(<AuthGate />);
  fireEvent.click(screen.getByRole('button', { name: 'Landing page' }));
  const form = screen.getByRole('button', { name: 'Login' });
  act(() => vi.advanceTimersByTime(12_000));
  expect(screen.getByRole('alert')).toBeInTheDocument();
  expect(form).toBeInTheDocument();

  clerk.auth.isLoaded = true;
  clerk.user.isLoaded = true;
  await act(async () => rerender(<AuthGate />));
  expect(screen.getByRole('button', { name: 'Login' })).toBe(form);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  fireEvent.click(form);
  expect(screen.getByRole('button', { name: 'Landing page' })).toBeInTheDocument();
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

it.each(['auth', 'user'] as const)('does not synchronize a signed-in workspace while the %s hook is unresolved', async (pending) => {
  clerk.auth.isLoaded = pending !== 'auth';
  clerk.auth.isSignedIn = true;
  clerk.auth.getToken.mockResolvedValue('session-token');
  clerk.user.isLoaded = pending !== 'user';
  clerk.user.user = { id: 'user-1', firstName: 'Ada', lastName: 'Lovelace', emailAddresses: [] };
  const { rerender } = render(<AuthGate />);
  expect(screen.getByText('Landing page')).toBeInTheDocument();
  expect(clerk.auth.getToken).not.toHaveBeenCalled();
  expect(screen.queryByText('Dashboard')).not.toBeInTheDocument();
  expect(screen.queryByText('Onboarding')).not.toBeInTheDocument();

  vi.useRealTimers();
  clerk.auth.isLoaded = true;
  clerk.user.isLoaded = true;
  await act(async () => rerender(<AuthGate />));
  expect(await screen.findByText('Dashboard')).toBeInTheDocument();
});

it('keeps a pending signed-in token guarded and recovers when it resolves', async () => {
  let resolveToken!: (token: string) => void;
  clerk.auth.isLoaded = true;
  clerk.auth.isSignedIn = true;
  clerk.auth.getToken.mockImplementation(() => new Promise<string>((resolve) => { resolveToken = resolve; }));
  clerk.user.isLoaded = true;
  clerk.user.user = { id: 'user-1', firstName: 'Ada', lastName: 'Lovelace', fullName: 'Ada Lovelace', emailAddresses: [] };
  render(<AuthGate />);
  expect(screen.getByText('Landing page')).toBeInTheDocument();
  expect(screen.queryByText('Dashboard')).not.toBeInTheDocument();
  act(() => vi.advanceTimersByTime(12_000));
  expect(screen.getByRole('alert')).toBeInTheDocument();
  expect(screen.getByText('Landing page')).toBeInTheDocument();
  expect(screen.queryByText('Dashboard')).not.toBeInTheDocument();

  vi.useRealTimers();
  await act(async () => resolveToken('session-token'));
  expect(await screen.findByText('Dashboard')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(localStorage.getItem('clerk-token')).toBeNull();
  expect(localStorage.setItem).not.toHaveBeenCalledWith('clerk-token', expect.anything());
});

it('hides the previous workspace while the next account is synchronizing', async () => {
  vi.useRealTimers();
  clerk.auth.isLoaded = clerk.auth.isSignedIn = clerk.user.isLoaded = true;
  clerk.auth.getToken.mockResolvedValueOnce('session-token').mockReturnValue(new Promise(() => {}));
  clerk.user.user = { id: 'user-1', firstName: 'Ada', emailAddresses: [] };
  const { rerender } = render(<AuthGate />);
  expect(await screen.findByText('Dashboard')).toBeInTheDocument();
  clerk.user.user = { id: 'user-2', firstName: 'Bea', emailAddresses: [] };
  rerender(<AuthGate />);
  expect(screen.queryByText('Dashboard')).not.toBeInTheDocument();
});

it('does not restore a signed-out user when an older token request resolves', async () => {
  let resolveToken!: (token: string) => void;
  clerk.auth.isLoaded = true;
  clerk.auth.isSignedIn = true;
  clerk.auth.getToken.mockImplementation(() => new Promise<string>((resolve) => { resolveToken = resolve; }));
  clerk.user.isLoaded = true;
  clerk.user.user = { id: 'user-1', firstName: 'Ada', lastName: 'Lovelace', emailAddresses: [] };
  const { rerender } = render(<AuthGate />);

  clerk.auth.isSignedIn = false;
  clerk.user.user = null;
  await act(async () => rerender(<AuthGate />));
  await act(async () => resolveToken('stale-session-token'));

  expect(screen.getByText('Landing page')).toBeInTheDocument();
  expect(screen.queryByText('Dashboard')).not.toBeInTheDocument();
  expect(localStorage.getItem('clerk-token')).toBeNull();
});

it('waits for token synchronization before onboarding, then allows completion', async () => {
  let resolveToken!: (token: string) => void;
  clerk.auth.isLoaded = true;
  clerk.auth.isSignedIn = true;
  clerk.auth.getToken.mockImplementation(() => new Promise<string>((resolve) => { resolveToken = resolve; }));
  clerk.user.isLoaded = true;
  clerk.user.user = { id: 'new-user', firstName: null, lastName: null, emailAddresses: [] };
  render(<AuthGate />);
  expect(screen.getByText('Landing page')).toBeInTheDocument();
  expect(screen.queryByText('Onboarding')).not.toBeInTheDocument();
  await act(async () => resolveToken('new-session-token'));
  expect(screen.getByRole('button', { name: 'Onboarding' })).toBeInTheDocument();
  expect(screen.queryByText('Dashboard')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Onboarding' }));
  vi.useRealTimers();
  expect(await screen.findByText('Dashboard')).toBeInTheDocument();
});

it('discards stale admin credentials without sending them or opening a workspace', () => {
  const verify = vi.spyOn(globalThis, 'fetch');
  localStorage.setItem('admin_session', 'old');
  render(<AuthGate />);
  expect(localStorage.getItem('admin_session')).toBeNull();
  expect(verify).not.toHaveBeenCalled();
  expect(screen.queryByText('Dashboard')).not.toBeInTheDocument();
});

it('handles blocked browser storage while opening login', () => {
  vi.mocked(localStorage.removeItem).mockImplementation(() => { throw new Error('blocked'); });
  render(<AuthGate />);
  fireEvent.click(screen.getByRole('button', { name: 'Landing page' }));
  expect(screen.getByText('Login')).toBeInTheDocument();
});

it('keeps the workspace closed when both Clerk token requests fail', async () => {
  clerk.auth.isLoaded = clerk.auth.isSignedIn = clerk.user.isLoaded = true;
  clerk.auth.getToken.mockResolvedValue(null);
  clerk.user.user = { id: 'user-1', firstName: 'Ada' };
  await act(async () => { render(<AuthGate />); });
  expect(screen.queryByText('Dashboard')).toBeNull();
  expect(screen.getByRole('alert')).toBeInTheDocument();
});

it('removes the unused bearer token cache left by older builds', () => {
  localStorage.setItem('clerk-token', 'old-token');
  render(<AuthGate />);
  expect(localStorage.getItem('clerk-token')).toBeNull();
});

it('cleans up the startup timeout on unmount', () => {
  const { unmount } = render(<AuthGate />);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});
