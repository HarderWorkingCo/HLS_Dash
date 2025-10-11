import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import Hls, { type Level, type ErrorData } from 'hls.js';
import { loadAds, type AdItem } from '../lib/ads';
import { computeQuality } from '../lib/quality';
import { publishMetrics, publishEvent, getMetricsStatus, getMetricsConfig } from '../lib/metrics';
import { forwardProgramOutput } from '../lib/controlPlane';
import * as SH from '../lib/sourceHealth';
import { useToast } from './Toast';
import { validateStream, renderSlateText, type ValidationInput, type ValidationResult } from '../lib/validator';
import { updateBaseline, evaluateAgainstBaseline, resetBaseline } from '../lib/aiBaseline';

type HlsPlayerProps = {
  url: string;
  backups?: string; // comma-separated backup URLs
  provider?: string; // e.g., 'aws-mediapackage'
  autoPlay?: boolean;
  muted?: boolean;
  controls?: boolean;
  poster?: string;
  lowLatencyMode?: boolean;
  liveSyncDuration?: number; // seconds
  startAtLowest?: boolean;
  onError?: (err: unknown) => void;
};

const fmtLevelLabel = (lvl: Level, idx: number) => {
  const height = lvl.height ? `${lvl.height}p` : `${Math.round((lvl.attrs?.RESOLUTION?.split('x')[1] as any) || 0)}p`;
  const bitrateStr = lvl.bitrate ? `${Math.round(lvl.bitrate / 1000)} kbps` : '';
  const sep = bitrateStr ? ` • ${bitrateStr}` : '';
  return `${height}${sep} (L${idx})`;
};

