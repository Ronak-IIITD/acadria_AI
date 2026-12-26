import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { useAuth, useUser } from '@clerk/react';
import { getClerkToken } from '../lib/clerkToken';
import { clearOnSignOut } from '../lib/studyStorage';
import LandingPage from './LandingPage';
import Login from './Login';
import Onboarding from './Onboarding';
import ThemeToggle from './ThemeToggle';

const Dashboard = lazy(() => import('./Dashboard'));

const AuthGate = () => {
  const [ownerId, setOwnerId] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authTimedOut, setAuthTimedOut] = useState(false);
  const [showLogin, setShowLogin] = useState(false);
  const [offline, setOffline] = useState(() => !navigator.onLine);
  useEffect(() => {
    const disconnected = () => setOffline(true);
    const connected = () => setOffline(false);
    window.addEventListener('offline', disconnected);
    window.addEventListener('online', connected);
    return () => {
      window.removeEventListener('offline', disconnected);
      window.removeEventListener('online', connected);
    };
  }, []);
  const [currentView, setCurrentView] = useState<'landing' | 'login' | 'onboarding' | 'dashboard'>('landing');

  const { isLoaded: isAuthLoaded, isSignedIn, getToken } = useAuth();
  const { user: clerkUser, isLoaded: isUserLoaded } = useUser();

  useEffect(() => {
    if (!authLoading) return;
    const timeout = window.setTimeout(() => setAuthTimedOut(true), 12_000);
    return () => window.clearTimeout(timeout);
  }, [authLoading]);

  const previousOwner = useRef<string | undefined>(undefined);
  useEffect(() => {
    try {
      localStorage.removeItem('clerk-token');
      localStorage.removeItem('admin_session');
    } catch {
      // Storage may be blocked. Never use cached credentials for authentication.
    }
  }, []);

  useEffect(() => {
    if (!isAuthLoaded || !isUserLoaded) {
      return;
    }
    const owner = isSignedIn ? clerkUser?.id : undefined;
    if (previousOwner.current && previousOwner.current !== owner) {
      clearOnSignOut(previousOwner.current);
    }
    previousOwner.current = owner;
    let active = true;
    const syncAuth = async () => {
      if (isSignedIn && clerkUser) {
        const token = await getClerkToken(getToken);
        if (!active) return;
        if (!token) {
          setOwnerId(null);
          setAuthLoading(true);
          setAuthTimedOut(true);
          return;
        }
        const isNewUser = !clerkUser.firstName && !clerkUser.lastName;
        setShowLogin(false);
        setOwnerId(clerkUser.id);
        setCurrentView(isNewUser ? 'onboarding' : 'dashboard');
      } else {
        setOwnerId(null);
        setCurrentView((view) => view === 'login' ? view : 'landing');
      }

      setAuthTimedOut(false);
      setAuthLoading(false);
    };

    syncAuth();
    return () => { active = false; };
  }, [isAuthLoaded, isUserLoaded, isSignedIn, clerkUser, getToken]);

  const handleGetStarted = () => {
    setShowLogin(true);
    setCurrentView('login');
  };

  const handleOnboardingComplete = () => {
    setCurrentView('dashboard');
  };


  const viewKey = showLogin ? 'login' : currentView;

  // Start each view at its top, bypassing the global smooth-scroll behavior.
  useEffect(() => {
    if (viewKey === 'landing' && window.location.hash) {
      const target = document.getElementById(window.location.hash.slice(1));
      if (target) {
        target.scrollIntoView?.({ behavior: 'instant' });
        return;
      }
    }
    if (window.scrollY === 0) return;
    const root = document.documentElement;
    const previous = root.style.scrollBehavior;
    root.style.scrollBehavior = 'auto';
    root.scrollTop = 0;
    document.body.scrollTop = 0;
    root.style.scrollBehavior = previous;
  }, [viewKey]);

  const ready = !authLoading && isAuthLoaded && isUserLoaded && isSignedIn && ownerId && clerkUser?.id === ownerId;

  if (!['/', '/index.html'].includes(window.location.pathname)) {
    return <main className="auth-shell auth-content">
      <section className="auth-panel">
        <h1>Page unavailable</h1>
        <p className="auth-intro">Check the address or return home to find your study materials.</p>
        <a className="auth-link" href="/">Return home</a>
      </section>
    </main>;
  }

  let content: ReactNode;
  if (showLogin) {
    content = (
        <Login 
          onLogin={() => setShowLogin(false)}
          onClose={() => {
            setShowLogin(false);
            setCurrentView('landing');
          }}
        />
    );
  } else if (ready && currentView === 'onboarding' && clerkUser) {
    content = (
      <Onboarding 
        user={clerkUser}
        onComplete={handleOnboardingComplete}
      />
    );
  } else if (ready && currentView === 'dashboard') {
    content = (
      <Suspense fallback={
        <div className="auth-shell">
          <header className="auth-toolbar auth-toolbar-end"><ThemeToggle /></header>
          <main className="auth-content"><p role="status">Opening your workspace...</p></main>
        </div>
      }>
        <Dashboard key={ownerId} />
      </Suspense>
    );
  } else {
    content = (
      <LandingPage onGetStarted={handleGetStarted} />
    );
  }

  // Remount on view change so the page-transition fade replays.
  return (
    <>
      {offline && <aside role="status" className="auth-config-notice">
        You’re offline. Keep this tab open and retry unsaved changes when you reconnect.
      </aside>}
      {authLoading && authTimedOut && (
        <aside role="alert" className="auth-config-notice">
          <strong>Sign-in is taking longer than expected.</strong>{' '}
          We couldn't connect to sign-in. Check your internet connection, then reload to try again.
          <button type="button" onClick={() => window.location.reload()} className="auth-link ml-3">
            Reload and try again
          </button>
        </aside>
      )}
      <div key={viewKey} className="app-view">{content}</div>
    </>
  );
};

export default AuthGate;
