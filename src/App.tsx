import React, { useEffect, useMemo, useState } from 'react';
import HlsPlayer from './components/HlsPlayer';
import { DEFAULTS, SAMPLES } from './lib/samples';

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
  const gridTemplate = useMemo(() => ({
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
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

  return (
    <div style={{ padding: 16 }}>
      <h1 style={{ margin: '8px 0' }}>HLS Dashboard</h1>
      <p style={{ marginTop: 0, color: '#666' }}>Paste up to three HLS .m3u8 URLs and press Enter; quality can be set per player.</p>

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

      <div style={gridTemplate}>
        {urls.map((u, i) => (
          <div key={`card-${i}`} style={{ background: '#111', borderRadius: 8, padding: 8 }}>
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