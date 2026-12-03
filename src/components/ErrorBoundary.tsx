import React, { Component, ErrorInfo, ReactNode } from 'react';
import ThemeToggle from './ThemeToggle';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null };
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo);
    this.setState({ errorInfo });
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div className="auth-shell">
        <header className="auth-toolbar auth-toolbar-end"><ThemeToggle /></header>
        <main className="auth-content">
        <section className="auth-panel" role="alert" aria-labelledby="error-title">
          <div className="auth-mark">
            <svg
              className="w-8 h-8"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
              />
            </svg>
          </div>
          <h2 id="error-title">
            Something went wrong
          </h2>
          <p className="auth-intro">
            An unexpected error occurred. Please try again or refresh the page.
          </p>
          {import.meta.env.DEV && this.state.error && (
            <details className="auth-error-details">
              <summary className="cursor-pointer font-medium mb-2" style={{ color: 'var(--color-text-primary)' }}>
                Error Details
              </summary>
              <pre>
                {this.state.error.toString()}
                {this.state.errorInfo?.componentStack}
              </pre>
            </details>
          )}
          <div className="flex flex-wrap gap-3">
            <button
              onClick={this.handleRetry}
              className="auth-button auth-button-primary"
            >
              Try Again
            </button>
            <button
              onClick={() => window.location.reload()}
              className="auth-button auth-button-secondary"
            >
              Refresh Page
            </button>
          </div>
        </section>
        </main>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
