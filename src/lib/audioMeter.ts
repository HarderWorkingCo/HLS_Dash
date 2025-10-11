// Minimal RMS audio meter using WebAudio
export function createAudioMeter(stream: MediaStream) {
  const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
  const analyser = audioCtx.createAnalyser();
  const src = audioCtx.createMediaStreamSource(stream);
  analyser.fftSize = 512;
  src.connect(analyser);
  const data = new Uint8Array(analyser.frequencyBinCount);

  let lastRms = 0;
  function sample() {
    analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) {
      const v = (data[i] - 128) / 128;
      sum += v * v;
    }
    lastRms = Math.sqrt(sum / data.length);
    return lastRms;
  }

  function getRms() { return lastRms; }
  return { sample, getRms, destroy: () => audioCtx.close().catch(() => {}) };
}
