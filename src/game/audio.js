let ctx = null;
let noiseBuf = null;
let muted = false;
let lastShotAt = 0;

function ensureNoiseBuf() {
  if (!ctx || noiseBuf) return noiseBuf;
  const len = Math.floor(ctx.sampleRate * 0.35);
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
    ensureNoiseBuf();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  }
}

export function setMuted(val) { muted = val; }
export function isMuted() { return muted; }

function tone(freq, endFreq, dur, type = 'triangle', gainVal = 0.16, delaySec = 0) {
  if (muted || !ctx) return;
  const now = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
  gain.gain.setValueAtTime(gainVal, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(now);
  osc.stop(now + dur + 0.015);
}

function noiseBurst(dur, cutoff = 1600, gainVal = 0.22, filterType = 'lowpass') {
  if (muted || !ctx) return;
  const buf = ensureNoiseBuf();
  if (!buf) return;
  const now = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.value = cutoff;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(gainVal, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
  src.connect(filter).connect(gain).connect(ctx.destination);
  src.start(now);
  src.stop(now + dur + 0.015);
}

export function playShot(weaponId) {
  const now = performance.now();
  if (now - lastShotAt < 45) return;
  lastShotAt = now;
  if (weaponId === 'm4a1') {
    noiseBurst(0.12, 2600, 0.27);
    noiseBurst(0.038, 3400, 0.14, 'highpass');
    tone(205, 56, 0.085, 'sawtooth', 0.17);
  } else if (weaponId === 'sniper') {
    noiseBurst(0.28, 2600, 0.3);
    tone(190, 42, 0.25, 'sawtooth', 0.2);
  } else if (weaponId === 'shotgun') {
    noiseBurst(0.22, 1200, 0.32);
    tone(140, 38, 0.18, 'square', 0.16);
  } else if (weaponId === 'smg') {
    noiseBurst(0.06, 2200, 0.16);
    tone(280, 95, 0.05, 'triangle', 0.1);
  } else {
    noiseBurst(0.09, 1900, 0.2);
    tone(240, 75, 0.08, 'triangle', 0.14);
  }
}

export function playHit(isHead = false) {
  tone(isHead ? 1320 : 880, isHead ? 1760 : 620, 0.07, 'sine', 0.18);
}

export function playReload() {
  tone(420, 260, 0.06, 'square', 0.08, 0);
  tone(620, 820, 0.06, 'square', 0.08, 0.22);
}

export function playSwitch() { tone(520, 340, 0.05, 'triangle', 0.07); }
export function playEmpty() { tone(300, 180, 0.04, 'square', 0.09); }
export function playHurt() { tone(140, 55, 0.18, 'sawtooth', 0.2); }
