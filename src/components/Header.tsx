import React, { useEffect, useState } from 'react';
import { getMetricsStatus, getMetricsConfig } from '../lib/metrics';

const Pill: React.FC<React.PropsWithChildren<{ color?: string; title?: string }>> = ({ color = '#2a2f36', title, children }) => (
  <span title={title} style={{ background: color, color: '#cfd3da', borderRadius: 999, padding: '4px 10px', fontSize: 12, border: '1px solid var(--border)' }}>{children}</span>
);

const Header: React.FC = () => {
  const [status, setStatus] = useState(getMetricsStatus());
  const cfg0 = getMetricsConfig();
  const [tenant, setTenant] = useState<string | undefined>(cfg0?.tenant);
  const [ns, setNs] = useState<string | undefined>(cfg0?.namespace);
  const [brand, setBrand] = useState<{ name?: string; logoUrl?: string } | undefined>(cfg0?.brand);
  const [theme, setTheme] = useState<string>(() => { try { return localStorage.getItem('hls_dash_theme') || 'dark'; } catch { return 'dark'; } });
  useEffect(() => {
    const id = setInterval(() => setStatus(getMetricsStatus()), 3000);
  const onCfg = () => { const c = getMetricsConfig(); setTenant(c?.tenant); setNs(c?.namespace); setBrand(c?.brand); };
    window.addEventListener('hls_dash_config_updated', onCfg as any);
    return () => { clearInterval(id); window.removeEventListener('hls_dash_config_updated', onCfg as any); };
  }, []);
  const version = (window as any).__BUILD_SHA__ || 'dev';
  useEffect(() => {
    try { document.documentElement.setAttribute('data-theme', theme); localStorage.setItem('hls_dash_theme', theme); } catch { /* ignore */ }
  }, [theme]);
  return (
    <div className="statusbar" style={{ justifyContent: 'space-between' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {brand?.logoUrl && <img src={brand.logoUrl} alt="logo" style={{ height: 18, borderRadius: 4 }} />}
        <strong style={{ letterSpacing: 0.2 }}>{brand?.name || 'HLS Dash'}</strong>
        <Pill title="version">v{String(version).slice(0, 7)}</Pill>
        {tenant && <Pill title="tenant">tenant:{tenant}</Pill>}
        {ns && <Pill title="namespace">ns:{ns}</Pill>}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Pill title="metrics status" color={status.enabled ? '#123b22' : '#2a2f36'}>{status.enabled ? 'metrics:on' : 'metrics:off'}</Pill>
        {status.enabled && <span style={{ fontSize: 12, color: '#a9b1ba' }}>q:{status.queuedStatuses}/{status.queuedEvents}</span>}
        <button onClick={() => {
          try {
            const enabled = localStorage.getItem('hls_dash_admin') === '1';
            if (!enabled) localStorage.setItem('hls_dash_admin', '1');
            window.dispatchEvent(new CustomEvent('hls_dash_admin_toggle'));
          } catch { /* ignore */ }
        }}>Admin</button>
        <button onClick={() => setTheme(t => t === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? 'Light' : 'Dark'}</button>
      </div>
    </div>
  );
};

export default Header;
