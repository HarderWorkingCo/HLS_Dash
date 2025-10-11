import React, { useEffect, useMemo, useState } from 'react';
import HlsPlayer from './components/HlsPlayer';

const DEFAULTS = [
  'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
  'https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8',
  // Replaced with reliable public stream
  'https://test-streams.mux.dev/pts_shift/master.m3u8',
];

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

  const samples = [
    'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    'https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8',
    'https://test-streams.mux.dev/pts_shift/master.m3u8',
    'https://test-streams.mux.dev/angel-one/hls/manifest.m3u8',
  ] as const;

  return (
    <div style={{ padding: 16 }}>
      <h1 style={{ margin: '8px 0' }}>HLS Dashboard</h1>
      <p style={{ marginTop: 0, color: '#666' }}>Paste up to three HLS .m3u8 URLs and press Enter; quality can be set per player.</p>

      <div style={{ display: 'flex', gap: 12, margin: '12px 0', flexWrap: 'wrap', alignItems: 'flex-end' }}>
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
              <select id={`sample-${i}`} value="" onChange={(e) => { const v = e.target.value; if (v) updateUrl(i, v); }}>
                <option value="">Select…</option>
                {samples.map((s) => (<option key={s} value={s}>{s.replace('https://', '')}</option>))}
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
            <HlsPlayer url={u} backups={backups[i]} provider={providers[i]} onError={(err) => setErrors((prev) => {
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