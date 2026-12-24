let ctx = null;
let muted = false;
let lastShotAt = 0;

export function unlockAudio() {
  if (!ctx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) ctx = new AudioCtx();
  }
  if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
}

export function setMuted(val) { muted = val; }
export function isMuted() { return muted; }

function tone(freq, endFreq, dur, type = 'triangle', gainVal = 0.16) {
  if (muted || !ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
  gain.gain.setValueAtTime(gainVal, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(now);
  osc.stop(now + dur + 0.01);
}

function noiseBurst(dur, cutoff = 1600, gainVal = 0.22) {
  if (muted || !ctx) return;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = cutoff;
  const gain = ctx.createGain();
  gain.gain.value = gainVal;
  src.connect(filter).connect(gain).connect(ctx.destination);
  src.start();
}

export function playShot(weaponId) {
  const now = performance.now();
  if (now - lastShotAt < 45) return;
  lastShotAt = now;
  if (weaponId === 'sniper') {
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
  tone(420, 260, 0.06, 'square', 0.08);
  setTimeout(() => tone(620, 820, 0.06, 'square', 0.08), 220);
}

export function playSwitch() { tone(520, 340, 0.05, 'triangle', 0.07); }
export function playEmpty() { tone(300, 180, 0.04, 'square', 0.09); }
export function playHurt() { tone(140, 55, 0.18, 'sawtooth', 0.2); }
