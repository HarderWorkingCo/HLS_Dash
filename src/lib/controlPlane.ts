import { getMetricsConfig } from './metrics';

export type ProgramOutput = {
  mode: 'live' | 'slate_brb' | 'ad';
  sourceIndex?: number;
  seconds?: number; // when slate_brb
  meta?: Record<string, any>;
};

export async function forwardProgramOutput(ev: ProgramOutput): Promise<void> {
  try {
    const cfg = getMetricsConfig() as any;
    const url: string | undefined = cfg?.controlPlaneWebhookUrl || cfg?.controlPlane?.webhookUrl || cfg?.apiUrlControl;
    if (!url) return;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    await fetch(url, { method: 'POST', headers, body: JSON.stringify(ev) });
  } catch {
    // ignore network errors in demo
  }
}
