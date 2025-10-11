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
