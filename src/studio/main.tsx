import React from 'react';
import ReactDOM from 'react-dom/client';
import '../styles/theme.css';
import '../styles/studio.css';
import { StudioApp } from './StudioApp';

class StudioErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            minHeight: '100vh',
            background: '#0b0d13',
            color: '#f8fafc',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            padding: 24,
            fontFamily: '-apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif',
          }}
        >
          <strong style={{ fontSize: 16 }}>Wosix Studio 遇到界面渲染异常</strong>
          <pre
            style={{
              maxWidth: 680,
              whiteSpace: 'pre-wrap',
              background: '#181c28',
              border: '1px solid rgba(255,255,255,0.1)',
              borderRadius: 10,
              padding: 12,
              fontSize: 12,
              color: '#fca5a5',
            }}
          >
            {this.state.error.message}
          </pre>
          <button
            className="studio-cta-btn"
            onClick={() => {
              this.setState({ error: null });
              window.location.reload();
            }}
          >
            重新加载工作台
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <StudioErrorBoundary>
      <StudioApp />
    </StudioErrorBoundary>
  </React.StrictMode>
);
