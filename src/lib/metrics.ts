export type StreamStatus = {
  ts: number;
  url: string;
  sourceIndex: number; // 0 primary, >0 backup
  provider?: string;
  bufferSec: number;
  bitrateKbps: number;
  droppedFrames: number;
  decodedFrames: number;
  liveLatency?: number;
  lastError?: string | null;
  qualityScore: number; // 0..100
  qualityLevel: 'red' | 'orange' | 'green';
};

export type MetricsConfig = {
  enabled: boolean;
  apiUrl?: string;
  apiKey?: string;
  namespace?: string;
  tenant?: string;
  adsUrl?: string; // optional override for ads cache JSON
  controlPlaneWebhookUrl?: string; // optional: program.output webhook
  operatorId?: string; // optional operator id for auditing
  // Ticketing & orchestration endpoints (scaffold/demo-friendly)
  ticketing?: {
    apiUrl?: string;
    authHeader?: string;
    project?: string;
    defaultSeverity?: 'low' | 'medium' | 'high' | 'critical';
  };
  controlPlane?: {
    webhookUrl?: string; // alternative field
    // optional: CDN/packager mock endpoints
    cdnPurgeUrl?: string;
    setSlateUrl?: string;
    setAdUrl?: string;
  };
  metricsStore?: {
    type?: 'cloudwatch' | 'opensearch' | 'clickhouse' | 's3' | 'none';
    endpoint?: string; // write target (demo-safe)
  };
  jira?: {
    enabled?: boolean;
    apiUrl?: string; // separate endpoint to trigger Jira creation
  authHeader?: string; // OPTIONAL: mock/boilerplate auth header for demo (do not use for prod)
    threshold?: 'low' | 'medium' | 'high' | 'critical';
  };
  slack?: { webhookUrl?: string };
  teams?: { webhookUrl?: string };
  baseline?: {
    enabled?: boolean; // default true
    warmup?: number; // samples to collect before baseline active (default 20)
    threshold?: number; // degrade severity threshold 0..1 (default 0.35)
    brbSeconds?: number; // BRB slate seconds before ads (default 15)
  };
  resilience?: {
    manifestTimeoutMs?: number; // network timeout
    levelTimeoutMs?: number;
    maxRetries?: number; // per stage
    failoverAfterSec?: number; // seconds of stall before rotating source
    corsProxy?: string; // optional proxy prefix for tests
    preflightHead?: boolean; // HEAD before using a URL
  };
  brand?: { name?: string; logoUrl?: string };
  features?: { adsDefault?: boolean; showAudioMeter?: boolean };
};

type Envelope = {
  sessionId: string;
  userAgent: string;
  tenant?: string;
  namespace?: string;
  operatorId?: string;
  statuses: StreamStatus[];
  events: Array<{ ts: number; type: string; data?: any }>;
};

let cfg: MetricsConfig | null = null;
let sessionId: string = '';
let queue: Envelope['statuses'] = [];
let evQueue: Envelope['events'] = [];
let loadOnce: Promise<void> | null = null;
let lastPublishTs: number = 0;
let publishedCount: number = 0;
// Recent in-memory telemetry buffers for export/diagnostics (independent of enabled ingest)
const RECENT_MAX = 2000; // total rows cap per kind
const recentStatuses: Envelope['statuses'] = [];
const recentEvents: Envelope['events'] = [];

function pushRecentStatus(s: StreamStatus) {
  recentStatuses.push(s);
  if (recentStatuses.length > RECENT_MAX) recentStatuses.splice(0, recentStatuses.length - RECENT_MAX);
}
function pushRecentEvent(e: { ts: number; type: string; data?: any }) {
  recentEvents.push(e);
  if (recentEvents.length > RECENT_MAX) recentEvents.splice(0, recentEvents.length - RECENT_MAX);
}