export const HlsPlayer: React.FC<HlsPlayerProps> = ({ url, backups = '', provider, autoPlay = true, muted = true, controls = true, poster, lowLatencyMode = false, liveSyncDuration, startAtLowest = false, onError }) => {
  const toast = useToast();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [levels, setLevels] = useState<Level[]>([]);
  const [currentLevel, setCurrentLevel] = useState<number>(-1); // -1 = auto
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(muted);
  const [volume, setVolume] = useState<number>(0.8);
  const [bufferSec, setBufferSec] = useState<number>(0);
  const [bitrateKbps, setBitrateKbps] = useState<number>(0);
  const [droppedFrames, setDroppedFrames] = useState<number>(0);
  const [decodedFrames, setDecodedFrames] = useState<number>(0);
  const [lastError, setLastError] = useState<string | null>(null);
  const [autoRetry, setAutoRetry] = useState<boolean>(true);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [retryCount, setRetryCount] = useState<number>(0);
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const [showStats, setShowStats] = useState<boolean>(false);
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);
  const [showRemediationLog, setShowRemediationLog] = useState<boolean>(false);
  const [remediationLog, setRemediationLog] = useState<Array<{ts:number; msg:string}>>([]);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [audioTracks, setAudioTracks] = useState<Array<{ id: number; name: string }>>([]);
  const [subtitleTracks, setSubtitleTracks] = useState<Array<{ id: number; name: string }>>([]);
  const [ready, setReady] = useState<boolean>(false);
  const [audioTrackId, setAudioTrackId] = useState<number>(-1);
  const [subtitleTrackId, setSubtitleTrackId] = useState<number>(-1);
  const backupsList = useMemo(() => backups.split(',').map(s => s.trim()).filter(Boolean), [backups]);
  const [activeSourceIndex, setActiveSourceIndex] = useState<number>(0); // 0=primary, >0 backups
  const [lastHealthTs, setLastHealthTs] = useState<number>(Date.now());
  const [liveLatency, setLiveLatency] = useState<number>(0);
  const sources = useMemo(() => {
    const arr = [url, ...backupsList];
    // Prefer previously healthier URLs
    return SH.rank(arr);
  }, [url, backupsList]);
  const effectiveUrl = useMemo(() => sources[Math.min(activeSourceIndex, Math.max(0, sources.length - 1))] || url, [sources, activeSourceIndex, url]);
  const [audioRms, setAudioRms] = useState<number>(0);
  const [silentSec, setSilentSec] = useState<number>(0);
  const [failoversWindow, setFailoversWindow] = useState<number[]>([]); // timestamps within last 60s
  const [showSlate, setShowSlate] = useState<boolean>(false);
  const [validation, setValidation] = useState<ValidationResult>({ severity: 'low', issues: [] });
  const [slateText, setSlateText] = useState<string>('');
  const [slateSuppressed, setSlateSuppressed] = useState<boolean>(false);
  const [metricsUi, setMetricsUi] = useState<{ enabled: boolean; lastPublishTs: number; publishedCount: number; queuedStatuses: number; queuedEvents: number }>({ enabled: false, lastPublishTs: 0, publishedCount: 0, queuedStatuses: 0, queuedEvents: 0 });
  const lastJiraAutoRef = useRef<{ ts: number; severity: string } | null>(null);
  const quality = useMemo(() => computeQuality({ bufferSec, bitrateKbps, droppedFrames, decodedFrames, lastError, liveLatency, audioRms, silentSec }), [bufferSec, bitrateKbps, droppedFrames, decodedFrames, lastError, liveLatency, audioRms, silentSec]);

  // Ad fallback state
  const adVideoRef = useRef<HTMLVideoElement | null>(null);
  const adHlsRef = useRef<Hls | null>(null);
  const [adsEnabled, setAdsEnabled] = useState<boolean>(() => {
    const v = getMetricsConfig()?.features?.adsDefault;
    return typeof v === 'boolean' ? v : true;
  });
  const [ads, setAds] = useState<AdItem[]>([]);
  const adIndexRef = useRef<number>(0);
  const [mode, setMode] = useState<'live' | 'slate' | 'ad'>('live');
  const slateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [healthyCount, setHealthyCount] = useState<number>(0);
  const [brbCountdown, setBrbCountdown] = useState<number>(0);
  const brbIntervalRef = useRef<number | null>(null);
  const baselineUnderSinceRef = useRef<number | null>(null);

  // (re)load when URL changes
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !effectiveUrl) return;

    // Cleanup previous instance
    if (hlsRef.current) {
      try { hlsRef.current.destroy(); } catch (e) { onError?.(e); }
      hlsRef.current = null;
    }

    if (Hls.isSupported()) {
      const cfg: any = { enableWorker: true };
      const rcfg = getMetricsConfig()?.resilience;
      if (rcfg?.manifestTimeoutMs) cfg.manifestLoadingTimeOut = rcfg.manifestTimeoutMs;
      if (rcfg?.levelTimeoutMs) cfg.levelLoadingTimeOut = rcfg.levelTimeoutMs;
      if (typeof rcfg?.maxRetries === 'number') {
        cfg.manifestLoadingMaxRetry = rcfg.maxRetries;
        cfg.levelLoadingMaxRetry = rcfg.maxRetries;
        cfg.fragLoadingMaxRetry = rcfg.maxRetries;
      }
      if (typeof lowLatencyMode === 'boolean') cfg.lowLatencyMode = lowLatencyMode;
      if (typeof liveSyncDuration === 'number' && liveSyncDuration > 0) cfg.liveSyncDuration = liveSyncDuration;
      const hls = new Hls(cfg);
      hlsRef.current = hls;
      hls.attachMedia(video);
      hls.on(Hls.Events.MEDIA_ATTACHED, () => {
        // Optional CORS proxy and preflight
        const srcUrl = (() => {
          const rcfg = getMetricsConfig()?.resilience;
          const px = rcfg?.corsProxy?.trim();
          return px ? `${px.replace(/\/$/, '')}/${effectiveUrl}` : effectiveUrl;
        })();
    const start = async () => {
          const rcfg = getMetricsConfig()?.resilience;
          if (rcfg?.preflightHead) {
      try { await SH.head(srcUrl, rcfg.manifestTimeoutMs || 5000); } catch { /* ignore */ }
          }
          hls.loadSource(srcUrl);
        };
        start();
      });
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        setLevels(hls.levels);
        setCurrentLevel(startAtLowest && hls.levels?.length ? hls.levels.length - 1 : -1);
        if (autoPlay) video.play().catch(() => {});
  // Clear any prior error on successful parse
  onError?.(null);
        setReady(true);
        try {
          // Populate track lists
          const a: Array<{ id: number; name: string }> = [];
          for (let i = 0; i < (hls.audioTracks?.length || 0); i++) {
            const t: any = (hls as any).audioTracks[i];
            a.push({ id: i, name: t?.name || `Audio ${i}` });
          }
          setAudioTracks(a);
          setAudioTrackId((hls as any).audioTrack ?? -1);
          const s: Array<{ id: number; name: string }> = [];
          for (let i = 0; i < (hls.subtitleTracks?.length || 0); i++) {
            const t: any = (hls as any).subtitleTracks[i];
            s.push({ id: i, name: t?.name || `Sub ${i}` });
          }
          setSubtitleTracks(s);
          setSubtitleTrackId((hls as any).subtitleTrack ?? -1);
        } catch { /* ignore */ }
      });
      hls.on(Hls.Events.LEVEL_SWITCHED, (_evt, data) => {
        const lvl = hls.levels?.[data.level];
        let br = 0;
        if (lvl?.bitrate) {
          br = Math.round(lvl.bitrate / 1000);
        } else {
          const anyHls: any = hls as any;
          if (anyHls?.bandwidthEstimate) {
            br = Math.round((anyHls.bandwidthEstimate as number) / 1000);
          }
        }
        setBitrateKbps(br || 0);
  publishEvent('levelSwitched', { level: data.level, bitrateKbps: br || 0 });
      });
      hls.on(Hls.Events.FRAG_BUFFERED, (_evt, data: any) => {
        // Update bitrate from fragment stats if available
        const loaded = data?.stats?.loaded;
        const ttfb = data?.stats?.tload && data?.stats?.tfirst ? data.stats.tload - data.stats.tfirst : 0;
        if (loaded && ttfb > 0) {
          const kbps = Math.round((loaded * 8) / (ttfb / 1000) / 1000);
          if (isFinite(kbps) && kbps > 0) setBitrateKbps(kbps);
        }
        setLastHealthTs(Date.now());
        const d = data?.stats;
        if (typeof d?.buffered as any) {
          // noop
        }
      });
  hls.on(Hls.Events.ERROR, (_evt: string, data: ErrorData) => {
        if (data.fatal) {
          {
            const detailsSuffix = data.details ? `: ${data.details}` : '';
            const msg = `${data.type}${detailsSuffix}`;
            setLastError(msg);
            onError?.(msg);
          }
      console.error('[HLS fatal error]', data);
      switch (data.type) {
            case Hls.ErrorTypes.NETWORK_ERROR:
              hls.startLoad();
              if (autoRetry) scheduleRetry('network');
        publishEvent('recover.network');
              break;
            case Hls.ErrorTypes.MEDIA_ERROR:
              hls.recoverMediaError();
              if (autoRetry) scheduleRetry('media');
        publishEvent('recover.media');
              break;
            default:
              // Already reported formatted error above
              hls.destroy();
        publishEvent('destroy');
              break;
          }
        } else {
          // non-fatal: report, but suppress noisy hole nudges
          const suppressed = data.details && /bufferSeekOverHole|bufferNudgeOnStall/.test(String(data.details));
          if (!suppressed) {
            const detailsSuffix = data.details ? `: ${data.details}` : '';
            const msg = `${data.type}${detailsSuffix}`;
            setLastError(msg);
            onError?.(msg);
            console.warn('[HLS non-fatal error]', data);
            publishEvent('error.nonFatal', { details: data.details, type: data.type });
          }
        }
      });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      // Safari / native HLS
      video.src = effectiveUrl;
      if (autoPlay) video.play().catch(() => {});
    } else {
  const err = new Error('HLS not supported in this browser');
  console.error('[HLS init]', err);
  onError?.(err);
    }

    return () => {
  if (hlsRef.current) {
  try { hlsRef.current.destroy(); } catch (e) { console.error('[HLS destroy]', e); onError?.(e); }
        hlsRef.current = null;
      }
  setReady(false);
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, [effectiveUrl, autoPlay, reloadNonce]);

  // Load ads once
  useEffect(() => {
    let mounted = true;
    loadAds().then(items => { if (mounted) setAds(items); }).catch(() => setAds([]));
    return () => { mounted = false; };
  }, []);

  // Health monitor and failover
  useEffect(() => {
    const interval = setInterval(() => {
      const now = Date.now();
      const secondsSinceLastFrag = (now - lastHealthTs) / 1000;
      const v = videoRef.current;
      if (!v) return;
      // Compute latency to live edge for live streams
      try {
        const _dvrWindow = (v.seekable?.length ? v.seekable.end(v.seekable.length - 1) - v.seekable.start(0) : 0);
        const behind = (v.seekable?.length ? v.seekable.end(v.seekable.length - 1) - v.currentTime : 0);
        setLiveLatency(Math.max(0, Math.round(behind)));
      } catch { /* ignore latency calc errors */ }

  // Auto-remediation ladder
      if (autoRetry) {
        const hls = hlsRef.current;
        if (secondsSinceLastFrag > 10 || v.readyState < 2) {
          // Try gentle recovery first
          if (hls) { try { hls.recoverMediaError(); } catch { /* ignore */ } }
        }
        if (secondsSinceLastFrag > 20) {
          // Restart load
          if (hls) { try { hls.startLoad(); } catch { /* ignore */ } }
        }
  const rcfg = getMetricsConfig()?.resilience;
  const failAfter = Math.max(20, rcfg?.failoverAfterSec ?? 30);
  if (secondsSinceLastFrag > failAfter && backupsList.length > 0) {
          // Failover to next source (wrap around)
          const nextIdx = (activeSourceIndex + 1) % (backupsList.length + 1);
          setActiveSourceIndex(nextIdx);
          setReloadNonce((n) => n + 1);
          publishEvent('failover', { toIndex: nextIdx });
          // record failover occurrence
          setFailoversWindow((arr) => [...arr.filter(ts => Date.now() - ts < 60000), Date.now()]);
        }
        // If we drift far behind live, try to jump forward
        if (liveLatency > 25 && v.seekable && v.seekable.length) {
          try {
            const end = v.seekable.end(v.seekable.length - 1);
            v.currentTime = Math.max(0, end - 3);
          } catch { /* ignore */ }
        }
      }
  // Emit status for metrics subscribers (no-op for now)
      const status = {
        ts: Date.now(),
        url: effectiveUrl,
        sourceIndex: activeSourceIndex,
        provider,
        bufferSec,
        bitrateKbps,
        droppedFrames,
        decodedFrames,
        liveLatency,
        lastError,
        qualityScore: quality.score,
        qualityLevel: quality.level,
      } as const;
      publishMetrics(status as any);
      // Update baseline with healthy observations only
      const healthOk = quality.level !== 'red' && bufferSec > 0.2 && bitrateKbps > 0 && !lastError;
      updateBaseline(effectiveUrl, {
        bufferSec: status.bufferSec,
        bitrateKbps: status.bitrateKbps,
        liveLatency: status.liveLatency,
        droppedFrames: status.droppedFrames,
        decodedFrames: status.decodedFrames,
        qualityScore: status.qualityScore,
      }, healthOk);
  // Validation
      const vin: ValidationInput = {
        bufferSec: status.bufferSec,
        bitrateKbps: status.bitrateKbps,
        droppedFrames: status.droppedFrames,
        decodedFrames: status.decodedFrames,
        liveLatency: status.liveLatency,
        lastError: status.lastError,
        qualityScore: status.qualityScore,
        qualityLevel: status.qualityLevel,
        audioRms,
        silentSec,
        sourceIndex: status.sourceIndex,
        provider,
        failoversLastMin: failoversWindow.filter(ts => Date.now() - ts < 60000).length,
      };
      const vr = validateStream(vin);
      setValidation(vr);
      setSlateText(renderSlateText(vin, vr));
      // Health classification for ad fallback
      const unhealthy = (vr.severity === 'high' || vr.severity === 'critical') || (bufferSec <= 0.2);
  // Evaluate against AI baseline when available
  const cfg = getMetricsConfig();
  const baselineEval = evaluateAgainstBaseline(effectiveUrl, {
        bufferSec: status.bufferSec,
        bitrateKbps: status.bitrateKbps,
        liveLatency: status.liveLatency,
        droppedFrames: status.droppedFrames,
        decodedFrames: status.decodedFrames,
        qualityScore: status.qualityScore,
  }, { warmup: cfg?.baseline?.warmup, threshold: cfg?.baseline?.threshold });
      const baselineTriggered = baselineEval.ready && baselineEval.below;
      // Escalating auto-remediation based on sustained baseline deviation
      if (autoRetry && baselineEval.ready) {
        const under = baselineEval.below;
        const nowTs = Date.now();
        if (under) {
          if (baselineUnderSinceRef.current == null) baselineUnderSinceRef.current = nowTs;
        } else {
          baselineUnderSinceRef.current = null;
        }
        const since = baselineUnderSinceRef.current ? (nowTs - baselineUnderSinceRef.current) : 0;
        const hls = hlsRef.current;
        try {
          if (under && since > 3000) {
            // gentle: seek near live and attempt media recover
            if (v.seekable && v.seekable.length) {
              const end = v.seekable.end(v.seekable.length - 1);
              v.currentTime = Math.max(0, end - 2);
            }
            hls?.recoverMediaError();
            setRemediationLog((l)=>[...l.slice(-49), { ts: Date.now(), msg: 'gentle: recover + seek live' }]);
            publishEvent('autoRemediate.gentle', { since });
          }
          if (under && since > 8000) {
            // moderate: restart loading and cap to lowest level temporarily
            hls?.stopLoad(); hls?.startLoad();
            if (levels.length) setCurrentLevel(levels.length - 1);
            setRemediationLog((l)=>[...l.slice(-49), { ts: Date.now(), msg: 'moderate: restart + cap lowest' }]);
            publishEvent('autoRemediate.moderate', { since });
          }
          if (under && since > 15000) {
            // aggressive: rotate to next backup source (wrap)
            if (backupsList.length > 0) {
              const nextIdx = (activeSourceIndex + 1) % (backupsList.length + 1);
              setActiveSourceIndex(nextIdx);
              setReloadNonce((n) => n + 1);
              setRemediationLog((l)=>[...l.slice(-49), { ts: Date.now(), msg: `aggressive: failover → ${nextIdx}` }]);
              publishEvent('autoRemediate.aggressive', { toIndex: nextIdx, since });
            }
          }
        } catch { /* ignore remediation errors */ }
      }
      const healthy = !unhealthy && (quality.level !== 'red');
      setHealthyCount(c => healthy ? Math.min(c + 1, 10) : Math.max(0, c - 1));
  // Auto-activate slate on high/critical unless user suppressed it
  if ((vr.severity === 'high' || vr.severity === 'critical') && !showSlate && !slateSuppressed) setShowSlate(true);
      // Ad fallback loop controller
      if (adsEnabled) {
        // Enter fallback driven by baseline or strong validator signal
        if ((baselineTriggered || unhealthy) && mode === 'live') {
          // Show a BRB slate before ads
          startBrbThenAd(cfg?.baseline?.brbSeconds ?? 15);
        }
        // Exit fallback when stable for a couple cycles
        if (healthy && mode !== 'live' && healthyCount >= 2) {
          stopAdsAndReturnLive();
        }
      }
      // Auto JIRA ticket depending on severity
      try {
        const cfg = getMetricsConfig();
        const threshold = cfg?.jira?.threshold ?? 'critical';
        const rank = (s: string) => ({ low: 0, medium: 1, high: 2, critical: 3 } as any)[s] ?? 0;
    if (cfg?.jira?.enabled && cfg.jira.apiUrl && rank(vr.severity) >= rank(threshold)) {
          const last = lastJiraAutoRef.current;
          const now = Date.now();
          // rate-limit: once per 2 minutes per player unless severity increases
          if (!last || now - last.ts > 120000 || rank(vr.severity) > rank(last.severity)) {
            lastJiraAutoRef.current = { ts: now, severity: vr.severity };
            const payload = {
              ts: now,
              severity: vr.severity,
              issues: vr.issues,
              slate: slateText,
              url,
              provider,
              sourceIndex: activeSourceIndex,
              auto: true,
            };
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (cfg.jira.authHeader) headers['Authorization'] = cfg.jira.authHeader;
      fetch(cfg.jira.apiUrl, { method: 'POST', headers, body: JSON.stringify(payload) }).catch(() => {});
          }
        }
      } catch { /* ignore */ }
      // Update metrics status indicator
      setMetricsUi(getMetricsStatus());
    }, 3000);
    return () => clearInterval(interval);
  }, [autoRetry, lastHealthTs, backupsList.length, activeSourceIndex, liveLatency, audioRms, silentSec, provider, showSlate]);

  // Re-arm slate after the stream is healthy for a bit
  useEffect(() => {
    if (healthyCount >= 2 && slateSuppressed) setSlateSuppressed(false);
  }, [healthyCount, slateSuppressed]);

  // Respond to level selection changes
  useEffect(() => {
    const hls = hlsRef.current;
    if (!hls) return;
    hls.currentLevel = currentLevel; // -1 auto
  }, [currentLevel]);

  // Ad helpers
  const destroyAdPlayer = useCallback(() => {
    try { adHlsRef.current?.destroy(); } catch { /* ignore */ }
    adHlsRef.current = null;
    const v = adVideoRef.current; if (v) { try { v.pause(); v.removeAttribute('src'); v.load(); } catch { /* ignore */ } }
  }, []);

  const playNextAd = useCallback(async () => {
    const v = adVideoRef.current; if (!v) return;
    if (!ads.length) { setMode('slate'); scheduleSlateToAd(); return; }
    const next = ads[adIndexRef.current % ads.length];
    adIndexRef.current++;
    // Load source
    destroyAdPlayer();
  setMode('ad');
  // announce program decision
  const ev = { mode: 'ad' as const };
  publishEvent('program.output', ev);
  forwardProgramOutput(ev).catch(() => {});
    const isHls = /\.m3u8($|\?)/i.test(next.src);
    try {
      if (isHls && Hls.isSupported()) {
        const h = new Hls({ enableWorker: true, lowLatencyMode: false });
        adHlsRef.current = h;
        h.attachMedia(v);
        h.on(Hls.Events.MEDIA_ATTACHED, () => h.loadSource(next.src));
        h.on(Hls.Events.MANIFEST_PARSED, () => { v.play().catch(() => {}); });
      } else if (v.canPlayType('application/vnd.apple.mpegurl') && isHls) {
        v.src = next.src;
        await v.play().catch(() => {});
      } else {
        v.src = next.src;
        await v.play().catch(() => {});
      }
    } catch {
      // move to next quickly on error
      scheduleSlateToAd(1000);
      return;
    }
    // Setup end timer if duration provided
    if (next.duration && Number.isFinite(next.duration)) {
      setTimeout(() => {
        if (mode === 'ad') {
          setMode('slate');
          scheduleSlateToAd();
        }
      }, next.duration * 1000);
    }
  }, [ads, destroyAdPlayer]);

  // Cleanup ad resources on unmount
  useEffect(() => {
    return () => {
      try { adHlsRef.current?.destroy(); } catch { /* ignore */ }
      adHlsRef.current = null;
    };
  }, []);

  const scheduleSlateToAd = useCallback((delayMs: number = 3000) => {
    if (slateTimerRef.current) clearTimeout(slateTimerRef.current);
    slateTimerRef.current = setTimeout(() => { if (mode !== 'live' && adsEnabled) playNextAd(); }, delayMs);
  }, [adsEnabled, mode, playNextAd]);

  const startBrbThenAd = useCallback((seconds: number = 15) => {
    // Display slate for 15 seconds with countdown text before switching to ads
    setMode('slate');
    setShowSlate(true);
    setSlateSuppressed(false);
    setBrbCountdown(seconds);
    if (brbIntervalRef.current) { window.clearInterval(brbIntervalRef.current); brbIntervalRef.current = null; }
    brbIntervalRef.current = window.setInterval(() => {
      setBrbCountdown((c) => {
        const next = Math.max(0, c - 1);
        if (next === 0) {
          if (brbIntervalRef.current) { window.clearInterval(brbIntervalRef.current); brbIntervalRef.current = null; }
          scheduleSlateToAd(0);
        }
        return next;
      });
    }, 1000) as unknown as number;
  // publish program decision for downstream systems
  const ev = { mode: 'slate_brb' as const, seconds };
  publishEvent('program.output', ev);
  forwardProgramOutput(ev).catch(() => {});
  }, [scheduleSlateToAd]);

  const stopAdsAndReturnLive = useCallback(() => {
    if (slateTimerRef.current) { clearTimeout(slateTimerRef.current); slateTimerRef.current = null; }
    destroyAdPlayer();
    setMode('live');
    setShowSlate(false);
  if (brbIntervalRef.current) { window.clearInterval(brbIntervalRef.current); brbIntervalRef.current = null; }
    const vid = videoRef.current; if (vid) vid.play().catch(() => {});
  const ev = { mode: 'live' as const };
  publishEvent('program.output', ev);
  forwardProgramOutput(ev).catch(() => {});
  }, [destroyAdPlayer]);

  // Respond to track selections
  useEffect(() => {
    const hls: any = hlsRef.current as any;
    if (!hls) return;
    if (audioTrackId >= 0) hls.audioTrack = audioTrackId;
  }, [audioTrackId]);
  useEffect(() => {
    const hls: any = hlsRef.current as any;
    if (!hls) return;
    if (subtitleTrackId >= 0) hls.subtitleTrack = subtitleTrackId; else if (subtitleTrackId === -1) hls.subtitleDisplay = false;
  }, [subtitleTrackId]);

  // Attach basic media listeners for state & stats
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;

    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onTime = () => setBufferSec(getBufferedSeconds(v));
    const onProg = () => setBufferSec(getBufferedSeconds(v));

    v.addEventListener('play', onPlay);
    v.addEventListener('playing', onPlay);
    v.addEventListener('pause', onPause);
    v.addEventListener('timeupdate', onTime);
    v.addEventListener('progress', onProg);

    const interval = setInterval(() => {
      const q = getPlaybackQuality(v);
      setDroppedFrames(q.droppedVideoFrames || 0);
      setDecodedFrames(q.totalVideoFrames || 0);
    }, 1000);

    return () => {
      v.removeEventListener('play', onPlay);
      v.removeEventListener('playing', onPlay);
      v.removeEventListener('pause', onPause);
      v.removeEventListener('timeupdate', onTime);
      v.removeEventListener('progress', onProg);
      clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = isMuted;
  }, [isMuted]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.volume = volume;
  }, [volume]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.playbackRate = playbackRate;
  }, [playbackRate]);

  // Passive audio metering (best-effort)
  useEffect(() => {
    const v: any = videoRef.current as any;
    if (!v || typeof v.captureStream !== 'function') return;
    let raf = 0;
    let audioCtx: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    try {
      const stream = v.captureStream();
      audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const source = audioCtx.createMediaStreamSource(stream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      let silentFor = 0;
      const tick = () => {
        if (!analyser) return;
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) { const x = (data[i] - 128) / 128; sum += x * x; }
        const rms = Math.sqrt(sum / data.length);
        setAudioRms(rms);
        if (rms < 0.01) silentFor += 0.25; else silentFor = 0;
        setSilentSec(silentFor);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    } catch {
      // ignore metering errors
    }
    return () => {
  if (raf) cancelAnimationFrame(raf);
  try { analyser?.disconnect(); } catch { /* ignore */ }
  try { audioCtx?.close(); } catch { /* ignore */ }
    };
  }, []);

  const getBufferedSeconds = (video: HTMLVideoElement) => {
    const { currentTime, buffered } = video;
    for (let i = 0; i < buffered.length; i++) {
      const start = buffered.start(i);
      const end = buffered.end(i);
      if (currentTime >= start && currentTime <= end) return Math.max(0, end - currentTime);
    }
    return 0;
  };

  const getPlaybackQuality = (video: HTMLVideoElement) => {
    const anyVid: any = video as any;
    if (typeof anyVid.getVideoPlaybackQuality === 'function') {
      return anyVid.getVideoPlaybackQuality();
    }
    return {
      droppedVideoFrames: anyVid.webkitDroppedFrameCount || 0,
      totalVideoFrames: anyVid.webkitDecodedFrameCount || 0,
    } as any;
  };

  const scheduleRetry = (kind: 'network' | 'media') => {
    if (retryTimerRef.current) return; // already scheduled
    const attempt = retryCount + 1;
    const backoffMs = Math.min(30000, Math.pow(2, attempt) * 1000);
    retryTimerRef.current = setTimeout(() => {
      retryTimerRef.current = null;
      setRetryCount(attempt);
      const hls = hlsRef.current;
      if (!hls) return;
      if (kind === 'network') hls.startLoad();
      else hls.recoverMediaError();
    }, backoffMs);
  };

  const reloadSource = useCallback(() => {
    // Force full re-init by bumping nonce
    setRetryCount(0);
    setLastError(null);
    setReloadNonce((n) => n + 1);
  }, []);

  const forceLowestQuality = useCallback(() => {
    if (!levels.length) return;
    setCurrentLevel(levels.length - 1);
  }, [levels]);

  const setAutoQuality = useCallback(() => setCurrentLevel(-1), []);

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current as any;
    if (!el) return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else el.requestFullscreen?.().catch(() => {});
  }, []);

  const goLive = useCallback(() => {
    const vid = videoRef.current; if (!vid) return;
    try {
      if (vid.seekable && vid.seekable.length) {
        const end = vid.seekable.end(vid.seekable.length - 1);
        vid.currentTime = Math.max(0, end - 3);
      }
    } catch { /* ignore */ }
  }, []);

  const togglePiP = useCallback(async () => {
    const v = videoRef.current as any;
    if (!v) return;
    try {
      if (document.pictureInPictureElement) {
        await (document as any).exitPictureInPicture();
      } else if (v.requestPictureInPicture) {
        await v.requestPictureInPicture();
      }
  } catch {
      // ignore PiP errors (unsupported or denied)
    }
  }, []);

  const takeScreenshot = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    const canvas = document.createElement('canvas');
    canvas.width = v.videoWidth || 1280;
    canvas.height = v.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    try {
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'frame.png';
        a.click();
        URL.revokeObjectURL(url);
      });
  } catch {
      // ignore capture errors
    }
  }, []);

  const copyDiagnostics = useCallback(async () => {
    const lvl = currentLevel >= 0 ? levels[currentLevel] : null;
    const diag = {
      url,
      currentLevel,
      resolution: lvl?.height ?? lvl?.attrs?.RESOLUTION ?? 'auto',
      bufferSec,
      bitrateKbps,
      droppedFrames,
      decodedFrames,
      lastError,
      playbackRate,
      autoRetry,
    };
  try { await navigator.clipboard.writeText(JSON.stringify(diag, null, 2)); } catch { /* clipboard not available */ }
  }, [url, currentLevel, levels, bufferSec, bitrateKbps, droppedFrames, decodedFrames, lastError, playbackRate, autoRetry]);


  const playPause = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
  if (v.paused) { v.play().then(() => publishEvent('play')).catch(() => {}); }
  else { v.pause(); publishEvent('pause'); }
  }, []);

  // Keyboard shortcuts on container (registered after handlers are defined)
  useEffect(() => {
    const el = containerRef.current;
    const v = videoRef.current;
    if (!el || !v) return;
    const onKey = (e: KeyboardEvent) => {
      switch (e.key.toLowerCase()) {
        case ' ': // play/pause
          e.preventDefault();
          playPause();
          break;
        case 'm': // mute
          setIsMuted((m) => !m);
          break;
        case 'f': // fullscreen
          toggleFullscreen();
          break;
        case 'p': // PiP
          togglePiP();
          break;
        case '[': // slower
          setPlaybackRate((r) => Math.max(0.25, +(r - 0.25).toFixed(2)));
          break;
        case ']': // faster
          setPlaybackRate((r) => Math.min(4, +(r + 0.25).toFixed(2)));
          break;
        case 'r': // reload
          reloadSource();
          break;
        case 's': // screenshot
          takeScreenshot();
          break;
        case 'o': // overlay
          setShowStats((s) => !s);
          break;
      }
    };
    el.addEventListener('keydown', onKey as any);
    el.tabIndex = 0; // focusable
    return () => { el.removeEventListener('keydown', onKey as any); };
  }, [playPause, toggleFullscreen, togglePiP, reloadSource, takeScreenshot]);

  const statsLabel = useMemo(() => {
    const lvl = currentLevel >= 0 ? levels[currentLevel] : null;
    let res = 'auto';
    if (lvl?.height) {
      res = `${lvl.height}p`;
    } else if (lvl?.attrs?.RESOLUTION) {
      const parts = String(lvl.attrs.RESOLUTION).split('x');
      res = parts[1] ? `${parts[1]}p` : 'auto';
    }
    const srcTag = provider === 'aws-mediapackage' ? 'AWS MP' : activeSourceIndex > 0 ? `B${activeSourceIndex}` : 'Primary';
    const lat = liveLatency ? ` • Live-Δ: ${liveLatency}s` : '';
    return `Src: ${srcTag} • Lvl: ${currentLevel >= 0 ? currentLevel : 'Auto'} • Res: ${res} • Buf: ${bufferSec.toFixed(1)}s • BR: ${bitrateKbps} kbps • Drop: ${droppedFrames}/${decodedFrames || 0}${lat}`;
  }, [currentLevel, levels, bufferSec, bitrateKbps, droppedFrames, decodedFrames, provider, activeSourceIndex, liveLatency]);

  const uid = useId();
  const volId = `vol-${uid}`;
  const retryId = `retry-${uid}`;
  const qualityId = `quality-${uid}`;

  const createJira = useCallback(async () => {
    try {
      const payload = {
        ts: Date.now(),
        severity: validation.severity,
        issues: validation.issues,
        slate: slateText,
        url,
        provider,
        sourceIndex: activeSourceIndex,
      };
      const cfg = getMetricsConfig();
  const endpoint = cfg?.jira?.apiUrl || '/api/jira';
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cfg?.jira?.authHeader) headers['Authorization'] = cfg.jira.authHeader;
  await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(payload) });
      try { toast.push('Jira ticket requested'); } catch { /* ignore */ }
    } catch {
      try { toast.push('Jira request failed'); } catch { /* ignore */ }
    }
  }, [validation, slateText, url, provider, activeSourceIndex]);

  const notifySlack = useCallback(async () => {
    try {
      const cfg = getMetricsConfig() as any;
      const hook: string | undefined = cfg?.slack?.webhookUrl;
      if (!hook) { try { toast.push('Slack webhook not configured'); } catch { /* ignore */ } return; }
      const text = `HLS_Dash alert: severity=${validation.severity} url=${url} provider=${provider ?? '-'} issues=${validation.issues.join('; ')}`;
      await fetch(hook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
      try { toast.push('Slack notified'); } catch { /* ignore */ }
    } catch {
      try { toast.push('Slack notify failed'); } catch { /* ignore */ }
    }
  }, [validation, url, provider]);

  // Compute baseline evaluation once per render for UI accents
  const baselineEvalForUi = useMemo(() => {
    try {
      return evaluateAgainstBaseline(effectiveUrl, {
        bufferSec,
        bitrateKbps,
        liveLatency,
        droppedFrames,
        decodedFrames,
        qualityScore: quality.score,
      }, { warmup: getMetricsConfig()?.baseline?.warmup, threshold: getMetricsConfig()?.baseline?.threshold });
    } catch { return { ready: false, below: false, score: 0 } as any; }
  }, [effectiveUrl, bufferSec, bitrateKbps, liveLatency, droppedFrames, decodedFrames, quality.score]);

  const baselineSeverity = (() => {
    if (!baselineEvalForUi?.ready) return 'gray';
    if (!baselineEvalForUi.below) return 'green';
    return (baselineEvalForUi.score || 0) > 0.6 ? 'red' : 'orange';
  })();
  const severityColor = baselineSeverity === 'green' ? '#19b36b' : baselineSeverity === 'orange' ? '#ff9f1a' : baselineSeverity === 'red' ? '#ff4d4f' : '#a0a3a8';
  const borderStyle = `2px solid ${severityColor}`;
  const trend = baselineEvalForUi?.ready ? (baselineEvalForUi.below ? 'declining' : 'steady') : 'warming';
  const trendColor = trend === 'declining' ? '#ff6b6b' : trend === 'steady' ? '#9be58f' : '#ffd27f';

  return (
  <div ref={containerRef} style={{ display: 'flex', flexDirection: 'column', gap: 8, border: borderStyle, boxShadow: `0 0 0 2px ${severityColor}22`, borderRadius: 10, padding: 8, height: '100%', background: 'var(--panel)' }}>
    <div style={{ position: 'relative', aspectRatio: '16 / 9' as any }}>
        {/* Live stream video */}
        <video
          ref={videoRef}
      style={{ width: '100%', height: '100%', background: '#000', borderRadius: 8, objectFit: 'cover' }}
          controls={controls}
          muted={isMuted}
          poster={poster}
          playsInline
        >
          <track kind="captions" label="English" srcLang="en" src="data:text/vtt;base64,V0VCVlRUCg==" default />
        </video>
        {/* Ad video overlay (visible only in ad mode) */}
        <video
          ref={adVideoRef}
          style={{ display: mode === 'ad' ? 'block' : 'none', position: 'absolute', inset: 0, width: '100%', height: '100%', background: '#000', borderRadius: 8, objectFit: 'cover' }}
          muted={false}
          playsInline
          controls={false}
        />
        {/* Status & badges (no color severity list; tile border reflects quality) */}
        <div style={{ position: 'absolute', right: 8, top: 8, display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-end' }}>
          {/* Baseline trend badge */}
          <div title="AI Baseline" style={{ background: 'rgba(0,0,0,0.6)', color: trendColor, fontSize: 11, padding: '2px 8px', borderRadius: 999, border: `1px solid ${trendColor}` }}>
            {trend.toUpperCase()}
          </div>
          <div title="Metrics" style={{ background: 'rgba(0,0,0,0.55)', color: '#9fd3ff', fontSize: 10, padding: '2px 6px', borderRadius: 6 }}>
            {metricsUi.enabled ? `q:${metricsUi.queuedStatuses}/${metricsUi.queuedEvents}` : 'metrics: off'}
          </div>
          <div title="Program" style={{ background: 'rgba(0,0,0,0.55)', color: '#e5e7eb', fontSize: 10, padding: '2px 6px', borderRadius: 6 }}>
            mode: {mode}
          </div>
          {mode !== 'live' && adsEnabled && (
            <div title="Ad fallback" style={{ background: 'rgba(0,0,0,0.55)', color: '#ffd27f', fontSize: 10, padding: '2px 6px', borderRadius: 6 }}>ads: {mode}</div>
          )}
        </div>
        {/* Audio RMS mini-meter */}
        {getMetricsConfig()?.features?.showAudioMeter !== false && (
          <div style={{ position: 'absolute', left: 8, top: 8, width: 120, height: 8, background: 'rgba(255,255,255,0.2)', borderRadius: 4, overflow: 'hidden' }}>
            <div style={{ width: `${Math.min(100, Math.round(audioRms * 200))}%`, height: '100%', background: '#4db3ff' }} />
          </div>
        )}
        {/* Stats overlay */}
        {showStats && (
          <div style={{ position: 'absolute', left: 8, bottom: 8, background: 'rgba(0,0,0,0.6)', color: '#fff', fontSize: 11, padding: '4px 6px', borderRadius: 4 }}>
            {statsLabel}
            {lastError && (
              <div style={{ color: '#ff8b8b', marginTop: 4 }}>Err: {lastError}</div>
            )}
            <div style={{ marginTop: 4 }}>Q: {quality.score} ({quality.level})</div>
            <div>Audio: {Math.round(audioRms * 100)}% {silentSec > 5 ? '• silence' : ''}</div>
          </div>
        )}
        {/* Technical issues / BRB overlay as centered card (hidden during ads) */}
        {showSlate && mode !== 'ad' && (
          <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.6)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
            <div style={{ width: 'min(560px, 92%)', maxHeight: '70%', background: '#0e0f10', border: '1px solid #2a2a2a', borderRadius: 10, boxShadow: '0 10px 30px rgba(0,0,0,0.4)', display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', borderBottom: '1px solid #1d1d1e' }}>
                <strong style={{ fontSize: 14 }}>{brbCountdown > 0 ? 'We’ll be right back' : 'Technical Issues'}</strong>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button onClick={async () => { try { await navigator.clipboard?.writeText(slateText); toast.push('Slate copied'); } catch { toast.push('Copy failed'); } }} title="Copy slate">Copy</button>
                  <button onClick={createJira} title="Create Jira">Create Jira</button>
                  <button onClick={notifySlack} title="Notify Slack">Slack</button>
                  <button onClick={() => { setShowSlate(false); setSlateSuppressed(true); }} title="Close">Close</button>
                </div>
              </div>
              <div style={{ padding: 12, overflow: 'auto' }}>
                {brbCountdown > 0 ? (
                  <div style={{ fontSize: 16, lineHeight: 1.6 }}>
                    Please don’t go anywhere — the event will be right back.
                    <div style={{ marginTop: 6, fontSize: 14 }}>Starting sponsored content in {brbCountdown}s…</div>
                  </div>
                ) : (
                  <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, lineHeight: 1.35, margin: 0 }}>{slateText}</pre>
                )}
                {adsEnabled && brbCountdown === 0 && (
                  <div style={{ fontSize: 12, opacity: 0.9, marginTop: 8 }}>Stay tuned — we’ll run sponsored content until the stream recovers.</div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Toolbar (compact primary row + advanced) */}
  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, background: 'var(--panel-2)', borderRadius: 8, padding: 8, border: '1px solid var(--border)' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <button onClick={playPause} style={{ padding: '4px 8px' }}>{isPlaying ? 'Pause' : 'Play'}</button>
          <button onClick={() => setIsMuted((m) => !m)} style={{ padding: '4px 8px' }}>{isMuted ? 'Unmute' : 'Mute'}</button>
          <label style={{ fontSize: 12, color: '#666', display: 'flex', alignItems: 'center', gap: 6 }}>
            Ads
            <input type="checkbox" checked={adsEnabled} onChange={(e) => { const on = e.target.checked; setAdsEnabled(on); if (!on) { stopAdsAndReturnLive(); } }} />
          </label>
      <button onClick={reloadSource} style={{ padding: '4px 8px' }}>Reload</button>
          <button onClick={goLive} style={{ padding: '4px 8px' }}>Go Live</button>
          {levels.length > 0 && (
            <>
              <label htmlFor={qualityId} style={{ fontSize: 12, color: '#666' }}>Quality:</label>
        <select id={qualityId} value={currentLevel} onChange={(e) => setCurrentLevel(parseInt(e.target.value, 10))} style={{ padding: '4px 8px' }} disabled={!ready || mode==='ad'}>
                <option value={-1}>Auto</option>
                {levels.map((lvl, i) => {
                  const key = `${lvl.bitrate}-${lvl.height ?? 'h0'}-${lvl.name ?? 'n'}`;
                  return (<option key={key} value={i}>{fmtLevelLabel(lvl, i)}</option>);
                })}
              </select>
        <button onClick={setAutoQuality} style={{ padding: '4px 8px' }} disabled={!ready || mode==='ad'}>Auto</button>
        <button onClick={forceLowestQuality} style={{ padding: '4px 8px' }} disabled={!ready || mode==='ad'}>Lowest</button>
            </>
          )}
          <button onClick={() => setShowAdvanced((s) => !s)} style={{ marginLeft: 'auto', padding: '4px 8px' }}>{showAdvanced ? 'Less' : 'More'}</button>
          <label style={{ fontSize: 12, color: '#666', display:'flex', alignItems:'center', gap:6 }}>
            Show Remediations
            <input type="checkbox" checked={showRemediationLog} onChange={(e)=>setShowRemediationLog(e.target.checked)} />
          </label>
        </div>
        {showAdvanced && (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            <label htmlFor={volId} style={{ fontSize: 12, color: '#666' }}>Vol</label>
            <input id={volId} type="range" min={0} max={1} step={0.05} value={volume} onChange={(e) => setVolume(parseFloat(e.target.value))} />
            <button onClick={() => setShowStats((s) => !s)} style={{ padding: '4px 8px' }}>{showStats ? 'Hide Stats' : 'Show Stats'}</button>
            <label htmlFor={retryId} style={{ fontSize: 12, color: '#666' }}>Auto-retry</label>
            <input id={retryId} type="checkbox" checked={autoRetry} onChange={(e) => setAutoRetry(e.target.checked)} />
            <button onClick={togglePiP} style={{ padding: '4px 8px' }}>PiP</button>
            <button onClick={takeScreenshot} style={{ padding: '4px 8px' }}>Screenshot</button>
            <label style={{ fontSize: 12, color: '#666' }}>Rate</label>
            <select value={playbackRate} onChange={(e) => setPlaybackRate(parseFloat(e.target.value))}>
              {[0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => (<option key={r} value={r}>{r}x</option>))}
            </select>
            <button onClick={copyDiagnostics} style={{ padding: '4px 8px' }}>Copy diag</button>
            <button onClick={() => setShowSlate((s) => !s)} style={{ padding: '4px 8px' }}>{showSlate ? 'Hide Slate' : 'Show Slate'}</button>
            {audioTracks.length > 0 && (
              <>
                <label style={{ fontSize: 12, color: '#666' }}>Audio</label>
                <select value={audioTrackId} onChange={(e) => setAudioTrackId(parseInt(e.target.value, 10))}>
                  {audioTracks.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </>
            )}
            {subtitleTracks.length > 0 && (
              <>
                <label style={{ fontSize: 12, color: '#666' }}>Subs</label>
                <select value={subtitleTrackId} onChange={(e) => setSubtitleTrackId(parseInt(e.target.value, 10))}>
                  <option value={-1}>Off</option>
                  {subtitleTracks.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </>
            )}
            <select aria-label="Remediate" title="Remediate" disabled={!ready} onChange={(e) => {
          const v = e.target.value; e.currentTarget.value = '';
          const hls = hlsRef.current;
          switch (v) {
            case 'recover':
              hls?.recoverMediaError(); break;
            case 'restart':
              hls?.stopLoad(); hls?.startLoad(); break;
            case 'seeklive': {
              const vid = videoRef.current; if (vid && vid.seekable.length) {
                const end = vid.seekable.end(vid.seekable.length - 1); vid.currentTime = Math.max(0, end - 3);
              }
              break;
            }
            case 'hardreload':
              reloadSource(); break;
            case 'cap360p': {
              const idx = levels.findIndex(l => (l.height || 0) <= 360);
              if (idx >= 0) setCurrentLevel(idx);
              break;
            }
            case 'cap720p': {
              const idx = levels.findIndex(l => (l.height || 0) <= 720);
              if (idx >= 0) setCurrentLevel(idx);
              break;
            }
            case 'cap1080p': {
              const idx = levels.findIndex(l => (l.height || 0) <= 1080);
              if (idx >= 0) setCurrentLevel(idx);
              break;
            }
            case 'backup':
              if (backupsList.length > 0) {
                setActiveSourceIndex((i) => (i + 1) % (backupsList.length + 1));
                setReloadNonce((n) => n + 1);
              }
              break;
          }
        }}>
              <option value="">Select…</option>
              <option value="recover">Recover media</option>
              <option value="restart">Restart load</option>
              <option value="seeklive">Seek live edge</option>
              <option value="hardreload">Hard reload</option>
              <option value="cap360p">Cap ≤360p</option>
              <option value="cap720p">Cap ≤720p</option>
              <option value="cap1080p">Cap ≤1080p</option>
              <option value="backup">Switch to backup</option>
            </select>
            <button onClick={() => {
              // One-click remediation: reset baseline, lowest quality, seek live, restart load
              try { resetBaseline(effectiveUrl); } catch {/* ignore */}
              forceLowestQuality();
              const hls = hlsRef.current; try { hls?.stopLoad(); hls?.startLoad(); } catch { /* ignore */ }
              goLive();
            }} style={{ padding: '4px 8px' }} disabled={!ready}>Remediate</button>
            <button onClick={toggleFullscreen} style={{ padding: '4px 8px' }}>Full</button>
          </div>
        )}
  {/* audio/subtitle selectors moved to advanced */}
      </div>
      {showRemediationLog && (
        <div className="panel" style={{ marginTop: 6, padding: 6, maxHeight: 120, overflow: 'auto' }}>
          <div style={{ fontSize: 12, color: '#888', marginBottom: 4 }}>Auto-remediation log</div>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {remediationLog.map((r,idx)=>(<li key={idx} style={{ fontSize: 12, color: '#cfd3da' }}>
              <span style={{ color: '#9aa3b2' }}>{new Date(r.ts).toLocaleTimeString()}</span> — {r.msg}
            </li>))}
          </ul>
        </div>
      )}
    </div>
  );
};

export default HlsPlayer;
