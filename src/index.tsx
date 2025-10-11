import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles/tokens.css';
import { publishEvent } from './lib/metrics';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider } from './components/Toast';
import { getMetricsConfig } from './lib/metrics';

// Global error capture for enterprise observability
window.addEventListener('error', (e) => {
  try { publishEvent('global.error', { message: e.message, filename: (e as any).filename, lineno: (e as any).lineno, colno: (e as any).colno }); } catch { /* ignore */ }
});
window.addEventListener('unhandledrejection', (e) => {
  try { publishEvent('global.unhandledRejection', { reason: (e as any).reason?.message || String((e as any).reason) }); } catch { /* ignore */ }
});

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Failed to find the root element');
const root = ReactDOM.createRoot(rootElement);

root.render(
  <React.StrictMode>
    <ToastProvider>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </ToastProvider>
  </React.StrictMode>
);

try {
  const b = getMetricsConfig()?.brand;
  if (b?.name) document.title = b.name;
} catch { /* ignore */ }
