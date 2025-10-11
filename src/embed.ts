import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import type { MetricsConfig } from './lib/metrics';

export type HlsDashMountOptions = {
  target: HTMLElement | string;
  configOverride?: Partial<MetricsConfig>;
  streams?: string[];
};

function resolveTarget(target: HTMLElement | string): HTMLElement {
  if (typeof target !== 'string') return target;
  const el = document.querySelector(target);
  if (!el) throw new Error('HlsDash: target not found');
  return el as HTMLElement;
}

export function mount(options: HlsDashMountOptions) {
  const el = resolveTarget(options.target);
  const root = ReactDOM.createRoot(el);
  // Optionally seed config overrides via localStorage
  if (options.configOverride) {
    try {
      const raw = localStorage.getItem('hls_dash_metrics_override');
      const base = raw ? JSON.parse(raw) : {};
      localStorage.setItem('hls_dash_metrics_override', JSON.stringify({ ...base, ...options.configOverride }));
      window.dispatchEvent(new CustomEvent('hls_dash_config_updated', { detail: { ...base, ...options.configOverride } }));
    } catch { /* ignore */ }
  }
  // Optionally seed streams
  if (options.streams && options.streams.length) {
    try { localStorage.setItem('hls_dash_urls', JSON.stringify(options.streams)); } catch { /* ignore */ }
  }
  root.render(React.createElement(React.StrictMode, null, React.createElement(App)));
  return {
    unmount: () => { try { root.unmount(); } catch { /* ignore */ } },
    setStreams: (urls: string[]) => { try { localStorage.setItem('hls_dash_urls', JSON.stringify(urls)); window.location.reload(); } catch { /* ignore */ } },
    on: (event: string, handler: (e: CustomEvent) => void) => { const h = handler as any; window.addEventListener('hls_dash_event', h); return () => window.removeEventListener('hls_dash_event', h); },
  };
}

// Expose globally for plug-and-play usage
;(function attachGlobal(){
  (window as any).HlsDash = { mount };
})();
