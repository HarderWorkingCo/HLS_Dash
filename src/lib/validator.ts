export type Severity = 'low' | 'medium' | 'high' | 'critical';

export type Issue = {
  code: string;
  message: string;
  severity: Severity;
  hint?: string;
};

export type ValidationInput = {
  bufferSec: number;
  bitrateKbps: number;
  droppedFrames: number;
  decodedFrames: number;
  liveLatency?: number;
  lastError?: string | null;
  qualityScore: number; // 0..100
  qualityLevel: 'red' | 'orange' | 'green';
  audioRms?: number;
  silentSec?: number;
  sourceIndex?: number; // 0 primary, >0 backup
  provider?: string;
  failoversLastMin?: number;
};

export type ValidationResult = {
  severity: Severity;
  issues: Issue[];
};

function ratio(a: number, b: number): number {
  if (!b) return 0;
  return a / b;
}

// Heuristic validator: flags ingest vs egress symptoms and player health
export function validateStream(v: ValidationInput): ValidationResult {
  const issues: Issue[] = [];

  // Quality overall
  if (v.qualityLevel === 'red' || v.qualityScore < 40) {
    issues.push({ code: 'quality.red', message: 'Quality critical (red)', severity: 'high', hint: 'Check upstream encoder health and CDN delivery. Consider capping quality or failing over.' });
  } else if (v.qualityLevel === 'orange' || v.qualityScore < 70) {
    issues.push({ code: 'quality.orange', message: 'Quality degraded (orange)', severity: 'medium', hint: 'Monitor bitrate stability and buffer. Investigate network path.' });
  }

  // Buffer health
  if (v.bufferSec < 1) {
    issues.push({ code: 'buffer.starved', message: `Buffer starved (${v.bufferSec.toFixed(1)}s)`, severity: 'high', hint: 'Suspect egress/CDN or player stall. Try restart load or seek to live.' });
  } else if (v.bufferSec < 3) {
    issues.push({ code: 'buffer.low', message: `Low buffer (${v.bufferSec.toFixed(1)}s)`, severity: 'medium', hint: 'Bitrate may exceed network capacity. Consider lower level.' });
  }

  // Latency
  if ((v.liveLatency ?? 0) > 60) {
    issues.push({ code: 'latency.high', message: `High live latency (${v.liveLatency}s)`, severity: 'high', hint: 'Drifted from live edge. Seek live.' });
  } else if ((v.liveLatency ?? 0) > 25) {
    issues.push({ code: 'latency.elevated', message: `Elevated live latency (${v.liveLatency}s)`, severity: 'medium', hint: 'Network jitter or buffering. Consider jump to live.' });
  }

  // Frame drops
  const dropRate = ratio(v.droppedFrames, v.decodedFrames);
  if (dropRate > 0.25 && v.decodedFrames > 60) {
    issues.push({ code: 'render.drop.high', message: `High render drop rate (${Math.round(dropRate * 100)}%)`, severity: 'high', hint: 'Device CPU/GPU or bitrate too high. Lower level.' });
  } else if (dropRate > 0.1 && v.decodedFrames > 60) {
    issues.push({ code: 'render.drop.med', message: `Elevated render drop rate (${Math.round(dropRate * 100)}%)`, severity: 'medium', hint: 'Monitor device performance; try lower level.' });
  }

  // Silence detection
  if ((v.silentSec ?? 0) > 15 && (v.audioRms ?? 0) < 0.01) {
    issues.push({ code: 'audio.silence', message: `Audio silence > ${v.silentSec}s`, severity: 'medium', hint: 'Check encoder audio input or track selection.' });
  }

  // Failovers
  if ((v.failoversLastMin ?? 0) >= 3) {
    issues.push({ code: 'network.failover.flapping', message: `Frequent failovers (${v.failoversLastMin}/min)`, severity: 'high', hint: 'CDN/egress instability. Investigate delivery path.' });
  } else if ((v.failoversLastMin ?? 0) >= 1) {
    issues.push({ code: 'network.failover', message: `Failovers observed (${v.failoversLastMin}/min)`, severity: 'medium', hint: 'Monitor upstream origin/CDN health.' });
  }

  // Error context
  if (v.lastError) {
    const fatal = /FATAL|NETWORK_ERROR|MEDIA_ERROR/i.test(v.lastError);
    issues.push({ code: fatal ? 'error.fatal' : 'error.nonfatal', message: `Recent error: ${v.lastError}`, severity: fatal ? 'high' : 'low', hint: fatal ? 'Attempt recovery or reload. Inspect network logs.' : 'No action unless repeated.' });
  }

  // Ingest vs egress inference
  // Heuristics: low bitrate + low buffer + normal dropRate => likely ingest under-supply
  if (v.bufferSec < 2 && v.bitrateKbps < 800 && dropRate < 0.05) {
    issues.push({ code: 'ingest.under.supply', message: 'Upstream ingest under-supplying bitrate', severity: 'medium', hint: 'Check encoder/network into origin (ingest).' });
  }
  // Frequent network errors/failovers => egress/CDN
  if ((v.failoversLastMin ?? 0) >= 2 && v.bufferSec < 3) {
    issues.push({ code: 'egress.degraded', message: 'Egress/CDN delivery degraded', severity: 'high', hint: 'Check CDN edge/route, consider provider failover.' });
  }

  // Aggregate severity
  const sevOrder: Severity[] = ['low', 'medium', 'high', 'critical'];
  let agg: Severity = 'low';
  for (const i of issues) {
    if (sevOrder.indexOf(i.severity) > sevOrder.indexOf(agg)) agg = i.severity;
  }
  // Escalate to critical if multiple high issues
  const highCount = issues.filter(i => i.severity === 'high').length;
  if (highCount >= 2) agg = 'critical';

  return { severity: agg, issues };
}

export function renderSlateText(input: ValidationInput, vr: ValidationResult): string {
  const lines: string[] = [];
  lines.push(`[Technical Issues Slate]`);
  lines.push(`Severity: ${vr.severity.toUpperCase()}  |  Src: ${input.sourceIndex ?? 0}  |  Provider: ${input.provider ?? 'n/a'}`);
  lines.push(`Buf: ${input.bufferSec.toFixed(1)}s  BR: ${Math.round(input.bitrateKbps)} kbps  Drops: ${input.droppedFrames}/${input.decodedFrames}`);
  if (typeof input.liveLatency === 'number') lines.push(`Live-Δ: ${input.liveLatency}s`);
  if (input.lastError) lines.push(`Last error: ${input.lastError}`);
  lines.push('Issues:');
  vr.issues.slice(0, 6).forEach((i, idx) => {
    lines.push(` ${idx + 1}. [${i.severity}] ${i.message}${i.hint ? ` — ${i.hint}` : ''}`);
  });
  if (vr.issues.length === 0) lines.push(' None detected.');
  return lines.join('\n');
}
