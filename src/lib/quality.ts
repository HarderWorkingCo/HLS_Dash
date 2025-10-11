export type StreamMetrics = {
  bufferSec: number;
  bitrateKbps: number;
  droppedFrames: number;
  decodedFrames: number;
  lastError?: string | null;
  liveLatency?: number;
  audioRms?: number; // 0..1
  silentSec?: number; // seconds with very low audio
};

export type Quality = {
  score: number; // 0..100
  level: 'red' | 'orange' | 'green';
  reasons: string[];
};

export function computeQuality(m: StreamMetrics): Quality {
  const reasons: string[] = [];
  let score = 100;

  if (m.bufferSec < 3) { score -= 30; reasons.push('low buffer'); }
  else if (m.bufferSec < 8) { score -= 10; reasons.push('medium buffer'); }

  if (m.bitrateKbps < 1500) { score -= 20; reasons.push('low bitrate'); }
  else if (m.bitrateKbps < 3000) { score -= 10; reasons.push('mid bitrate'); }

  const dropRate = m.decodedFrames ? m.droppedFrames / m.decodedFrames : 0;
  if (dropRate > 0.05) { score -= 25; reasons.push('high frame drops'); }
  else if (dropRate > 0.02) { score -= 10; reasons.push('some frame drops'); }

  if (m.liveLatency && m.liveLatency > 20) { score -= 10; reasons.push('behind live'); }
  if (m.lastError) { score -= 10; reasons.push('recent error'); }
  if (typeof m.audioRms === 'number') {
    if (m.audioRms < 0.01) {
      score -= 5;
      reasons.push('very low audio');
    }
  }
  if ((m.silentSec ?? 0) > 5) { score -= 10; reasons.push('silence'); }

  score = Math.max(0, Math.min(100, score));
  const level: Quality['level'] = score >= 75 ? 'green' : score >= 45 ? 'orange' : 'red';
  return { score, level, reasons };
}
