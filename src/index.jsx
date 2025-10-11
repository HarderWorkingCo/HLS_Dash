import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './styles/tokens.css';
import { publishEvent, getMetricsConfig } from './lib/metrics';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider } from './components/Toast';

// Global error capture for enterprise observability
window.addEventListener('error', (e) => {
  try { publishEvent('global.error', { message: e.message, filename: e.filename, lineno: e.lineno, colno: e.colno }); } catch {}
});
window.addEventListener('unhandledrejection', (e) => {
  try { publishEvent('global.unhandledRejection', { reason: (e.reason && e.reason.message) || String(e.reason) }); } catch {}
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
  const b = getMetricsConfig() && getMetricsConfig().brand;
  if (b && b.name) document.title = b.name;
} catch {}
