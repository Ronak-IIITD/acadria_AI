import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { useAuth, useUser } from '@clerk/react';
import { getClerkToken } from '../lib/clerkToken';
import { verifyAdminSession } from '../services/adminSession';
import LandingPage from './LandingPage';
import Login from './Login';
import AdminLogin from './AdminLogin';
import Onboarding from './Onboarding';
import ThemeToggle from './ThemeToggle';
import type { User as AppUser } from '../types';

const Dashboard = lazy(() => import('./Dashboard'));

const AuthGate = () => {
  const [user, setUser] = useState<AppUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authTimedOut, setAuthTimedOut] = useState(false);
  const [showLogin, setShowLogin] = useState(false);
  const [showAdminLogin, setShowAdminLogin] = useState(false);
  const [currentView, setCurrentView] = useState<'landing' | 'login' | 'admin' | 'onboarding' | 'dashboard'>('landing');

  const { isLoaded: isAuthLoaded, isSignedIn, getToken } = useAuth();
  const { user: clerkUser, isLoaded: isUserLoaded } = useUser();

  useEffect(() => {
    if (!authLoading) return;
    const timeout = window.setTimeout(() => setAuthTimedOut(true), 12_000);
    return () => window.clearTimeout(timeout);
  }, [authLoading]);

  useEffect(() => {
    // Older builds cached a bearer token that no request consumer needs.
    localStorage.removeItem('clerk-token');
    const storedAdminSession = localStorage.getItem('admin_session');
    if (!storedAdminSession) return;
    const controller = new AbortController();
    verifyAdminSession(storedAdminSession, controller.signal).then((admin) => {
      if (controller.signal.aborted) return;
      if (!admin) {
        localStorage.removeItem('admin_session');
        return;
      }
      setUser(admin);
      setCurrentView('dashboard');
      setAuthLoading(false);
    }).catch((error) => {
      if (controller.signal.aborted) return;
      console.error('Admin verification failed:', error);
      localStorage.removeItem('admin_session');
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!isAuthLoaded || !isUserLoaded) {
      return;
    }
    let active = true;
    const syncAuth = async () => {
      if (isSignedIn && clerkUser) {
        await getClerkToken(getToken);
        if (!active) return;
        const isNewUser = !clerkUser.firstName && !clerkUser.lastName;

        const appUser: AppUser = {
          name: clerkUser.fullName || clerkUser.emailAddresses[0]?.emailAddress?.split('@')[0] || 'User',
          email: clerkUser.emailAddresses[0]?.emailAddress || '',
          photoURL: clerkUser.imageUrl || undefined,
          uid: clerkUser.id,
          isAdmin: false,
          plan: 'free'
        };

        setShowLogin(false);
        setShowAdminLogin(false);
        setUser(appUser);
        setCurrentView(isNewUser ? 'onboarding' : 'dashboard');
      } else {
        localStorage.removeItem('clerk-token');
        setUser(null);
        setCurrentView((view) => view === 'admin' || view === 'login' ? view : 'landing');
      }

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


  const viewKey = showAdminLogin ? 'admin' : showLogin ? 'login' : currentView;

  // Start each view at its top, bypassing the global smooth-scroll behavior.
  useEffect(() => {
    if (window.scrollY === 0) return;
    const root = document.documentElement;
    const previous = root.style.scrollBehavior;
    root.style.scrollBehavior = 'auto';
    root.scrollTop = 0;
    document.body.scrollTop = 0;
    root.style.scrollBehavior = previous;
  }, [viewKey]);

  let content: ReactNode;
  if (showAdminLogin) {
    content = (
      <AdminLogin 
        onCancel={() => {
          setShowAdminLogin(false);
          setCurrentView('landing');
        }}
      />
    );
  } else if (showLogin) {
    content = (
        <Login 
          onLogin={() => setShowLogin(false)}
          onClose={() => {
            setShowLogin(false);
            setCurrentView('landing');
          }}
        />
    );
  } else if (!authLoading && currentView === 'onboarding' && clerkUser) {
    content = (
      <Onboarding 
        user={clerkUser}
        onComplete={handleOnboardingComplete}
      />
    );
  } else if (!authLoading && currentView === 'dashboard' && user &&
    (user.isAdmin || (isAuthLoaded && isUserLoaded && isSignedIn && clerkUser?.id === user.uid))) {
    content = (
      <Suspense fallback={
        <div className="auth-shell">
          <header className="auth-toolbar auth-toolbar-end"><ThemeToggle /></header>
          <main className="auth-content"><p role="status">Opening your workspace...</p></main>
        </div>
      }>
        <Dashboard key={user.uid} />
      </Suspense>
    );
  } else {
    content = (
      <LandingPage
        onGetStarted={handleGetStarted}
        onAdminLogin={() => {
          setShowAdminLogin(true);
          setCurrentView('admin');
        }}
      />
    );
  }

  // Remount on view change so the page-transition fade replays.
  return (
    <>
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