function uuid(): string {
  if ((globalThis as any).crypto?.randomUUID) return (globalThis as any).crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

async function ensureConfig(): Promise<void> {
  if (loadOnce) return loadOnce;
  loadOnce = (async () => {
    sessionId = uuid();
    try {
      const res = await fetch('metrics-config.json', { cache: 'no-store' });
      if (res.ok) cfg = (await res.json()) as MetricsConfig;
      else cfg = { enabled: false };
    } catch {
      cfg = { enabled: false };
    }
    // Runtime overrides (no rebuild): URL query & localStorage
    try {
      const u = new URL(window.location.href);
      const qMetrics = u.searchParams.get('metrics');
      const qIngest = u.searchParams.get('ingest');
      const qNs = u.searchParams.get('ns');
      const qTenant = u.searchParams.get('tenant');
  const qOperator = u.searchParams.get('operator');
  const qControl = u.searchParams.get('control');
      const ls = window.localStorage;
      const lsCfgRaw = ls.getItem('hls_dash_metrics_override');
      const lsCfg = lsCfgRaw ? JSON.parse(lsCfgRaw) : null;
      let localCfg: MetricsConfig = { ...(cfg || { enabled: false }) } as MetricsConfig;
      if (lsCfg && typeof lsCfg === 'object') localCfg = { ...localCfg, ...lsCfg };
      if (qMetrics != null) localCfg.enabled = qMetrics === '1' || qMetrics.toLowerCase() === 'true';
      if (qIngest) localCfg.apiUrl = qIngest;
      if (qNs) localCfg.namespace = qNs;
      if (qTenant) localCfg.tenant = qTenant;
  if (qOperator) localCfg.operatorId = qOperator;
  if (qControl) localCfg.controlPlaneWebhookUrl = qControl;
      cfg = localCfg;
  // Notify listeners
  try { window.dispatchEvent(new CustomEvent('hls_dash_config_updated', { detail: cfg })); } catch { void 0; }
    } catch {
      // ignore override errors
    }
  })();
  return loadOnce;
}

function flush() {
  if (!cfg?.enabled || !cfg.apiUrl) { queue = []; evQueue = []; return; }
  if (queue.length === 0 && evQueue.length === 0) return;
  const body: Envelope = {
    sessionId,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
    tenant: cfg.tenant,
    namespace: cfg.namespace,
  operatorId: cfg.operatorId,
    statuses: queue.splice(0, queue.length),
    events: evQueue.splice(0, evQueue.length),
  };
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cfg.apiKey) headers['x-api-key'] = cfg.apiKey;
  try {
    if (navigator.sendBeacon) {
      const blob = new Blob([JSON.stringify(body)], { type: 'application/json' });
      navigator.sendBeacon(cfg.apiUrl!, blob);
      lastPublishTs = Date.now();
      publishedCount += body.statuses.length;
    } else {
      fetch(cfg.apiUrl!, { method: 'POST', headers, body: JSON.stringify(body), keepalive: true })
        .then(() => { lastPublishTs = Date.now(); publishedCount += body.statuses.length; })
        .catch(() => {});
    }
  } catch { /* ignore */ }
}

setInterval(flush, 5000);

export async function publishMetrics(status: StreamStatus): Promise<void> {
  await ensureConfig();
  // Always record locally for NDJSON export, even when ingest disabled
  try { pushRecentStatus(status); } catch { /* ignore */ }
  if (!cfg?.enabled) return;
  queue.push(status);
}

export async function publishEvent(type: string, data?: any): Promise<void> {
  await ensureConfig();
  const ev = { ts: Date.now(), type, data } as const;
  // Always record locally
  try { pushRecentEvent(ev); } catch { /* ignore */ }
  if (!cfg?.enabled) return;
  evQueue.push(ev);
  try {
    window.dispatchEvent(new CustomEvent('hls_dash_event', { detail: { ts: Date.now(), type, data } }));
  } catch { /* no-op */ }
}

export function getMetricsStatus() {
  return {
    enabled: !!cfg?.enabled,
    lastPublishTs,
    publishedCount,
    queuedStatuses: queue.length,
    queuedEvents: evQueue.length,
  };
}

export function getMetricsConfig(): MetricsConfig | null {
  return cfg;
}

// --- Admin helpers for runtime override management ---

function mergeDeep(base: MetricsConfig, override: Partial<MetricsConfig>): MetricsConfig {
  const next: MetricsConfig = { ...base, ...override } as MetricsConfig;
  if (override.jira) {
    next.jira = { ...(base.jira || {}), ...override.jira };
  }
  return next;
}

export function saveMetricsOverride(override: Partial<MetricsConfig>): void {
  try {
    const ls = window.localStorage;
    const key = 'hls_dash_metrics_override';
    const raw = ls.getItem(key);
    const existing = raw ? (JSON.parse(raw) as Partial<MetricsConfig>) : {};
    const merged = mergeDeep(existing as MetricsConfig, override);
    ls.setItem(key, JSON.stringify(merged));
    // apply immediately to current cfg
    const base = (cfg || { enabled: false }) as MetricsConfig;
    cfg = mergeDeep(base, merged);
  try { window.dispatchEvent(new CustomEvent('hls_dash_config_updated', { detail: cfg })); } catch { void 0; }
  } catch (e) {
    console.warn('saveMetricsOverride failed', e);
  }
}

export function clearMetricsOverride(): void {
  try {
    window.localStorage.removeItem('hls_dash_metrics_override');
  } catch { void 0; }
}

export async function reloadMetricsConfig(): Promise<void> {
  // Force re-evaluation from file + URL + localStorage
  loadOnce = null;
  await ensureConfig();
}

// --- Telemetry export helpers (NDJSON) ---

export function getRecentTelemetry() {
  return {
    sessionId,
    statuses: [...recentStatuses],
    events: [...recentEvents],
  };
}

export function buildTelemetryNdjson(limit?: number): string {
  const sess = sessionId;
  const s = limit ? recentStatuses.slice(-Math.max(0, limit)) : recentStatuses;
  const e = limit ? recentEvents.slice(-Math.max(0, limit)) : recentEvents;
  const lines: string[] = [];
  for (const st of s) lines.push(JSON.stringify({ kind: 'status', sessionId: sess, ...st }));
  for (const ev of e) lines.push(JSON.stringify({ kind: 'event', sessionId: sess, ...ev }));
  return lines.join('\n');
}

export function exportTelemetryNdjson(opts?: { limit?: number; filename?: string }) {
  try {
    const nd = buildTelemetryNdjson(opts?.limit);
    const blob = new Blob([nd], { type: 'application/x-ndjson' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = opts?.filename || `telemetry_${Date.now()}.ndjson`; a.click();
    URL.revokeObjectURL(url);
  } catch {
    // ignore export errors
  }
}
