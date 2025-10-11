import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import Hls, { type Level, type ErrorData } from 'hls.js';

type HlsPlayerProps = {
  url: string;
  autoPlay?: boolean;
  muted?: boolean;
  controls?: boolean;
  poster?: string;
  onError?: (err: unknown) => void;
};

const fmtLevelLabel = (lvl: Level, idx: number) => {
  const height = lvl.height ? `${lvl.height}p` : `${Math.round((lvl.attrs?.RESOLUTION?.split('x')[1] as any) || 0)}p`;
  const bitrateStr = lvl.bitrate ? `${Math.round(lvl.bitrate / 1000)} kbps` : '';
  const sep = bitrateStr ? ` • ${bitrateStr}` : '';
  return `${height}${sep} (L${idx})`;
};

export const HlsPlayer: React.FC<HlsPlayerProps> = ({ url, autoPlay = true, muted = true, controls = true, poster, onError }) => {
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

  // (re)load when URL changes
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !url) return;

    // Cleanup previous instance
    if (hlsRef.current) {
      try { hlsRef.current.destroy(); } catch (e) { onError?.(e); }
      hlsRef.current = null;
    }

    if (Hls.isSupported()) {
      const hls = new Hls({ enableWorker: true });
      hlsRef.current = hls;
      hls.attachMedia(video);
      hls.on(Hls.Events.MEDIA_ATTACHED, () => {
        hls.loadSource(url);
      });
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        setLevels(hls.levels);
        setCurrentLevel(-1);
        if (autoPlay) video.play().catch(() => {});
  // Clear any prior error on successful parse
  onError?.(null);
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
      });
      hls.on(Hls.Events.FRAG_BUFFERED, (_evt, data: any) => {
        // Update bitrate from fragment stats if available
        const loaded = data?.stats?.loaded;
        const ttfb = data?.stats?.tload && data?.stats?.tfirst ? data.stats.tload - data.stats.tfirst : 0;
        if (loaded && ttfb > 0) {
          const kbps = Math.round((loaded * 8) / (ttfb / 1000) / 1000);
          if (isFinite(kbps) && kbps > 0) setBitrateKbps(kbps);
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
              break;
            case Hls.ErrorTypes.MEDIA_ERROR:
              hls.recoverMediaError();
              if (autoRetry) scheduleRetry('media');
              break;
            default:
              // Already reported formatted error above
              hls.destroy();
              break;
          }
        } else {
          // non-fatal: report
          {
            const detailsSuffix = data.details ? `: ${data.details}` : '';
            const msg = `${data.type}${detailsSuffix}`;
            setLastError(msg);
            onError?.(msg);
          }
      console.warn('[HLS non-fatal error]', data);
        }
      });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      // Safari / native HLS
      video.src = url;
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
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, [url, autoPlay, reloadNonce]);

  // Respond to level selection changes
  useEffect(() => {
    const hls = hlsRef.current;
    if (!hls) return;
    hls.currentLevel = currentLevel; // -1 auto
  }, [currentLevel]);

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

  const playPause = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  }, []);

  const statsLabel = useMemo(() => {
    const lvl = currentLevel >= 0 ? levels[currentLevel] : null;
    let res = 'auto';
    if (lvl?.height) {
      res = `${lvl.height}p`;
    } else if (lvl?.attrs?.RESOLUTION) {
      const parts = String(lvl.attrs.RESOLUTION).split('x');
      res = parts[1] ? `${parts[1]}p` : 'auto';
    }
    return `Lvl: ${currentLevel >= 0 ? currentLevel : 'Auto'} • Res: ${res} • Buf: ${bufferSec.toFixed(1)}s • BR: ${bitrateKbps} kbps • Drop: ${droppedFrames}/${decodedFrames || 0}`;
  }, [currentLevel, levels, bufferSec, bitrateKbps, droppedFrames, decodedFrames]);

  const uid = useId();
  const volId = `vol-${uid}`;
  const retryId = `retry-${uid}`;
  const qualityId = `quality-${uid}`;

  return (
    <div ref={containerRef} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ position: 'relative' }}>
        <video
          ref={videoRef}
          style={{ width: '100%', background: '#000', borderRadius: 8 }}
          controls={controls}
          muted={isMuted}
          poster={poster}
          playsInline
        >
          <track kind="captions" label="English" srcLang="en" src="data:text/vtt;base64,V0VCVlRUCg==" default />
        </video>
        {showStats && (
          <div style={{ position: 'absolute', left: 8, bottom: 8, background: 'rgba(0,0,0,0.6)', color: '#fff', fontSize: 11, padding: '4px 6px', borderRadius: 4 }}>
            {statsLabel}
            {lastError && (
              <div style={{ color: '#ff8b8b', marginTop: 4 }}>Err: {lastError}</div>
            )}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        <button onClick={playPause} style={{ padding: '4px 8px' }}>{isPlaying ? 'Pause' : 'Play'}</button>
        <button onClick={() => setIsMuted((m) => !m)} style={{ padding: '4px 8px' }}>{isMuted ? 'Unmute' : 'Mute'}</button>
  <label htmlFor={volId} style={{ fontSize: 12, color: '#666' }}>Vol</label>
  <input id={volId} type="range" min={0} max={1} step={0.05} value={volume} onChange={(e) => setVolume(parseFloat(e.target.value))} />
  <button onClick={toggleFullscreen} style={{ padding: '4px 8px' }}>Full</button>
  <button onClick={() => setShowStats((s) => !s)} style={{ padding: '4px 8px' }}>{showStats ? 'Hide Stats' : 'Show Stats'}</button>
        <button onClick={reloadSource} style={{ padding: '4px 8px' }}>Reload</button>
  <label htmlFor={retryId} style={{ fontSize: 12, color: '#666' }}>Auto-retry</label>
  <input id={retryId} type="checkbox" checked={autoRetry} onChange={(e) => setAutoRetry(e.target.checked)} />
        {levels.length > 0 && (
          <>
            <label htmlFor={qualityId} style={{ fontSize: 12, color: '#666', marginLeft: 8 }}>Quality:</label>
            <select
              id={qualityId}
              value={currentLevel}
              onChange={(e) => setCurrentLevel(parseInt(e.target.value, 10))}
              style={{ padding: '4px 8px' }}
            >
              <option value={-1}>Auto</option>
              {levels.map((lvl, i) => {
                const key = `${lvl.bitrate}-${lvl.height ?? 'h0'}-${lvl.name ?? 'n'}`;
                return (
                  <option key={key} value={i}>{fmtLevelLabel(lvl, i)}</option>
                );
              })}
            </select>
            <button onClick={setAutoQuality} style={{ padding: '4px 8px' }}>Auto</button>
            <button onClick={forceLowestQuality} style={{ padding: '4px 8px' }}>Lowest</button>
          </>
        )}
      </div>
    </div>
  );
};

export default HlsPlayer;
