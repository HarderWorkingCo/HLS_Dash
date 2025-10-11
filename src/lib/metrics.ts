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

// Placeholder for CloudWatch / external telemetry integration.
export async function publishMetrics(_status: StreamStatus): Promise<void> {
  // no-op for local demo; wire AWS SDK PutMetricData here later.
}
