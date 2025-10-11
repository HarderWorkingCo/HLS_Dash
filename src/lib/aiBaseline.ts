export type Obs = {
  bufferSec: number;
  bitrateKbps: number;
  liveLatency?: number;
  droppedFrames: number;
  decodedFrames: number;
  qualityScore: number; // 0..100
};

type Model = {
  samples: number;
  avgBuffer: number;
  avgBitrate: number;
  avgLatency: number;
  avgDropRate: number; // drops / total
  avgQuality: number;
  lastTs: number;
};

const models = new Map<string, Model>();

// Exponential smoothing for stability
function ewma(prev: number, next: number, alpha = 0.1) {
  if (!isFinite(prev)) return next;
  return prev * (1 - alpha) + next * alpha;
}

export function updateBaseline(key: string, obs: Obs, healthy: boolean): void {
  if (!healthy) return;
  const now = Date.now();
  const totalFrames = Math.max(1, obs.decodedFrames);
  const dropRate = Math.max(0, Math.min(1, obs.droppedFrames / totalFrames));
  const prev = models.get(key);
  if (!prev) {
    models.set(key, {
      samples: 1,
      avgBuffer: Math.max(0, obs.bufferSec),
      avgBitrate: Math.max(0, obs.bitrateKbps),
      avgLatency: Math.max(0, obs.liveLatency || 0),
      avgDropRate: dropRate,
      avgQuality: obs.qualityScore,
      lastTs: now,
    });
    return;
  }
  const next: Model = {
    samples: Math.min(10000, prev.samples + 1),
    avgBuffer: ewma(prev.avgBuffer, Math.max(0, obs.bufferSec)),
    avgBitrate: ewma(prev.avgBitrate, Math.max(0, obs.bitrateKbps)),
    avgLatency: ewma(prev.avgLatency, Math.max(0, obs.liveLatency || 0)),
    avgDropRate: ewma(prev.avgDropRate, dropRate),
    avgQuality: ewma(prev.avgQuality, obs.qualityScore),
    lastTs: now,
  };
  models.set(key, next);
}

export function getBaseline(key: string): Model | undefined {
  return models.get(key);
}

export function resetBaseline(key: string): void {
  models.delete(key);
}

export function evaluateAgainstBaseline(key: string, obs: Obs, options?: { warmup?: number; threshold?: number }): {
  ready: boolean;
  below: boolean;
  score: number; // 0..1 degrade severity (0 ok, 1 terrible)
  reason: string;
  details: Record<string, any>;
} {
  const m = models.get(key);
  const warm = Math.max(1, options?.warmup ?? 20);
  if (!m || m.samples < warm) {
    return { ready: false, below: false, score: 0, reason: 'baseline_not_ready', details: { samples: m?.samples || 0 } };
  }
  // Ratios relative to baseline. Lower buffer/bitrate and higher latency/drops => worse.
  const rBuf = clampRatio(obs.bufferSec, m.avgBuffer);
  const rBr = clampRatio(obs.bitrateKbps, m.avgBitrate);
  const rLat = clampRatioInverse(obs.liveLatency || 0, m.avgLatency || 0.001);
  const curDrop = Math.max(0, Math.min(1, obs.droppedFrames / Math.max(1, obs.decodedFrames)));
  const rDrop = clampRatioInverse(curDrop, Math.max(0.001, m.avgDropRate));
  const rQual = clampRatio(obs.qualityScore, m.avgQuality);
  // Weighted composite (emphasize buffer and bitrate; then latency; then drop/quality)
  const components = {
    buffer: 1 - rBuf, // deficit
    bitrate: 1 - rBr,
    latency: 1 - rLat,
    drops: 1 - rDrop,
    quality: 1 - rQual,
  };
  const score = clamp01(
    0.3 * components.buffer +
    0.3 * components.bitrate +
    0.2 * components.latency +
    0.1 * components.drops +
    0.1 * components.quality
  );
  const thr = Math.max(0.05, Math.min(0.9, options?.threshold ?? 0.35));
  const below = score > thr;
  const reason = below ? 'baseline_violation' : 'within_baseline';
  return { ready: true, below, score, reason, details: { rBuf, rBr, rLat, rDrop, rQual, samples: m.samples } };
}

function clamp01(x: number) { return Math.max(0, Math.min(1, x)); }
function clampRatio(cur: number, base: number) {
  if (!isFinite(base) || base <= 0) return 1;
  // cap at 1 when cur >= base; otherwise ratio cur/base
  return clamp01(cur / base);
}
function clampRatioInverse(cur: number, base: number) {
  if (!isFinite(base) || base <= 0) return 1;
  // If current is higher than baseline, it's worse; ratio base/cur
  if (cur <= 0) return 1;
  return clamp01(base / cur);
}
