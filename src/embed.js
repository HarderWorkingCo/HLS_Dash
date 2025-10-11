import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';

function resolveTarget(target) {
  if (typeof target !== 'string') return target;
  const el = document.querySelector(target);
  if (!el) throw new Error('HlsDash: target not found');
  return el;
}

export function mount(options) {
  const el = resolveTarget(options.target);
  const root = ReactDOM.createRoot(el);
  // Optionally seed config overrides via localStorage
  if (options.configOverride) {
    try {
      const raw = localStorage.getItem('hls_dash_metrics_override');
      const base = raw ? JSON.parse(raw) : {};
      localStorage.setItem('hls_dash_metrics_override', JSON.stringify({ ...base, ...options.configOverride }));
      window.dispatchEvent(new CustomEvent('hls_dash_config_updated', { detail: { ...base, ...options.configOverride } }));
    } catch {}
  }
  // Optionally seed streams
  if (options.streams && options.streams.length) {
    try { localStorage.setItem('hls_dash_urls', JSON.stringify(options.streams)); } catch {}
  }
  root.render(React.createElement(React.StrictMode, null, React.createElement(App)));
  return {
    unmount: () => { try { root.unmount(); } catch {} },
    setStreams: (urls) => { try { localStorage.setItem('hls_dash_urls', JSON.stringify(urls)); window.location.reload(); } catch {} },
    on: (event, handler) => { const h = handler; window.addEventListener('hls_dash_event', h); return () => window.removeEventListener('hls_dash_event', h); },
  };
}

// Expose globally for plug-and-play usage
(function attachGlobal(){
  window.HlsDash = { mount };
})();
