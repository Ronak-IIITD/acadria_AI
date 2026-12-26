import { useEffect, useRef, useState } from 'react';
import { useClerk } from '@clerk/react';
import { ArrowLeft } from 'lucide-react';
import BrandLogo from './BrandLogo';
import ThemeToggle from './ThemeToggle';
import type { User } from '../types';
import { clerkAppearance } from '../lib/clerkAppearance';

interface LoginProps {
  onLogin: (user: User) => void;
  onClose: () => void;
}

type Action = 'sign-in' | 'registration';

export default function Login({ onClose }: LoginProps) {
  const { openSignIn, openSignUp } = useClerk();
  const [pending, setPending] = useState<Action | null>(null);
  const [failed, setFailed] = useState<Action | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (failed) trigger.current?.focus();
  }, [failed]);

  const openAuth = async (action: Action, button: HTMLButtonElement) => {
    trigger.current = button;
    setPending(action);
    setFailed(null);
    try {
      const open = action === 'sign-in' ? openSignIn : openSignUp;
      await open({ fallbackRedirectUrl: window.location.origin, appearance: clerkAppearance });
    } catch {
      setFailed(action);
    } finally {
      setPending(null);
    }
  };

  return (
    <div className="auth-shell">
      <header className="auth-toolbar">
        <button type="button" onClick={onClose} className="auth-back">
          <ArrowLeft size={18} aria-hidden="true" />
          Back to Home
        </button>
        <ThemeToggle />
      </header>
      <main className="auth-content">
        <section className="auth-panel" aria-labelledby="login-title" aria-busy={!!pending}>
          <div className="auth-brand"><BrandLogo /></div>
          <h1 id="login-title">Welcome back</h1>
          <p className="auth-intro">Sign in to return to your documents, notes, and conversations.</p>
          <div className="auth-login-actions">
            {failed && (
              <div role="alert" className="auth-error">
                We couldn’t open {failed}. Check your connection and try again.
              </div>
            )}
            <button
              type="button"
              onClick={event => openAuth('sign-in', event.currentTarget)}
              disabled={!!pending}
              className="auth-button auth-button-primary"
            >
              {pending === 'sign-in' ? 'Opening sign-in…' : 'Sign in'}
            </button>
            <button
              type="button"
              onClick={event => openAuth('registration', event.currentTarget)}
              disabled={!!pending}
              className="auth-button auth-button-secondary"
            >
              {pending === 'registration' ? 'Opening registration…' : 'Create account'}
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}
