import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { useAuth, useUser } from '@clerk/react';
import { getClerkToken } from '../lib/clerkToken';
import LandingPage from './LandingPage';
import Login from './Login';
import AdminLogin from './AdminLogin';
import Onboarding from './Onboarding';
import ThemeToggle from './ThemeToggle';
import type { User as AppUser } from '../types';

const Dashboard = lazy(() => import('./Dashboard'));

interface AuthGateProps {
  children?: React.ReactNode;
}

type AuthProvider = 'clerk' | null;

const AuthGate = ({ children }: AuthGateProps) => {
  const [user, setUser] = useState<AppUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authTimedOut, setAuthTimedOut] = useState(false);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [showLogin, setShowLogin] = useState(false);
  const [showAdminLogin, setShowAdminLogin] = useState(false);
  const [adminSession, setAdminSession] = useState<string | null>(null);
  const [currentView, setCurrentView] = useState<'landing' | 'login' | 'admin' | 'onboarding' | 'dashboard'>('landing');
  const [authProvider] = useState<AuthProvider>('clerk');

  const { isLoaded: isAuthLoaded, isSignedIn, getToken } = useAuth();
  const { user: clerkUser, isLoaded: isUserLoaded } = useUser();

  const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:8000';

  useEffect(() => {
    if (!authLoading) return;
    const timeout = window.setTimeout(() => setAuthTimedOut(true), 12_000);
    return () => window.clearTimeout(timeout);
  }, [authLoading]);

  useEffect(() => {
    const storedAdminSession = localStorage.getItem('admin_session');
    if (storedAdminSession) {
      verifyAdminSession(storedAdminSession);
    }
  }, []);

  useEffect(() => {
    if (!isAuthLoaded || !isUserLoaded) {
      return;
    }
    const syncAuth = async () => {
      if (isSignedIn && clerkUser) {
        const token = await getClerkToken(getToken);
        if (token) {
          localStorage.setItem('clerk-token', token);
        }
        const isNewUser = !clerkUser.firstName && !clerkUser.lastName;
        setNeedsOnboarding(isNewUser);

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
        setNeedsOnboarding(false);
        setCurrentView((view) => view === 'admin' || view === 'login' ? view : 'landing');
      }

      setAuthLoading(false);
    };

    syncAuth();
  }, [isAuthLoaded, isUserLoaded, isSignedIn, clerkUser, getToken]);

  const verifyAdminSession = async (sessionToken: string) => {
    try {
      const response = await fetch(`${BACKEND_URL}/api/admin/verify`, {
        headers: { 'Authorization': `Bearer ${sessionToken}` }
      });
      
      if (response.ok) {
        const data = await response.json();
        if (data.is_admin) {
          setAdminSession(sessionToken);
          setUser({
            name: 'Administrator',
            email: data.email,
            photoURL: undefined,
            uid: 'admin',
            isAdmin: true,
            plan: 'admin',
            privileges: data.privileges
          });
          setCurrentView('dashboard');
          setAuthLoading(false);
        }
      } else {
        localStorage.removeItem('admin_session');
      }
    } catch (error) {
      console.error('Admin verification failed:', error);
      localStorage.removeItem('admin_session');
    }
  };

  const handleAdminLogin = async (email: string, password: string) => {
    try {
      const response = await fetch(`${BACKEND_URL}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      
      const data = await response.json();
      
      if (data.success) {
        localStorage.setItem('admin_session', data.session_token);
        setAdminSession(data.session_token);
        setUser({
          name: 'Administrator',
          email: data.admin.email,
          photoURL: undefined,
          uid: 'admin',
          isAdmin: true,
          plan: 'admin',
          privileges: data.admin.privileges
        });
        setShowAdminLogin(false);
        setCurrentView('dashboard');
        return true;
      }
    } catch (error) {
      console.error('Admin login failed:', error);
    }
    return false;
  };

  const handleAdminLogout = async () => {
    if (adminSession) {
      try {
        await fetch(`${BACKEND_URL}/api/admin/logout`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${adminSession}` }
        });
      } catch (error) {
        console.error('Admin logout error:', error);
      }
    }
    localStorage.removeItem('admin_session');
    setAdminSession(null);
    setUser(null);
    setCurrentView('landing');
  };

  const handleGetStarted = () => {
    setShowLogin(true);
    setCurrentView('login');
  };

  const handleOnboardingComplete = () => {
    setNeedsOnboarding(false);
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
        onLogin={handleAdminLogin}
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
  } else if (!authLoading && currentView === 'dashboard' && user) {
    content = (
      <Suspense fallback={
        <div className="auth-shell">
          <header className="auth-toolbar auth-toolbar-end"><ThemeToggle /></header>
          <main className="auth-content"><p role="status">Opening your workspace...</p></main>
        </div>
      }>
        <Dashboard />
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
