import { CloudWatchClient, PutMetricDataCommand } from '@aws-sdk/client-cloudwatch';

// Types match frontend envelope loosely
interface StreamStatus {
  ts: number;
  url: string;
  sourceIndex: number;
  provider?: string;
  bufferSec: number;
  bitrateKbps: number;
  droppedFrames: number;
  decodedFrames: number;
  liveLatency?: number;
  lastError?: string | null;
  qualityScore: number;
  qualityLevel: 'red' | 'orange' | 'green';
}

interface Envelope {
  sessionId: string;
  userAgent: string;
  tenant?: string;
  namespace?: string;
  statuses: StreamStatus[];
  events: Array<{ ts: number; type: string; data?: any }>;
}

const cw = new CloudWatchClient({});

function ns(n?: string) {
  return n && n.trim() ? n : 'HLS_Dash';
}

export const handler = async (event: any) => {
  const method = event.httpMethod || event.requestContext?.http?.method || 'POST';
  if (method === 'OPTIONS') return { statusCode: 200, headers: cors(), body: '' };
  try {
    const body: Envelope = typeof event.body === 'string' ? JSON.parse(event.body) : event.body;
    if (!body || !Array.isArray(body.statuses)) throw new Error('invalid envelope');

    const namespace = ns(body.namespace);
    const dims = [
      { Name: 'Tenant', Value: body.tenant || 'default' },
    ];

    // Batch into CloudWatch metric data (max 20 per call)
    const metricData = [] as any[];
    for (const s of body.statuses) {
      const baseDims = [
        ...dims,
        { Name: 'SourceIndex', Value: String(s.sourceIndex) },
        { Name: 'Provider', Value: s.provider || 'n/a' },
      ];
      metricData.push(
        { MetricName: 'BufferSeconds', Dimensions: baseDims, Timestamp: new Date(s.ts), Unit: 'Seconds', Value: s.bufferSec },
        { MetricName: 'BitrateKbps', Dimensions: baseDims, Timestamp: new Date(s.ts), Unit: 'Kilobits/Second', Value: s.bitrateKbps },
        { MetricName: 'DroppedFrames', Dimensions: baseDims, Timestamp: new Date(s.ts), Unit: 'Count', Value: s.droppedFrames },
        { MetricName: 'DecodedFrames', Dimensions: baseDims, Timestamp: new Date(s.ts), Unit: 'Count', Value: s.decodedFrames },
        { MetricName: 'LiveLatency', Dimensions: baseDims, Timestamp: new Date(s.ts), Unit: 'Seconds', Value: s.liveLatency ?? 0 },
        { MetricName: 'QualityScore', Dimensions: baseDims, Timestamp: new Date(s.ts), Unit: 'None', Value: s.qualityScore },
      );
    }

    for (let i = 0; i < metricData.length; i += 20) {
      const chunk = metricData.slice(i, i + 20);
      if (chunk.length) {
        await cw.send(new PutMetricDataCommand({ Namespace: namespace, MetricData: chunk }));
      }
    }

    return { statusCode: 200, headers: cors(), body: JSON.stringify({ ok: true, count: body.statuses.length }) };
  } catch (e: any) {
    console.error('handler error', e);
    return { statusCode: 500, headers: cors(), body: JSON.stringify({ ok: false, error: e?.message || 'error' }) };
  }
};

function cors() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'OPTIONS,POST',
    'Access-Control-Allow-Headers': 'Content-Type,x-api-key,Authorization',
  } as Record<string, string>;
}

// Lightweight control-plane forwarder for program.output events
// Accepts POST body { mode: string, sourceIndex?: number, meta?: any }
// Forwards to process.env.CONTROL_PLANE_WEBHOOK_URL if set; otherwise no-op.
export const control = async (event: any) => {
  const method = event.httpMethod || event.requestContext?.http?.method || 'POST';
  if (method === 'OPTIONS') return { statusCode: 200, headers: cors(), body: '' };
  try {
    const body = typeof event.body === 'string' ? JSON.parse(event.body) : (event.body || {});
    const payload = {
      ts: Date.now(),
      mode: body?.mode ?? 'unknown',
      sourceIndex: body?.sourceIndex ?? 0,
      meta: body?.meta ?? {},
      userAgent: event.headers?.['user-agent'] || event.headers?.['User-Agent'] || 'unknown',
    };
    const url: string | undefined = process.env.CONTROL_PLANE_WEBHOOK_URL;
    if (url) {
      try {
        await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      } catch (e) {
        console.error('control forward failed', e);
      }
    }
    return { statusCode: 200, headers: cors(), body: JSON.stringify({ ok: true }) };
  } catch (e: any) {
    console.error('control error', e);
    return { statusCode: 500, headers: cors(), body: JSON.stringify({ ok: false, error: e?.message || 'error' }) };
  }
};
