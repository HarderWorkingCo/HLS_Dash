export type AdItem = {
  id: string;
  type: 'video';
  src: string; // can be direct MP4 or HLS .m3u8
  duration?: number; // seconds, best-effort
  clickUrl?: string;
  notes?: string;
};

export type AdCache = {
  ads: AdItem[];
};

let cache: AdItem[] | null = null;

export async function loadAds(): Promise<AdItem[]> {
  if (cache) return cache;
  try {
    // Allow override via metrics config (admin can set custom adsUrl)
    let url = 'ad-cache.json';
    try {
      const mod = await import('./metrics');
      const cfg = (mod as any).getMetricsConfig?.();
      if (cfg?.adsUrl && typeof cfg.adsUrl === 'string' && cfg.adsUrl.trim()) {
        url = cfg.adsUrl;
      }
    } catch { /* ignore */ }
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error('failed to load ad-cache');
    const data = (await res.json()) as AdCache;
    cache = (data?.ads || []).filter(a => a && a.src);
  } catch {
    cache = [];
  }
  return cache!;
}

export function cycleAds(list: AdItem[]): IterableIterator<AdItem> {
  let i = 0;
  return {
    [Symbol.iterator]() { return this; },
    next() {
      if (list.length === 0) return { done: true, value: undefined } as any;
      const value = list[i % list.length];
      i++;
      return { done: false, value };
    }
  } as any;
}
