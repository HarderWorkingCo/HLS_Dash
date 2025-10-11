import React from 'react';
import { publishEvent } from '../lib/metrics';

type State = { hasError: boolean; message?: string };

export class ErrorBoundary extends React.Component<React.PropsWithChildren<{}>, State> {
  state: State = { hasError: false };
  static getDerivedStateFromError(err: any): State { return { hasError: true, message: String(err?.message || err) }; }
  componentDidCatch(error: any, info: any) {
    try { publishEvent('react.errorBoundary', { error: String(error?.message || error), stack: String(info?.componentStack || '') }); } catch { /* ignore */ }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: 16, color: '#e5e7eb' }}>
          <h2>Something went wrong.</h2>
          <div style={{ opacity: 0.8, fontSize: 13 }}>{this.state.message}</div>
        </div>
      );
    }
    return this.props.children as any;
  }
}
