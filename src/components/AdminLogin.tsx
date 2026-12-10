import { Shield, ArrowLeft } from 'lucide-react';
import ThemeToggle from './ThemeToggle';

interface AdminLoginProps {
  onCancel: () => void;
}

const AdminLogin = ({ onCancel }: AdminLoginProps) => {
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
