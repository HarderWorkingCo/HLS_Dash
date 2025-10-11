import React, { useEffect, useState } from 'react';

type Evt = { ts: number; type: string; data?: any };

const pill = (text: string, color: string) => (
  <span style={{ background: color, color: '#111', borderRadius: 6, padding: '2px 6px', fontSize: 12, marginRight: 6 }}>{text}</span>
);

export const StatusBar: React.FC = () => {
  const [mode, setMode] = useState<'live'|'slate_brb'|'ad'|'unknown'>('unknown');
  const [failovers, setFailovers] = useState<number>(0);
  const [last, setLast] = useState<string>('');

  useEffect(() => {
    const onEvt = (e: any) => {
      const ev: Evt = e.detail;
      setLast(`${new Date(ev.ts).toLocaleTimeString()} • ${ev.type}`);
      if (ev.type === 'program.output') setMode(ev.data?.mode || 'unknown');
      if (ev.type === 'failover') setFailovers((n) => n + 1);
    };
    window.addEventListener('hls_dash_event', onEvt as any);
    return () => window.removeEventListener('hls_dash_event', onEvt as any);
  }, []);

  return (
    <div style={{ position: 'sticky', top: 0, zIndex: 50, display: 'flex', alignItems: 'center', gap: 8, background: '#0c0c0d', color: '#e5e7eb', padding: '6px 10px', borderBottom: '1px solid #1b1b1c' }}>
      {pill(`mode: ${mode}`, mode==='live'?'#9fe6a0':mode==='ad'?'#ffd27f':'#8ecaff')}
      {pill(`failovers: ${failovers}`, '#d1d5db')}
      <span style={{ fontSize: 12, opacity: 0.85 }}>last: {last}</span>
    </div>
  );
};

export default StatusBar;
