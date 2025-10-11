import React, { useEffect, useMemo, useState } from 'react';
import StatusBar from './components/StatusBar';
import Header from './components/Header';
import FirstRun from './components/FirstRun';
import HlsPlayer from './components/HlsPlayer';
import { DEFAULTS, SAMPLES } from './lib/samples';
import { getMetricsConfig, saveMetricsOverride, clearMetricsOverride, reloadMetricsConfig, exportTelemetryNdjson } from './lib/metrics';
import { useToast } from './components/Toast';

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
  const [errors, setErrors] = useState<(string | null)[]>(() => Array(Math.max(1, urls.length)).fill(null));
  const [backups, setBackups] = useState<string[]>(() => Array(Math.max(1, urls.length)).fill(''));
  const [providers, setProviders] = useState<string[]>(() => Array(Math.max(1, urls.length)).fill(''));
  const [autoplay, setAutoplay] = useState<boolean>(true);
  const [muted, setMuted] = useState<boolean>(true);
  const [llMode, setLlMode] = useState<boolean>(false);
  const [liveSync, setLiveSync] = useState<number>(6);
  const [startLowest, setStartLowest] = useState<boolean>(false);
  const [filterSamplesByProvider, setFilterSamplesByProvider] = useState<boolean>(() => {
    try { return localStorage.getItem('hls_dash_filter_by_provider') === '1'; } catch { return false; }
  });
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
  const gridTemplate = useMemo(() => ({ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16, alignItems: 'start' as const }), []);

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
    setErrors(Array(DEFAULTS.length).fill(null));
    setBackups(Array(DEFAULTS.length).fill(''));
    setProviders(Array(DEFAULTS.length).fill(''));
  };

  const addStream = () => {
    setUrls((prev) => [...prev, '']);
    setErrors((prev) => [...prev, null]);
    setBackups((prev) => [...prev, '']);
    setProviders((prev) => [...prev, '']);
  };

  const removeStream = (i: number) => {
    setUrls((prev) => prev.filter((_, idx) => idx !== i));
    setErrors((prev) => prev.filter((_, idx) => idx !== i));
    setBackups((prev) => prev.filter((_, idx) => idx !== i));
    setProviders((prev) => prev.filter((_, idx) => idx !== i));
  };

  const onPickSample = (i: number, url: string) => {
    const sample = SAMPLES.find(s => s.url === url);
    updateUrl(i, url);
    if (sample?.backups?.length) updateBackups(i, sample.backups.join(', '));
  // Preserve existing provider unless not set; do not override user choice silently
  if (!providers[i] && sample?.provider) updateProvider(i, sample.provider);
  };

  // Simple profiles in localStorage
  const PROFILES_KEY = 'hls_dash_profiles_v1';
  const [profileName, setProfileName] = useState('');
  const [profiles, setProfiles] = useState<{ name: string; urls: string[]; backups: string[]; providers: string[] }[]>(() => {
    try { return JSON.parse(localStorage.getItem(PROFILES_KEY) || '[]'); } catch { return []; }
  });
  const saveProfile = () => {
    const name = profileName.trim() || `profile-${Date.now()}`;
    const entry = { name, urls, backups, providers };
    const next = [...profiles.filter(p => p.name !== name), entry];
    setProfiles(next);
    try { localStorage.setItem(PROFILES_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  };
  const loadProfile = (name: string) => {
    const p = profiles.find(x => x.name === name);
    if (!p) return;
    setUrls(p.urls); setBackups(p.backups); setProviders(p.providers); setErrors(Array(p.urls.length).fill(null));
  };
  const deleteProfile = (name: string) => {
    const next = profiles.filter(p => p.name !== name);
    setProfiles(next);
    try { localStorage.setItem(PROFILES_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  };
  const exportProfile = (name?: string) => {
    const p = name ? profiles.find(x => x.name === name) : undefined;
    const data = p || { name: profileName || `profile-${Date.now()}`, urls, backups, providers };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `${data.name}.hlsdash.profile.json`; a.click();
    URL.revokeObjectURL(url);
  };
  const importProfile = () => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'application/json';
    inp.onchange = async () => {
      const file = (inp.files && inp.files[0]) || null; if (!file) return;
      const text = await file.text();
      try {
        const json = JSON.parse(text);
        if (Array.isArray(json?.urls) && Array.isArray(json?.backups) && Array.isArray(json?.providers)) {
          setUrls(json.urls); setBackups(json.backups); setProviders(json.providers); setErrors(Array(json.urls.length).fill(null));
          setProfileName(json.name || '');
        } else {
          alert('Invalid profile format');
        }
      } catch {
        alert('Invalid profile JSON');
      }
    };
    inp.click();
  };

  const AdminApiManager: React.FC = () => {
    const toast = useToast();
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
    const [ticketApi, setTicketApi] = useState<string>((cfg as any)?.ticketing?.apiUrl || '');
    const [ticketAuth, setTicketAuth] = useState<string>((cfg as any)?.ticketing?.authHeader || '');
    const [ticketProject, setTicketProject] = useState<string>((cfg as any)?.ticketing?.project || '');
    const [storeType, setStoreType] = useState<string>((cfg as any)?.metricsStore?.type || 'none');
      const [storeEndpoint, setStoreEndpoint] = useState<string>((cfg as any)?.metricsStore?.endpoint || '');
    const [slackHook, setSlackHook] = useState<string>((cfg as any)?.slack?.webhookUrl || '');
    const [teamsHook, setTeamsHook] = useState<string>((cfg as any)?.teams?.webhookUrl || '');
    const [notifyTitle, setNotifyTitle] = useState<string>('HLS_Dash Notification');
    const [notifyBody, setNotifyBody] = useState<string>('Stream alert or update');

    const save = async () => {
      saveMetricsOverride({
        enabled,
        apiUrl: ingest || undefined,
        namespace: ns || undefined,
        tenant: tenant || undefined,
        adsUrl: adsUrl || undefined,
  controlPlaneWebhookUrl: controlUrl || undefined,
        jira: { enabled: true, apiUrl: jiraUrl || undefined, threshold: jiraThresh as any, authHeader: jiraAuth || undefined },
        ticketing: { apiUrl: ticketApi || undefined, authHeader: ticketAuth || undefined, project: ticketProject || undefined },
  metricsStore: { type: (storeType as any) || 'none', endpoint: storeEndpoint || undefined },
  slack: { webhookUrl: slackHook || undefined },
  teams: { webhookUrl: teamsHook || undefined },
      });
  await reloadMetricsConfig();
  toast.push('Overrides saved');
    };
    const exportOverrides = () => {
      try {
        const raw = localStorage.getItem('hls_dash_metrics_override');
        const blob = new Blob([raw || '{}'], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = `hls_dash_config_${Date.now()}.json`; a.click();
        URL.revokeObjectURL(url);
      } catch { /* no-op */ }
    };
    const importOverrides = async () => {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.accept = 'application/json';
      inp.onchange = async () => {
        const file = (inp.files && inp.files[0]) || null;
        if (!file) return;
        const text = await file.text();
        try {
          const json = JSON.parse(text);
          // store as full override and apply immediately
          localStorage.setItem('hls_dash_metrics_override', JSON.stringify(json));
          await reloadMetricsConfig();
          alert('Overrides imported. Reloading…');
          window.location.reload();
  } catch {
          alert('Invalid JSON file.');
        }
      };
      inp.click();
    };
    const clear = () => {
  clearMetricsOverride();
  toast.push('Overrides cleared; reloading');
      reloadMetricsConfig().then(() => window.location.reload());
    };
    const sendNotification = async () => {
      const title = (notifyTitle || 'HLS_Dash Notification').trim();
      const body = (notifyBody || '').trim();
      const text = body ? `${title}\n\n${body}` : title;
      let ok = false;
      try { if (slackHook) { await fetch(slackHook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) }); ok = true; } } catch { /* ignore */ }
      try { if (teamsHook) { await fetch(teamsHook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) }); ok = true; } } catch { /* ignore */ }
      toast.push(ok ? 'Notification sent' : 'No webhook configured');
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
            <span style={{ width: 120, color: '#bbb', fontSize: 12 }}>Store Type</span>
            <select value={storeType} onChange={e => setStoreType(e.target.value)} style={{ flex: 1, padding: '6px 8px' }}>
              <option value="none">none</option>
              <option value="cloudwatch">cloudwatch</option>
              <option value="opensearch">opensearch</option>
              <option value="clickhouse">clickhouse</option>
              <option value="s3">s3</option>
            </select>
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ width: 120, color: '#bbb', fontSize: 12 }}>Store Endpoint</span>
            <input value={storeEndpoint} onChange={e => setStoreEndpoint(e.target.value)} placeholder="https://..." style={{ flex: 1, padding: '6px 8px' }} />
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
            <span style={{ width: 120, color: '#bbb', fontSize: 12 }}>Slack Webhook</span>
            <input value={slackHook} onChange={e => setSlackHook(e.target.value)} placeholder="https://hooks.slack.com/services/..." style={{ flex: 1, padding: '6px 8px' }} />
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ width: 120, color: '#bbb', fontSize: 12 }}>Teams Webhook</span>
            <input value={teamsHook} onChange={e => setTeamsHook(e.target.value)} placeholder="https://outlook.office.com/webhook/..." style={{ flex: 1, padding: '6px 8px' }} />
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ width: 120, color: '#bbb', fontSize: 12 }}>Ads URL</span>
            <input value={adsUrl} onChange={e => setAdsUrl(e.target.value)} placeholder="/ad-cache.json or https://..." style={{ flex: 1, padding: '6px 8px' }} />
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ width: 120, color: '#bbb', fontSize: 12 }}>Ticket API</span>
            <input value={ticketApi} onChange={e => setTicketApi(e.target.value)} placeholder="https://.../tickets" style={{ flex: 1, padding: '6px 8px' }} />
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ width: 120, color: '#bbb', fontSize: 12 }}>Ticket Auth</span>
            <input value={ticketAuth} onChange={e => setTicketAuth(e.target.value)} placeholder="Bearer ... (demo)" style={{ flex: 1, padding: '6px 8px' }} />
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ width: 120, color: '#bbb', fontSize: 12 }}>Ticket Project</span>
            <input value={ticketProject} onChange={e => setTicketProject(e.target.value)} placeholder="OPS" style={{ flex: 1, padding: '6px 8px' }} />
          </label>
        </div>
        <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', marginTop: 8 }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ width: 120, color: '#bbb', fontSize: 12 }}>Control Webhook</span>
            <input value={controlUrl} onChange={e => setControlUrl(e.target.value)} placeholder="https://.../control" style={{ flex: 1, padding: '6px 8px' }} />
          </label>
        </div>
        {/* Notification Builder */}
        <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px dashed #222', display: 'grid', gap: 8, gridTemplateColumns: '1fr' }}>
          <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <span style={{ width: 120, color: '#bbb', fontSize: 12 }}>Notify Title</span>
              <input value={notifyTitle} onChange={e => setNotifyTitle(e.target.value)} placeholder="Title" style={{ flex: 1, padding: '6px 8px' }} />
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <span style={{ width: 120, color: '#bbb', fontSize: 12 }}>Notify Body</span>
              <input value={notifyBody} onChange={e => setNotifyBody(e.target.value)} placeholder="Message body" style={{ flex: 1, padding: '6px 8px' }} />
            </label>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button onClick={sendNotification}>Send Notification</button>
            <button onClick={async () => { try { if (teamsHook) await fetch(teamsHook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'HLS_Dash demo: Teams test ping' }) }); toast.push('Teams test sent'); } catch { toast.push('Teams test failed'); } }}>Test Teams</button>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          <button onClick={save}>Save</button>
          <button onClick={clear}>Clear Overrides</button>
          <button onClick={async () => { try { if (slackHook) await fetch(slackHook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'HLS_Dash demo: Slack test ping' }) }); toast.push('Slack test sent'); } catch { toast.push('Slack test failed'); } }}>Test Slack</button>
          <button onClick={() => { exportOverrides(); toast.push('Overrides exported'); }}>Export Overrides</button>
          <button onClick={() => { importOverrides(); }}>Import Overrides</button>
          <button onClick={() => { exportTelemetryNdjson({ filename: `telemetry_${Date.now()}.ndjson` }); toast.push('Telemetry exported'); }}>Export Telemetry (NDJSON)</button>
          <button onClick={async () => {
            const payload = { ts: Date.now(), demo: true };
            const headers: Record<string, string> = { 'Content-Type': 'application/json' };
            try { if (ingest) await fetch(ingest, { method: 'POST', headers, body: JSON.stringify({ ...payload, kind: 'ingest.ping' }) }); } catch { /* ignore */ }
            try { if (controlUrl) await fetch(controlUrl, { method: 'POST', headers, body: JSON.stringify({ ...payload, kind: 'control.ping' }) }); } catch { /* ignore */ }
            try { if (jiraUrl) await fetch(jiraUrl, { method: 'POST', headers, body: JSON.stringify({ ...payload, kind: 'jira.ping' }) }); } catch { /* ignore */ }
            try { if (ticketApi) await fetch(ticketApi, { method: 'POST', headers, body: JSON.stringify({ ...payload, kind: 'ticket.ping' }) }); } catch { /* ignore */ }
            try { if (storeEndpoint) await fetch(storeEndpoint, { method: 'POST', headers, body: JSON.stringify({ ...payload, kind: 'store.ping' }) }); } catch { /* ignore */ }
            toast.push('Demo test requests sent');
          }}>Test Endpoints (Demo)</button>
        </div>
      </div>
    );
  };

  // Parse share link on load (?streams=base64(json))
  useEffect(() => {
    try {
      const u = new URL(window.location.href);
      const q = u.searchParams.get('streams');
      if (q) {
        const json = JSON.parse(atob(q));
        if (Array.isArray(json?.urls) && Array.isArray(json?.backups) && Array.isArray(json?.providers)) {
          setUrls(json.urls); setBackups(json.backups); setProviders(json.providers); setErrors(Array(json.urls.length).fill(null));
        }
      }
    } catch { /* ignore */ }
  }, []);

  const shareLink = () => {
    try {
      const payload = { urls, backups, providers };
      const b64 = btoa(JSON.stringify(payload));
      const u = new URL(window.location.href);
      u.searchParams.set('streams', b64);
      navigator.clipboard?.writeText(u.toString());
      try { (window as any).__toast?.push?.('Share link copied'); } catch { /* ignore */ }
    } catch { try { (window as any).__toast?.push?.('Failed to generate link'); } catch { /* ignore */ } }
  };

  useEffect(() => {
    const onToggle = () => { setAdminEnabled(true); setShowApiMgr(s => !s); };
    window.addEventListener('hls_dash_admin_toggle', onToggle as any);
    return () => window.removeEventListener('hls_dash_admin_toggle', onToggle as any);
  }, []);

  return (
    <div style={{ padding: 0 }}>
  <Header />
  <StatusBar />
  <FirstRun onPickDemo={(i) => { const s = SAMPLES[i]; if (!s) return; setUrls([s.url, ...urls.slice(1)]); if (s.backups?.length) setBackups([s.backups.join(', '), ...backups.slice(1)]); }} onShowAdmin={() => setShowApiMgr(true)} />
      <div style={{ padding: 16 }}>
  <h1 style={{ margin: '8px 0' }}>HLS Dashboard</h1>
  <p style={{ marginTop: 0, color: '#666' }}>Paste one or more HLS .m3u8 URLs and press Enter; quality can be set per player.</p>

      {adminEnabled && showApiMgr && (
        <div className="section-controls">
          <AdminApiManager />
        </div>
      )}

  <div className="panel section-inputs" style={{ display: 'flex', gap: 12, margin: '12px 0', padding: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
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
          <label style={{ fontSize: 12, color: '#666' }}>Filter samples by provider</label>
          <input type="checkbox" checked={filterSamplesByProvider} onChange={(e) => { const on = e.target.checked; setFilterSamplesByProvider(on); try { localStorage.setItem('hls_dash_filter_by_provider', on ? '1' : '0'); } catch { /* ignore */ } }} />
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
                {(function(){
                  const p = providers[i];
                  const list = (filterSamplesByProvider && p) ? SAMPLES.filter(s => (s.provider||'') === p) : SAMPLES;
                  const opts = (list.length ? list : SAMPLES);
                  return opts.map(s => (<option key={s.url} value={s.url}>{s.name}</option>));
                })()}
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
            <div>
              <button onClick={() => removeStream(i)} disabled={urls.length <= 1}>Remove</button>
            </div>
          </div>
        ))}
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button onClick={addStream} style={{ height: 32, padding: '0 10px' }}>Add Stream</button>
          <button onClick={resetDefaults} style={{ height: 32, padding: '0 10px' }}>Reset Defaults</button>
        </div>
  </div>

  <div className="section-profiles" style={{ ...gridTemplate, gridAutoRows: '1fr' }}>
        <div className="toolbar" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input value={profileName} onChange={(e) => setProfileName(e.target.value)} placeholder="Profile name" style={{ padding: '6px 8px' }} />
          <button onClick={saveProfile}>Save Profile</button>
          <select value="" onChange={(e) => { const v = e.target.value; if (v) loadProfile(v); }}>
            <option value="">Load…</option>
            {profiles.map(p => <option key={p.name} value={p.name}>{p.name}</option>)}
          </select>
          <button onClick={() => { if (profileName) deleteProfile(profileName); }}>Delete Profile</button>
          <button onClick={() => exportProfile(profileName || undefined)}>Export</button>
          <button onClick={importProfile}>Import</button>
          <button onClick={shareLink}>Share Link</button>
        </div>
        {urls.map((u, i) => (
      <div key={`card-${i}`} className="panel" style={{ padding: 8, display: 'flex', flexDirection: 'column', height: '100%' }}>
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
    </div>
  );
};

export default App;