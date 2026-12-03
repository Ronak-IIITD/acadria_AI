import { useState } from 'react';
import { Lock, Shield, ArrowLeft, Eye, EyeOff } from 'lucide-react';
import ThemeToggle from './ThemeToggle';

interface AdminLoginProps {
  onLogin: (email: string, password: string) => Promise<boolean>;
  onCancel: () => void;
}

const AdminLogin = ({ onLogin, onCancel }: AdminLoginProps) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    const success = await onLogin(email, password);
    
    if (!success) {
      setError('Invalid admin credentials. Please try again.');
    }
    
    setLoading(false);
  };

  return (
    <div className="auth-shell">
      <header className="auth-toolbar">
        <button
          onClick={onCancel}
          className="auth-back"
        >
          <ArrowLeft size={18} aria-hidden="true" />
          Back to App
        </button>
        <ThemeToggle />
      </header>
      <main className="auth-content">
      <section className="auth-panel" aria-labelledby="admin-title">
        <Shield className="auth-mark" size={36} aria-hidden="true" />
        <h1 id="admin-title">Admin Access</h1>
        <p className="auth-intro">Sign in with your organization's Clerk account to continue.</p>

        {error && (
          <div role="alert" className="auth-error mb-6">
            <p>{error}</p>
          </div>
        )}

        <div>
            <p className="mb-6">
              Your account must have the admin role assigned by your organization.
            </p>
            <button
              onClick={() => window.location.href = '/admin/sign-in'}
              className="auth-button auth-button-primary w-full"
            >
              Sign in with Clerk
            </button>
          </div>

        <div className="auth-footer">
          <p>
            This area is monitored and logged.
            <br />
            Unauthorized access is prohibited.
          </p>
        </div>
      </section>
      </main>
    </div>
  );
};

export default AdminLogin;
