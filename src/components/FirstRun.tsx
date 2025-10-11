import React, { useEffect, useState } from 'react';

const key = 'hls_dash_first_run_dismissed';

const FirstRun: React.FC<{ onPickDemo: (i: number) => void; onShowAdmin: () => void }> = ({ onPickDemo, onShowAdmin }) => {
  const [open, setOpen] = useState<boolean>(() => {
    try { return localStorage.getItem(key) !== '1'; } catch { return true; }
  });
  useEffect(() => { if (!open) try { localStorage.setItem(key, '1'); } catch { /* ignore */ } }, [open]);

  if (!open) return null;
  return (
    <div className="panel" style={{ padding: 12, marginBottom: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong>Welcome to HLS Dash</strong>
        <button onClick={() => setOpen(false)}>Dismiss</button>
      </div>
      <div style={{ color: '#a3a7ad', fontSize: 13, marginTop: 6 }}>
        Paste an HLS .m3u8 URL below or start with a demo stream. Open Admin to configure metrics, Slack, and Jira.
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
        <button onClick={() => { onPickDemo(0); setOpen(false); }}>Start Demo</button>
        <button onClick={onShowAdmin}>Open Admin</button>
      </div>
    </div>
  );
};

export default FirstRun;
