// Solo AR Gyro Wave Mode v0.1.30
// Circular 360° radar (player center + wide-angle FOV cone + enemy dots),
// directional red hit arcs, and Web Audio 3D stereo enemy gunshots.

const DIFFICULTIES = {
  easy:   { label: 'EASY',   acc: 0.35, dmg: 8,  telegraph: 0.50, fireMin: 2.4, fireMax: 3.6, hp: 70,  speed: 5,  baseCount: 3 },
  medium: { label: 'MEDIUM', acc: 0.55, dmg: 14, telegraph: 0.36, fireMin: 1.7, fireMax: 2.8, hp: 100, speed: 9,  baseCount: 4 },
  hard:   { label: 'HARD',   acc: 0.78, dmg: 22, telegraph: 0.24, fireMin: 1.1, fireMax: 2.0, hp: 130, speed: 14, baseCount: 5 },
};

const FOV_X = 72; // horizontal wide-angle FOV in degrees
const FOV_Y = 48;

let active = false;
let difficulty = 'medium';
let cfg = DIFFICULTIES.medium;

let wave = 1;
let enemies = [];
let tracers = [];
let hitIndicators = [];
let nextId = 1;
let waveClearTimer = 0;

let yaw = 0;
let pitch = 0;
let baseYaw = null;
let baseBeta = null;
let gyroReady = false;
let gyroListenerAttached = false;

let dragActive = false;
let lastTouchX = 0;
let lastTouchY = 0;

let bannerText = '';
let bannerTimer = 0;
let sfxCtx = null;

let onPlayerHit = null;
let onWaveChange = null;

function normAngle(a) {
  while (a > 180) a -= 360;
  while (a < -180) a += 360;
  return a;
}

function playEnemyShot3D(dyaw) {
  try {
    if (!sfxCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) sfxCtx = new AC();
    }
    if (!sfxCtx) return;
    if (sfxCtx.state === 'suspended') sfxCtx.resume().catch(() => {});

    const now = sfxCtx.currentTime;
    const len = Math.floor(sfxCtx.sampleRate * 0.12);
    const buf = sfxCtx.createBuffer(1, len, sfxCtx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.25));

    const src = sfxCtx.createBufferSource();
    src.buffer = buf;

    const filter = sfxCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1400, now);

    const gain = sfxCtx.createGain();
    const distAtten = Math.max(0.25, 1 - Math.abs(dyaw) / 220);
    gain.gain.setValueAtTime(0.32 * distAtten, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    if (sfxCtx.createStereoPanner) {
      const panner = sfxCtx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, Math.sin((dyaw * Math.PI) / 180)));
      src.connect(filter).connect(gain).connect(panner).connect(sfxCtx.destination);
    } else {
      src.connect(filter).connect(gain).connect(sfxCtx.destination);
    }
    src.start(now);
  } catch {
    // ignore audio errors
  }
}

function handleOrientation(e) {
  if (e.alpha == null) return;
  gyroReady = true;
  if (baseYaw === null) baseYaw = e.alpha;
  yaw = normAngle(baseYaw - e.alpha);

  const isLandscape = window.innerWidth >= window.innerHeight;
  const tilt = isLandscape ? (e.gamma ?? 0) : (e.beta ?? 0);
  if (baseBeta === null) baseBeta = tilt;
  pitch = Math.max(-14, Math.min(14, (baseBeta - tilt) * 0.45));
}

