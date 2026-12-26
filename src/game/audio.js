let ctx = null;
let masterGain = null;
let compressor = null;
let noiseBuf = null;
let muted = false;
let lastShotAt = 0;

function ensureGraph() {
  if (!ctx) return null;
  if (!masterGain) {
    compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -10;
    compressor.knee.value = 12;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.002;
    compressor.release.value = 0.14;

    masterGain = ctx.createGain();
    masterGain.gain.value = muted ? 0 : 1.35;

    masterGain.connect(compressor);
    compressor.connect(ctx.destination);
  }
  return masterGain;
}

function ensureNoiseBuf() {
  if (!ctx || noiseBuf) return noiseBuf;
  const len = Math.floor(ctx.sampleRate * 0.75);
  noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = noiseBuf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return noiseBuf;
}

export function unlockAudio() {
  if (!ctx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      try { ctx = new AudioCtx({ latencyHint: 'interactive' }); }
      catch { ctx = new AudioCtx(); }
    }
  }
  if (ctx) {
    ensureGraph();
    ensureNoiseBuf();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  }
}

export function setMuted(val) {
  muted = val;
  if (masterGain && ctx) {
    masterGain.gain.setValueAtTime(muted ? 0 : 1.35, ctx.currentTime);
  }
}

export function isMuted() { return muted; }

function tone(freq, endFreq, dur, type = 'triangle', gainVal = 0.18, delaySec = 0) {
  if (muted || !ctx) return;
  const out = ensureGraph();
  if (!out) return;
  const now = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
  gain.gain.setValueAtTime(Math.max(0.001, gainVal), now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
  osc.connect(gain).connect(out);
  osc.start(now);
  osc.stop(now + dur + 0.02);
}

function noiseBurst(dur, cutoff = 1800, gainVal = 0.28, filterType = 'lowpass', delaySec = 0, q = 0.8) {
  if (muted || !ctx) return;
  const out = ensureGraph();
  const buf = ensureNoiseBuf();
  if (!out || !buf) return;
  const now = ctx.currentTime + delaySec;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(cutoff, now);
  filter.Q.value = q;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(Math.max(0.001, gainVal), now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
  src.connect(filter).connect(gain).connect(out);
  src.start(now);
  src.stop(now + dur + 0.02);
}

export function playShot(weaponId) {
  const now = performance.now();
  if (now - lastShotAt < 40) return;
  lastShotAt = now;

  if (weaponId === 'm4a1') {
    // Crisp 5.56 rifle crack + tight mid punch
    noiseBurst(0.032, 4200, 0.28, 'highpass', 0, 0.9);
    noiseBurst(0.11, 2400, 0.36, 'lowpass', 0, 0.7);
    tone(215, 58, 0.085, 'sawtooth', 0.22);
    tone(110, 48, 0.06, 'sine', 0.16);
  } else if (weaponId === 'sniper') {
    // Supersonic whip-crack + deep sub boom + long echo tail + bolt clack
    noiseBurst(0.04, 5200, 0.42, 'highpass', 0, 1.0);
    noiseBurst(0.14, 1900, 0.48, 'bandpass', 0, 0.6);
    noiseBurst(0.56, 850, 0.28, 'lowpass', 0.04, 0.5);
    tone(155, 32, 0.34, 'sawtooth', 0.28);
    tone(95, 28, 0.42, 'sine', 0.34);
    // Bolt-action metallic cycle
    noiseBurst(0.045, 2600, 0.14, 'bandpass', 0.36, 2.8);
    tone(980, 620, 0.035, 'square', 0.055, 0.36);
    noiseBurst(0.05, 1900, 0.16, 'bandpass', 0.54, 2.4);
    tone(680, 420, 0.04, 'square', 0.06, 0.54);
  } else if (weaponId === 'shotgun') {
    // Heavy wide low-mid blast wall + chest thump + two-step pump rack
    noiseBurst(0.05, 2200, 0.46, 'bandpass', 0, 0.45);
    noiseBurst(0.28, 920, 0.52, 'lowpass', 0, 0.7);
    tone(135, 36, 0.24, 'square', 0.28);
    tone(88, 30, 0.26, 'sine', 0.32);
    // Pump rack ("ch-chk")
    noiseBurst(0.065, 1450, 0.2, 'bandpass', 0.28, 2.0);
    noiseBurst(0.075, 1750, 0.22, 'bandpass', 0.42, 2.2);
  } else if (weaponId === 'smg') {
    // Tight high-rate mechanical pop
    noiseBurst(0.025, 3800, 0.24, 'highpass', 0, 1.0);
    noiseBurst(0.06, 2600, 0.28, 'bandpass', 0, 0.9);
    tone(320, 105, 0.048, 'triangle', 0.18);
  } else {
    // Pistol: boosted bright snap + crisp slide pop
    noiseBurst(0.035, 3800, 0.38, 'highpass', 0, 1.0);
    noiseBurst(0.11, 2100, 0.42, 'lowpass', 0, 0.8);
    tone(290, 82, 0.09, 'sawtooth', 0.22);
    tone(145, 58, 0.075, 'sine', 0.24);
  }
}

export function playHit(isHead = false) {
  tone(isHead ? 1380 : 900, isHead ? 1860 : 620, 0.075, 'sine', 0.24);
  if (isHead) noiseBurst(0.03, 5000, 0.12, 'highpass');
}

export function playReload() {
  noiseBurst(0.04, 1800, 0.14, 'bandpass', 0, 2.4);
  tone(420, 260, 0.055, 'square', 0.09, 0);
  noiseBurst(0.045, 2200, 0.16, 'bandpass', 0.22, 2.2);
  tone(620, 840, 0.06, 'square', 0.1, 0.22);
}

export function playSwitch() {
  noiseBurst(0.03, 2100, 0.1, 'bandpass', 0, 2.0);
  tone(520, 340, 0.045, 'triangle', 0.09);
}

export function playEmpty() {
  noiseBurst(0.025, 3000, 0.14, 'highpass');
  tone(340, 190, 0.04, 'square', 0.12);
}

export function playHurt() {
  tone(140, 52, 0.2, 'sawtooth', 0.26);
  noiseBurst(0.14, 650, 0.22, 'lowpass');
}
