import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Something went wrong.' };
  }

  override render() {
    if (this.state.hasError) {
      let friendly = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message);
        if (parsed?.error) friendly = parsed.error;
      } catch {
        // Not JSON
      }

      return (
        <div className="min-h-screen flex items-center justify-center p-6">
          <div
            className="w-full max-w-md p-6"
            style={{
              background: 'var(--surface)',
              border: '1px solid var(--ink)',
              borderRadius: '2px',
            }}
          >
            <div className="porikkha-eyebrow mb-1">Error</div>
            <h1 className="porikkha-h2 mb-2">Unable to complete action</h1>
            <p className="text-sm mb-5" style={{ color: 'var(--muted)' }}>
              {friendly}
            </p>
            <button
              type="button"
              className="porikkha-btn"
              onClick={() => window.location.reload()}
            >
              Reload app
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
