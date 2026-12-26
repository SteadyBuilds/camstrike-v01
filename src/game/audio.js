let ctx = null;
let masterGain = null;
let compressor = null;
let noiseBuf = null;
let muted = false;
let lastShotAt = 0;

const buffers = new Map();
let loadingStarted = false;

const SFX_MAP = {
  m4a1: './sfx/m4a1.mp3',
  pistol: './sfx/pistol.mp3',
  smg: './sfx/smg.mp3',
  shotgun: './sfx/shotgun.mp3',
  shotgun_pump: './sfx/shotgun_pump.mp3',
  sniper: './sfx/sniper.mp3',
  reload_ar: './sfx/reload_ar.mp3',
  reload_pistol: './sfx/reload_pistol.mp3',
  reload_sniper: './sfx/reload_sniper.mp3'
};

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
    masterGain.gain.value = muted ? 0 : 1.15;

    masterGain.connect(compressor);
    compressor.connect(ctx.destination);
  }
  return masterGain;
}

function ensureNoiseBuf() {
  if (!ctx || noiseBuf) return noiseBuf;
  const len = Math.floor(ctx.sampleRate * 0.45);
  noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = noiseBuf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return noiseBuf;
}

async function preloadAll() {
  if (loadingStarted || !ctx) return;
  loadingStarted = true;
  await Promise.all(
    Object.entries(SFX_MAP).map(async ([key, url]) => {
      try {
        const res = await fetch(url);
        if (!res.ok) return;
        const arr = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr);
        buffers.set(key, decoded);
      } catch {
        // Keep synth fallback silently if a sample fails to load
      }
    })
  );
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
    preloadAll();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  }
}

export function setMuted(val) {
  muted = val;
  if (masterGain && ctx) {
    masterGain.gain.setValueAtTime(muted ? 0 : 1.15, ctx.currentTime);
  }
}

export function isMuted() { return muted; }

function playBuffer(key, gainVal = 1.0, rate = 1.0) {
  if (muted || !ctx) return false;
  const buf = buffers.get(key);
  const out = ensureGraph();
  if (!buf || !out) return false;

  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = rate;

  const gain = ctx.createGain();
  gain.gain.value = gainVal;

  src.connect(gain).connect(out);
  src.start(0);
  return true;
}

function tone(freq, endFreq, dur, type = 'triangle', gainVal = 0.16, delaySec = 0) {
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

function noiseBurst(dur, cutoff = 1800, gainVal = 0.25, filterType = 'lowpass', delaySec = 0) {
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

  // Slight random pitch jitter makes rapid bursts sound organic
  const jitter = 0.97 + Math.random() * 0.06;

  if (weaponId === 'sniper') {
    if (playBuffer('sniper', 1.15, 0.98 + Math.random() * 0.04)) return;
  } else if (weaponId === 'shotgun') {
    if (playBuffer('shotgun', 1.1, 0.98 + Math.random() * 0.04)) {
      const pumpDelaySec = 0.42; // tune this (0.30 - 0.55) to lock onto the 3D pump hand
      if (ctx) {
        const buf = buffers.get('shotgun_pump');
        const out = ensureGraph();
        if (buf && out) {
          const pSrc = ctx.createBufferSource();
          pSrc.buffer = buf;
          const pGain = ctx.createGain();
          pGain.gain.value = 0.9;
          pSrc.connect(pGain).connect(out);
          pSrc.start(ctx.currentTime + pumpDelaySec);
        }
      }
      return;
    }
  } else if (weaponId === 'smg') {
    if (playBuffer('smg', 0.92, 1.04 * jitter)) return;
  } else if (weaponId === 'm4a1') {
    if (playBuffer('m4a1', 0.92, 1.0 * jitter)) return;
  } else {
    if (playBuffer('pistol', 0.95, 1.0 * jitter)) return;
  }

  // Fallback synth if buffer is still loading
  noiseBurst(0.11, 2400, 0.3, 'lowpass');
  tone(220, 65, 0.08, 'sawtooth', 0.18);
}

export function playHit(isHead = false) {
  tone(isHead ? 1380 : 900, isHead ? 1860 : 620, 0.075, 'sine', 0.24);
  if (isHead) noiseBurst(0.03, 5000, 0.12, 'highpass');
}

export function playReload(weaponId) {
  if (weaponId === 'sniper') {
    if (playBuffer('reload_sniper', 0.85, 1.0)) return;
  } else if (weaponId === 'pistol') {
    if (playBuffer('reload_pistol', 0.85, 1.0)) return;
  } else {
    if (playBuffer('reload_ar', 0.8, 1.0)) return;
  }
  tone(420, 260, 0.055, 'square', 0.09, 0);
  tone(620, 840, 0.06, 'square', 0.1, 0.22);
}

export function playSwitch() {
  noiseBurst(0.03, 2100, 0.1, 'bandpass');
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
