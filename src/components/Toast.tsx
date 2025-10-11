import React, { createContext, useContext, useMemo, useState } from 'react';

type ToastItem = { id: number; text: string };
// Simple toast provider (no external deps)
const Ctx = createContext<{ push: (text: string) => void } | null>(null);

export const ToastProvider: React.FC<React.PropsWithChildren<{}>> = ({ children }) => {
  const [items, setItems] = useState<ToastItem[]>([]);
  const api = useMemo(() => ({
    push(text: string) {
      const id = Date.now() + Math.random();
      setItems((prev) => [...prev, { id, text }]);
      setTimeout(() => setItems((prev) => prev.filter((t) => t.id !== id)), 2200);
    }
  }), []);
  try { (window as any).__toast = api; } catch { /* ignore */ }
  return (
    <Ctx.Provider value={api}>
      {children}
      <div style={{ position: 'fixed', right: 12, bottom: 12, display: 'flex', flexDirection: 'column', gap: 8, zIndex: 100 }}>
        {items.map(t => (
          <div key={t.id} className="panel" style={{ padding: '8px 10px', maxWidth: 360 }}>{t.text}</div>
        ))}
      </div>
    </Ctx.Provider>
  );
};

export function useToast() {
  const v = useContext(Ctx);
  if (!v) return { push: (_: string) => {} };
  return v;
}
