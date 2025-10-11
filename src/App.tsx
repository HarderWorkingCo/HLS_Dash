import React, { useEffect, useMemo, useState } from 'react';
import HlsPlayer from './components/HlsPlayer';
import { DEFAULTS, SAMPLES } from './lib/samples';
import { getMetricsConfig, saveMetricsOverride, clearMetricsOverride, reloadMetricsConfig } from './lib/metrics';

const usePersistedUrls = (key: string, fallback: string[]) => {
  const [urls, setUrls] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.every((x) => typeof x === 'string')) {
        return parsed;
      }
      return fallback;
    } catch {
      return fallback;
    }
  });
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(urls)); } catch (e) { console.warn('persist failed', e); }
  }, [key, urls]);
  return [urls, setUrls] as const;
};

const App: React.FC = () => {
  const [urls, setUrls] = usePersistedUrls('hls_dash_urls', DEFAULTS);
  const [errors, setErrors] = useState<(string | null)[]>([null, null, null]);
  const [backups, setBackups] = useState<string[]>(['', '', '']);
  const [providers, setProviders] = useState<string[]>(['', '', '']);
  const [autoplay, setAutoplay] = useState<boolean>(true);
  const [muted, setMuted] = useState<boolean>(true);
  const [llMode, setLlMode] = useState<boolean>(false);
  const [liveSync, setLiveSync] = useState<number>(6);
  const [startLowest, setStartLowest] = useState<boolean>(false);
  const [showApiMgr, setShowApiMgr] = useState<boolean>(false);
  const [adminEnabled, setAdminEnabled] = useState<boolean>(false);

  // Admin gating: ?admin=1 or localStorage flag 'hls_dash_admin=1'
  useEffect(() => {
    try {
      const u = new URL(window.location.href);
      const q = u.searchParams.get('admin');
      const ls = window.localStorage;
      const lsFlag = ls.getItem('hls_dash_admin');
      const enabled = (q && (q === '1' || q.toLowerCase() === 'true')) || lsFlag === '1';
      setAdminEnabled(!!enabled);
    } catch {
      setAdminEnabled(false);
    }
  }, []);
  const gridTemplate = useMemo(() => ({
    display: 'grid',
  gridTemplateColumns: 'repeat(3, minmax(320px, 1fr))',
    gap: 16,
    alignItems: 'start' as const,
  }), []);

  const updateUrl = (i: number, v: string) => {
    setUrls((prev) => {
      const next = [...prev];
      next[i] = v;
      return next;
    });
    setErrors((prev) => {
      const next = [...prev];
      next[i] = null; // clear error on change
      return next;
    });
  };

  const updateBackups = (i: number, v: string) => {
    setBackups((prev) => {
      const next = [...prev];
      next[i] = v;
      return next;
    });
  };

  const updateProvider = (i: number, v: string) => {
    setProviders((prev) => {
      const next = [...prev];
      next[i] = v;
      return next;
    });
  };

  const resetDefaults = () => {
    setUrls([...DEFAULTS]);
  setErrors([null, null, null]);
  setBackups(['', '', '']);
  setProviders(['', '', '']);
  };

  const onPickSample = (i: number, url: string) => {
    const sample = SAMPLES.find(s => s.url === url);
    updateUrl(i, url);
    if (sample?.backups?.length) updateBackups(i, sample.backups.join(', '));
    if (sample?.provider) updateProvider(i, sample.provider);
  };

  const AdminApiManager: React.FC = () => {
    const cfg = getMetricsConfig() || { enabled: false };
    const [enabled, setEnabled] = useState<boolean>(!!cfg.enabled);
    const [ingest, setIngest] = useState<string>(cfg.apiUrl || '');
    const [ns, setNs] = useState<string>(cfg.namespace || 'HLS_Dash');
    const [tenant, setTenant] = useState<string>(cfg.tenant || 'demo');
    const [jiraUrl, setJiraUrl] = useState<string>(cfg.jira?.apiUrl || '');
  const [jiraThresh, setJiraThresh] = useState<string>(cfg.jira?.threshold || 'critical');
  const [jiraAuth, setJiraAuth] = useState<string>(cfg.jira?.authHeader || '');
    const [adsUrl, setAdsUrl] = useState<string>(cfg.adsUrl || '');
  const [controlUrl, setControlUrl] = useState<string>((cfg as any)?.controlPlaneWebhookUrl || '');

    const save = async () => {
      saveMetricsOverride({
        enabled,
        apiUrl: ingest || undefined,
        namespace: ns || undefined,
        tenant: tenant || undefined,
        adsUrl: adsUrl || undefined,
  controlPlaneWebhookUrl: controlUrl || undefined,
        jira: { enabled: true, apiUrl: jiraUrl || undefined, threshold: jiraThresh as any, authHeader: jiraAuth || undefined },
      });
      await reloadMetricsConfig();
      alert('API config saved for this browser (localStorage).');
    };
    const clear = () => {
      clearMetricsOverride();
      alert('Local overrides cleared. Reloading config...');
      reloadMetricsConfig().then(() => window.location.reload());
    };
    return (
      <div style={{ border: '1px solid #333', borderRadius: 8, padding: 12, background: '#0b0b0b', marginBottom: 12 }}>
        <h3 style={{ marginTop: 0 }}>API Manager (Admin)</h3>
        <p style={{ color: '#888', fontSize: 12, marginTop: 0 }}>Local-only overrides. For demo use. Do not store secrets here.</p>
        <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ width: 120, color: '#bbb', fontSize: 12 }}>Metrics Enabled</span>
            <input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} />
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ width: 120, color: '#bbb', fontSize: 12 }}>Ingest URL</span>
            <input value={ingest} onChange={e => setIngest(e.target.value)} placeholder="https://.../ingest" style={{ flex: 1, padding: '6px 8px' }} />
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ width: 120, color: '#bbb', fontSize: 12 }}>Namespace</span>
            <input value={ns} onChange={e => setNs(e.target.value)} placeholder="HLS_Dash" style={{ flex: 1, padding: '6px 8px' }} />
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ width: 120, color: '#bbb', fontSize: 12 }}>Tenant</span>
            <input value={tenant} onChange={e => setTenant(e.target.value)} placeholder="demo" style={{ flex: 1, padding: '6px 8px' }} />
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ width: 120, color: '#bbb', fontSize: 12 }}>Jira API URL</span>
            <input value={jiraUrl} onChange={e => setJiraUrl(e.target.value)} placeholder="https://.../jira" style={{ flex: 1, padding: '6px 8px' }} />
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ width: 120, color: '#bbb', fontSize: 12 }}>Jira Threshold</span>
            <select value={jiraThresh} onChange={e => setJiraThresh(e.target.value)} style={{ flex: 1, padding: '6px 8px' }}>
              <option value="low">low</option>
              <option value="medium">medium</option>
              <option value="high">high</option>
              <option value="critical">critical</option>
            </select>
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ width: 120, color: '#bbb', fontSize: 12 }}>Jira Auth Header</span>
            <input value={jiraAuth} onChange={e => setJiraAuth(e.target.value)} placeholder="Basic ... or Bearer ... (demo only)" style={{ flex: 1, padding: '6px 8px' }} />
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ width: 120, color: '#bbb', fontSize: 12 }}>Ads URL</span>
            <input value={adsUrl} onChange={e => setAdsUrl(e.target.value)} placeholder="/ad-cache.json or https://..." style={{ flex: 1, padding: '6px 8px' }} />
          </label>
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
          <button onClick={save}>Save</button>
          <button onClick={clear}>Clear Overrides</button>
        </div>
        <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', marginTop: 8 }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ width: 120, color: '#bbb', fontSize: 12 }}>Control Webhook</span>
            <input value={controlUrl} onChange={e => setControlUrl(e.target.value)} placeholder="https://.../control" style={{ flex: 1, padding: '6px 8px' }} />
          </label>
        </div>
      </div>
    );
  };

  return (
    <div style={{ padding: 16 }}>
      <h1 style={{ margin: '8px 0' }}>HLS Dashboard</h1>
      <p style={{ marginTop: 0, color: '#666' }}>Paste up to three HLS .m3u8 URLs and press Enter; quality can be set per player.</p>

      {adminEnabled && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10 }}>
          <button onClick={() => setShowApiMgr((s) => !s)}>{showApiMgr ? 'Hide' : 'Show'} API Manager</button>
          <span style={{ color: '#888', fontSize: 12 }}>Admin tools enabled (query ?admin=1 or localStorage hls_dash_admin=1)</span>
        </div>
      )}

      {adminEnabled && showApiMgr && <AdminApiManager />}

      <div style={{ display: 'flex', gap: 12, margin: '12px 0', flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <label style={{ fontSize: 12, color: '#666' }}>Autoplay</label>
          <input type="checkbox" checked={autoplay} onChange={(e) => setAutoplay(e.target.checked)} />
          <label style={{ fontSize: 12, color: '#666' }}>Muted</label>
          <input type="checkbox" checked={muted} onChange={(e) => setMuted(e.target.checked)} />
          <label style={{ fontSize: 12, color: '#666' }}>LL-HLS</label>
          <input type="checkbox" checked={llMode} onChange={(e) => setLlMode(e.target.checked)} />
          <label style={{ fontSize: 12, color: '#666' }}>Live Sync (s)</label>
          <input type="number" min={2} max={30} value={liveSync} onChange={(e) => setLiveSync(parseInt(e.target.value || '6', 10))} style={{ width: 70 }} />
          <label style={{ fontSize: 12, color: '#666' }}>Start Lowest</label>
          <input type="checkbox" checked={startLowest} onChange={(e) => setStartLowest(e.target.checked)} />
        </div>
        {urls.map((u, i) => (
          <div key={`input-${u}-${i}`} style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 320 }}>
            <label style={{ fontSize: 12, color: '#666' }}>Stream {i + 1} URL</label>
            <input
              value={u}
              onChange={(e) => updateUrl(i, e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') updateUrl(i, (e.target as HTMLInputElement).value); }}
              placeholder="https://.../index.m3u8"
              style={{ padding: '8px 10px', width: '100%' }}
            />
            <label style={{ fontSize: 12, color: '#666' }}>Backups (comma-separated)</label>
            <input
              value={backups[i]}
              onChange={(e) => updateBackups(i, e.target.value)}
              placeholder="https://primary/manifest.m3u8, https://secondary/manifest.m3u8"
              style={{ padding: '8px 10px', width: '100%' }}
            />
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <label htmlFor={`sample-${i}`} style={{ fontSize: 12, color: '#666' }}>Sample:</label>
              <select id={`sample-${i}`} value="" onChange={(e) => { const v = e.target.value; if (v) onPickSample(i, v); }}>
                <option value="">Select…</option>
                {SAMPLES.map((s) => (<option key={s.url} value={s.url}>{s.name}</option>))}
              </select>
              <label htmlFor={`provider-${i}`} style={{ fontSize: 12, color: '#666' }}>Provider:</label>
              <select id={`provider-${i}`} value={providers[i]} onChange={(e) => updateProvider(i, e.target.value)}>
                <option value="">(none)</option>
                <option value="aws-mediapackage">AWS MediaPackage</option>
                <option value="other">Other</option>
              </select>
            </div>
            {errors[i] && (
              <span style={{ color: '#b30000', fontSize: 12 }}>Last error: {errors[i]}</span>
            )}
          </div>
        ))}
        <button onClick={resetDefaults} style={{ height: 32, padding: '0 10px' }}>Reset Defaults</button>
      </div>

    <div style={{ ...gridTemplate, gridAutoRows: '1fr' }}>
        {urls.map((u, i) => (
      <div key={`card-${i}`} style={{ background: '#111', borderRadius: 8, padding: 8, display: 'flex', flexDirection: 'column', height: '100%' }}>
            <HlsPlayer url={u} backups={backups[i]} provider={providers[i]} autoPlay={autoplay} muted={muted} lowLatencyMode={llMode} liveSyncDuration={liveSync} startAtLowest={startLowest} onError={(err) => setErrors((prev) => {
              const next = [...prev];
              if (err === null) {
                next[i] = null;
              } else {
                let msg: string = '';
                if (typeof err === 'string') msg = err;
                else if ((err as any)?.message) msg = String((err as any).message);
                else if (err instanceof Error) msg = err.message;
                else {
                  try { msg = JSON.stringify(err, Object.getOwnPropertyNames(err as object).length ? undefined : null); } catch { msg = Object.prototype.toString.call(err); }
                }
                next[i] = msg;
              }
              return next;
            })} />
          </div>
        ))}
      </div>
    </div>
  );
};

export default App;