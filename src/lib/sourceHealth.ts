export type Health = {
  url: string;
  rttMsAvg: number;
  success: number;
  failure: number;
  lastOkTs?: number;
};

const map = new Map<string, Health>();

export async function head(url: string, timeoutMs = 5000): Promise<number> {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), timeoutMs);
  const t0 = performance.now();
  try {
    await fetch(url, { method: 'HEAD', signal: controller.signal, mode: 'no-cors' as any });
    const rtt = Math.max(1, Math.round(performance.now() - t0));
    record(url, true, rtt);
    return rtt;
  } catch {
    record(url, false, timeoutMs);
    return timeoutMs;
  } finally {
    clearTimeout(t);
  }
}

export function record(url: string, ok: boolean, rttMs: number) {
  const prev = map.get(url) || { url, rttMsAvg: rttMs, success: 0, failure: 0 } as Health;
  const alpha = 0.2;
  const rttMsAvg = ok ? (prev.rttMsAvg * (1 - alpha) + rttMs * alpha) : prev.rttMsAvg;
  const next: Health = {
    url,
    rttMsAvg,
    success: prev.success + (ok ? 1 : 0),
    failure: prev.failure + (ok ? 0 : 1),
    lastOkTs: ok ? Date.now() : prev.lastOkTs,
  };
  map.set(url, next);
}

export function get(url: string): Health | undefined { return map.get(url); }
export function rank(urls: string[]): string[] {
  return [...urls].sort((a, b) => {
    const A = map.get(a);
    const B = map.get(b);
    const sa = A ? (A.success - A.failure) : 0;
    const sb = B ? (B.success - B.failure) : 0;
    if (sa !== sb) return sb - sa;
    const ra = A?.rttMsAvg ?? 1e9;
    const rb = B?.rttMsAvg ?? 1e9;
    return ra - rb;
  });
}
