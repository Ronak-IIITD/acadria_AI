import { useState } from 'react';
import { useClerk, type ClerkProviderProps } from '@clerk/react';
import { ArrowLeft, FileText, MessageSquareText, Layers } from 'lucide-react';
import AIBookIcon from './icons/AIBookIcon';
import ThemeToggle from './ThemeToggle';
import type { User } from '../types';

export const clerkAppearance = {
  variables: {
    fontFamily: 'var(--font-sans)',
    fontFamilyButtons: 'var(--font-sans)',
    fontFamilyMono: 'var(--font-mono)',
    fontSize: '1rem',
    borderRadius: '0.625rem',
    colorPrimary: 'var(--color-action)',
    colorPrimaryForeground: 'var(--color-on-action)',
    colorBackground: 'var(--color-bg-elevated)',
    colorForeground: 'var(--color-text-primary)',
    colorMuted: 'var(--color-bg-secondary)',
    colorMutedForeground: 'var(--color-text-secondary)',
    colorNeutral: 'var(--color-text-primary)',
    colorInput: 'var(--color-bg-primary)',
    colorInputForeground: 'var(--color-text-primary)',
    colorBorder: 'var(--color-border-medium)',
    colorRing: 'var(--color-focus)',
    colorDanger: 'var(--color-error)',
    colorSuccess: 'var(--color-success)',
    colorWarning: 'var(--color-warning)',
    colorModalBackdrop: 'var(--color-bg-primary)',
  },
  elements: {
    card: { boxShadow: 'none', border: '1px solid var(--color-border-light)' },
    headerTitle: { fontFamily: 'var(--font-heading)', fontWeight: 600 },
    formButtonPrimary: {
      background: 'var(--color-action)',
      color: 'var(--color-on-action)',
      boxShadow: 'none',
      '&:hover': { background: 'var(--color-action-hover)' },
      '&:focus-visible': { outline: '2px solid var(--color-focus)', outlineOffset: '3px' },
    },
    footer: { background: 'var(--color-bg-secondary)', backgroundImage: 'none' },
  },
} satisfies NonNullable<ClerkProviderProps['appearance']>;

interface LoginProps {
  onLogin: (user: User) => void;
  onClose: () => void;
}

const Login = ({ onClose }: LoginProps) => {
  const [isSignUp, setIsSignUp] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { openSignIn, openSignUp } = useClerk();

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError('');
    try {
      await openSignIn({
        fallbackRedirectUrl: window.location.origin,
        appearance: clerkAppearance,
      });
    } catch (err: any) {
      console.error('❌ Clerk sign-in error:', err);
      setError(err?.message || 'Failed to sign in');
    } finally {
      setLoading(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      if (isSignUp) {
        await openSignUp({
          fallbackRedirectUrl: window.location.origin,
          appearance: clerkAppearance,
        });
      } else {
        await openSignIn({
          fallbackRedirectUrl: window.location.origin,
          appearance: clerkAppearance,
        });
      }
    } catch (err: any) {
      console.error('Clerk auth error:', err);
      setError(err?.message || 'Authentication failed');
    } finally {
      setLoading(false);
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
      <main className="auth-content auth-login-layout">
      <aside className="auth-story" aria-labelledby="auth-story-title">
        <div className="auth-brand"><AIBookIcon className="h-8 w-8" /><span>Acadira AI</span></div>
        <h2 id="auth-story-title">Your notes.<br />A clearer path<br />forward.</h2>
        <p>Keep your material, your questions, and your next revision in one focused space.</p>
        <ul className="auth-story-path">
          <li><FileText size={19} aria-hidden="true" /><span>Your own study material</span></li>
          <li><MessageSquareText size={19} aria-hidden="true" /><span>Room for every question</span></li>
          <li><Layers size={19} aria-hidden="true" /><span>Practice that builds on your notes</span></li>
        </ul>
        <span className="auth-story-close">Your material. Your pace. Your way to learn.</span>
      </aside>
      <section className="auth-panel" aria-labelledby="login-title" aria-busy={loading}>
        <div className="auth-brand"><AIBookIcon className="h-8 w-8" /><span>Acadira AI</span></div>
        <h1 id="login-title">{isSignUp ? 'Create Account' : 'Welcome back'}</h1>
        <p className="auth-intro">
          {isSignUp ? 'Bring your study materials together and make room for better learning.' : 'Sign in to return to your documents, notes, and conversations.'}
        </p>
        
        <button
          onClick={handleGoogleSignIn}
          disabled={loading}
          className="auth-button auth-button-secondary w-full"
        >
          <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
            <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
            <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
          </svg>
          Continue with Google
        </button>

        <div className="auth-divider"><span>or continue with email</span></div>

        <form onSubmit={handleEmailAuth} className="space-y-4">
          {error && (
            <div role="alert" className="auth-error">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="auth-button auth-button-primary w-full"
          >
            {loading ? 'Please wait...' : (isSignUp ? 'Create Account' : 'Sign In')}
          </button>
        </form>

        <div className="auth-footer">
          <p>
            {isSignUp ? 'Already have an account?' : "Don't have an account?"}{' '}
            <button
              onClick={() => {
                setIsSignUp(!isSignUp);
                setError('');
              }}
              className="auth-link"
            >
              {isSignUp ? 'Sign in' : 'Sign up'}
            </button>
          </p>
        </div>
      </section>
      </main>
    </div>
  );
};

export default Login;