function attachGyroAndTouch() {
  if (gyroListenerAttached) return;
  gyroListenerAttached = true;

  if (typeof DeviceOrientationEvent !== 'undefined' &&
      typeof DeviceOrientationEvent.requestPermission === 'function') {
    DeviceOrientationEvent.requestPermission()
      .then((res) => {
        if (res === 'granted') window.addEventListener('deviceorientation', handleOrientation, true);
      })
      .catch(() => {});
  } else {
    window.addEventListener('deviceorientation', handleOrientation, true);
  }

  window.addEventListener('touchstart', (e) => {
    if (!active || gyroReady || e.touches.length !== 1) return;
    dragActive = true;
    lastTouchX = e.touches[0].clientX;
    lastTouchY = e.touches[0].clientY;
  }, { passive: true });

  window.addEventListener('touchmove', (e) => {
    if (!active || !dragActive || gyroReady || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - lastTouchX;
    const dy = e.touches[0].clientY - lastTouchY;
    lastTouchX = e.touches[0].clientX;
    lastTouchY = e.touches[0].clientY;
    yaw = normAngle(yaw - dx * 0.25);
    pitch = Math.max(-22, Math.min(22, pitch + dy * 0.16));
  }, { passive: true });

  window.addEventListener('touchend', () => { dragActive = false; }, { passive: true });
}

function spawnEnemy(index, total) {
  let spawnYaw = normAngle(yaw);
  if (index > 0) {
    const spread = Math.min(240, total * 55);
    spawnYaw = normAngle(yaw + ((index / Math.max(1, total - 1)) - 0.5) * spread + (Math.random() - 0.5) * 18);
  }
  const spawnPitch = index === 0 ? 0 : (Math.random() - 0.5) * 10;
  const dist = 0.85 + Math.random() * 0.35; // 0.85..1.2 (larger = closer)
  const dir = Math.random() < 0.5 ? -1 : 1;

  enemies.push({
    id: nextId++,
    yaw: spawnYaw,
    pitch: spawnPitch,
    dist,
    strafeDir: dir,
    strafeTimer: 1.4 + Math.random() * 2.0,
    hp: cfg.hp,
    maxHp: cfg.hp,
    fireCooldown: cfg.fireMin + Math.random() * (cfg.fireMax - cfg.fireMin),
    telegraph: 0,
    hitFlash: 0,
    bobPhase: Math.random() * Math.PI * 2,
  });
}

function spawnWave(num) {
  wave = num;
  enemies = [];
  const count = cfg.baseCount + Math.floor((wave - 1) * 1.5);
  for (let i = 0; i < count; i++) spawnEnemy(i, count);
  bannerText = `WAVE ${wave}`;
  bannerTimer = 1.8;
  if (onWaveChange) onWaveChange(wave, count, cfg.label);
}

export function startSoloMode(diff = 'medium', callbacks = {}) {
  difficulty = DIFFICULTIES[diff] ? diff : 'medium';
  cfg = DIFFICULTIES[difficulty];
  onPlayerHit = callbacks.onPlayerHit || null;
  onWaveChange = callbacks.onWaveChange || null;

  active = true;
  baseYaw = null;
  baseBeta = null;
  yaw = 0;
  pitch = 0;
  tracers = [];
  hitIndicators = [];
  waveClearTimer = 0;

  attachGyroAndTouch();
  spawnWave(1);
}

export function stopSoloMode() {
  active = false;
  enemies = [];
  tracers = [];
  hitIndicators = [];
  bannerTimer = 0;
}

export function isSoloActive() {
  return active;
}

export function recenterSoloGyro() {
  baseYaw = null;
  baseBeta = null;
  yaw = 0;
  pitch = 0;
}

function projectEnemy(e, w, h) {
  const dyaw = normAngle(e.yaw - yaw);
  const dpitch = e.pitch - pitch;
  if (Math.abs(dyaw) > FOV_X * 0.85) return null;

  const sx = w * 0.5 + (dyaw / (FOV_X * 0.5)) * (w * 0.5);
  const sy = Math.max(h * 0.28, Math.min(h * 0.66, h * 0.48 - (dpitch / (FOV_Y * 0.5)) * (h * 0.35)));
  const height = Math.round(h * 0.30 * e.dist);
  const width = Math.round(height * 0.36);

  return {
    sx,
    sy,
    dyaw,
    height,
    width,
    headY: sy - height * 0.42,
    headR: height * 0.115,
    shoulderY: sy - height * 0.26,
    hipY: sy + height * 0.08,
    footY: sy + height * 0.46,
  };
}

export function checkSoloShot(aimX, aimY, w, h, damage) {
  if (!active || enemies.length === 0) return null;

  // Normalize aimX/aimY if passed in CSS pixels while canvas is DPR-scaled
  let tx = aimX;
  let ty = aimY;
  const rectW = window.innerWidth || w;
  const rectH = window.innerHeight || h;
  if (w > rectW * 1.15 && aimX <= rectW * 1.05 && aimY <= rectH * 1.05) {
    tx = (aimX / rectW) * w;
    ty = (aimY / rectH) * h;
  }

  const sorted = [...enemies].sort((a, b) => b.dist - a.dist);
  for (const e of sorted) {
    const p = projectEnemy(e, w, h);
    if (!p) continue;

    const hdx = tx - p.sx;
    const hdy = ty - p.headY;
    const headHit = (hdx * hdx + hdy * hdy) <= Math.pow(p.headR * 1.75, 2);

    const bodyHit =
      Math.abs(tx - p.sx) <= p.width * 0.95 &&
      ty >= p.shoulderY - p.headR * 0.8 &&
      ty <= p.footY + p.headR * 0.4;

    if (headHit || bodyHit) {
      const dmg = Math.round(damage * (headHit ? 1.85 : 1));
      e.hp -= dmg;
      e.hitFlash = 0.12;
      const killed = e.hp <= 0;
      if (killed) enemies = enemies.filter((x) => x.id !== e.id);
      return { hit: true, isHead: headHit, dmg, killed, remaining: enemies.length };
    }
  }
  return null;
}

function drawCircularRadar(ctx, w, h) {
  const r = Math.max(46, Math.min(62, Math.min(w, h) * 0.13));
  const rx = 20 + r;
  const ry = 76 + r;

  ctx.save();

  // Radar background circle
  ctx.beginPath();
  ctx.arc(rx, ry, r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(8, 14, 24, 0.72)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(56, 242, 166, 0.45)';
  ctx.stroke();

  // Inner range ring
  ctx.beginPath();
  ctx.arc(rx, ry, r * 0.52, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Wide-angle FOV cone pointing UP (-PI/2)
  const halfFov = ((FOV_X * 0.5) * Math.PI) / 180;
  ctx.beginPath();
  ctx.moveTo(rx, ry);
  ctx.arc(rx, ry, r - 1, -Math.PI / 2 - halfFov, -Math.PI / 2 + halfFov);
  ctx.closePath();
  ctx.fillStyle = 'rgba(56, 242, 166, 0.22)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 242, 166, 0.65)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Player dot at center
  ctx.beginPath();
  ctx.arc(rx, ry, 4, 0, Math.PI * 2);
  ctx.fillStyle = '#38f2a6';
  ctx.fill();

  // Enemy dots placed by exact relative angle (dyaw) and distance
  for (const e of enemies) {
    const dyaw = normAngle(e.yaw - yaw);
    const rad = -Math.PI / 2 + (dyaw * Math.PI) / 180;
    // Invert e.dist (0.85 far -> edge, 1.2 near -> closer to center)
    const distNorm = Math.max(0.28, Math.min(0.88, 1.28 - e.dist * 0.72));
    const ex = rx + Math.cos(rad) * (r * distNorm);
    const ey = ry + Math.sin(rad) * (r * distNorm);

    ctx.beginPath();
    ctx.arc(ex, ey, e.telegraph > 0 ? 5.2 : 4, 0, Math.PI * 2);
    ctx.fillStyle = e.telegraph > 0 ? '#ffb703' : '#ff4d5a';
    ctx.shadowColor = e.telegraph > 0 ? '#ffb703' : '#ff4d5a';
    ctx.shadowBlur = 0;
    ctx.fill();
  }

  // Build & enemy count badge right under the radar
  ctx.shadowBlur = 0;
  ctx.font = 'bold 10px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fillText(`v0.1.30 · ${enemies.length} LEFT`, rx, ry + r + 14);

  ctx.restore();
}

export function updateAndDrawSolo(ctx, w, h, dt) {
  if (!active) return;

  if (bannerTimer > 0) bannerTimer = Math.max(0, bannerTimer - dt);

  if (enemies.length === 0) {
    waveClearTimer += dt;
    if (waveClearTimer >= 1.2) {
      waveClearTimer = 0;
      spawnWave(wave + 1);
    }
  }

  // Update enemies
  for (const e of enemies) {
    e.bobPhase += dt * 4.5;
    if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);

    e.strafeTimer -= dt;
    if (e.strafeTimer <= 0) {
      e.strafeDir *= -1;
      e.strafeTimer = 1.2 + Math.random() * 1.9;
    }
    e.yaw = normAngle(e.yaw + e.strafeDir * cfg.speed * dt);

    if (e.telegraph > 0) {
      e.telegraph -= dt;
      if (e.telegraph <= 0) {
        const dyaw = normAngle(e.yaw - yaw);
        playEnemyShot3D(dyaw);

        const p = projectEnemy(e, w, h);
        const targetX = w * 0.5 + (Math.random() - 0.5) * w * 0.22;
        const targetY = h * 0.5 + (Math.random() - 0.5) * h * 0.18;
        if (p) {
          tracers.push({
            x1: p.sx + p.width * 0.42,
            y1: p.shoulderY + p.height * 0.06,
            x2: targetX,
            y2: targetY,
            life: 0.13,
            maxLife: 0.13,
          });
        }

        hitIndicators.push({ dyaw, life: 0.75, maxLife: 0.75 });

        if (Math.random() < cfg.acc && onPlayerHit) {
          onPlayerHit(cfg.dmg);
        }
        e.fireCooldown = cfg.fireMin + Math.random() * (cfg.fireMax - cfg.fireMin);
      }
    } else {
      e.fireCooldown -= dt;
      if (e.fireCooldown <= 0) {
        e.telegraph = cfg.telegraph;
      }
    }
  }

  ctx.save();

  // 1. Stick-man / tactical vector silhouette enemies
  for (const e of enemies) {
    const p = projectEnemy(e, w, h);
    if (!p) continue;

    const bob = Math.sin(e.bobPhase) * 3;
    const bodyColor = e.hitFlash > 0
      ? '#ff3b4f'
      : e.telegraph > 0
        ? '#ffb703'
        : '#38f2a6';

    ctx.strokeStyle = bodyColor;
    ctx.lineWidth = Math.max(3, p.height * 0.044);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = bodyColor;
    ctx.shadowBlur = 0;

    ctx.beginPath();
    ctx.arc(p.sx, p.headY + bob, p.headR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(p.sx, p.shoulderY - p.headR * 0.25 + bob);
    ctx.lineTo(p.sx, p.hipY + bob);
    ctx.moveTo(p.sx, p.hipY + bob);
    ctx.lineTo(p.sx - p.width * 0.34, p.footY);
    ctx.moveTo(p.sx, p.hipY + bob);
    ctx.lineTo(p.sx + p.width * 0.34, p.footY);
    ctx.moveTo(p.sx, p.shoulderY + bob);
    ctx.lineTo(p.sx - p.width * 0.36, p.shoulderY + p.height * 0.14 + bob);
    ctx.moveTo(p.sx, p.shoulderY + bob);
    ctx.lineTo(p.sx + p.width * 0.38, p.shoulderY + p.height * 0.06 + bob);
    ctx.stroke();

    ctx.lineWidth = Math.max(3.5, p.height * 0.048);
    ctx.beginPath();
    ctx.moveTo(p.sx + p.width * 0.25, p.shoulderY + p.height * 0.06 + bob);
    ctx.lineTo(p.sx + p.width * 0.56, p.shoulderY + p.height * 0.06 + bob);
    ctx.stroke();

    if (e.telegraph > 0) {
      const glintR = p.headR * (0.9 + Math.sin(e.telegraph * 40) * 0.25);
      ctx.fillStyle = '#ff4d5a';
      ctx.beginPath();
      ctx.arc(p.sx + p.width * 0.58, p.shoulderY + p.height * 0.06 + bob, glintR * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }

    const bw = p.width * 0.95;
    const bx = p.sx - bw * 0.5;
    const by = p.headY - p.headR - 12 + bob;
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(bx, by, bw, 4);
    ctx.fillStyle = e.hp / e.maxHp > 0.4 ? '#38f2a6' : '#ff4d5a';
    ctx.fillRect(bx, by, bw * Math.max(0, e.hp / e.maxHp), 4);
  }

  // 2. Short-lived enemy bullet tracers
  for (let i = tracers.length - 1; i >= 0; i--) {
    const t = tracers[i];
    t.life -= dt;
    if (t.life <= 0) { tracers.splice(i, 1); continue; }
    const alpha = t.life / t.maxLife;
    ctx.strokeStyle = `rgba(255, 220, 90, ${alpha.toFixed(2)})`;
    ctx.lineWidth = 2.8 * alpha + 1;
    ctx.shadowColor = '#ff7b00';
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.moveTo(t.x1, t.y1);
    ctx.lineTo(t.x2, t.y2);
    ctx.stroke();
  }

  // 3. Directional red hit-indicator arcs
  ctx.shadowBlur = 0;
  const cx = w * 0.5;
  const cy = h * 0.5;
  const arcR = Math.min(w, h) * 0.16;
  for (let i = hitIndicators.length - 1; i >= 0; i--) {
    const hi = hitIndicators[i];
    hi.life -= dt;
    if (hi.life <= 0) { hitIndicators.splice(i, 1); continue; }
    const a = hi.life / hi.maxLife;
    const ang = -Math.PI / 2 + (hi.dyaw * Math.PI) / 180;
    ctx.strokeStyle = `rgba(255, 59, 79, ${a.toFixed(2)})`;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, cy, arcR, ang - 0.35, ang + 0.35);
    ctx.stroke();
  }

  // 4. Circular 360° radar (you in center + wide-angle FOV cone + enemy dots)
  drawCircularRadar(ctx, w, h);

  // 5. Wave banner
  if (bannerTimer > 0) {
    ctx.globalAlpha = Math.min(1, bannerTimer);
    ctx.font = 'bold 28px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(bannerText, cx, h * 0.28);
  }

  ctx.restore();
}
