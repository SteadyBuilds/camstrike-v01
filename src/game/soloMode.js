// Solo AR Gyro Wave Mode: vector silhouette enemies + short-lived bullet tracers
const DIFFICULTIES = {
  easy:   { label: 'EASY',   acc: 0.35, dmg: 10, telegraph: 0.45, fireMin: 2.2, fireMax: 3.4, hp: 70,  speed: 6,  baseCount: 3 },
  medium: { label: 'MEDIUM', acc: 0.55, dmg: 16, telegraph: 0.32, fireMin: 1.5, fireMax: 2.6, hp: 100, speed: 10, baseCount: 4 },
  hard:   { label: 'HARD',   acc: 0.78, dmg: 24, telegraph: 0.22, fireMin: 1.0, fireMax: 1.9, hp: 130, speed: 15, baseCount: 5 },
};

const FOV_X = 68; // horizontal FOV in degrees for screen projection
const FOV_Y = 44; // vertical FOV in degrees for screen projection

let active = false;
let difficulty = 'medium';
let cfg = DIFFICULTIES.medium;

let wave = 1;
let enemies = [];
let tracers = [];
let nextId = 1;
let waveClearTimer = 0;

// Player camera orientation in degrees
let yaw = 0;
let pitch = 0;
let baseYaw = null;
let gyroReady = false;
let gyroListenerAttached = false;

// Touch-drag fallback when gyro isn't moving
let dragActive = false;
let lastTouchX = 0;
let lastTouchY = 0;

// Banner state
let bannerText = '';
let bannerTimer = 0;

// Callbacks from main.js
let onPlayerHit = null;
let onWaveChange = null;

function normAngle(a) {
  while (a > 180) a -= 360;
  while (a < -180) a += 360;
  return a;
}

function handleOrientation(e) {
  if (e.alpha == null || e.beta == null) return;
  gyroReady = true;
  if (baseYaw === null) baseYaw = e.alpha;
  yaw = normAngle(baseYaw - e.alpha);
  pitch = Math.max(-35, Math.min(35, e.beta - 75));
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

  // Gentle touch-drag fallback for stationary/non-gyro testing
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
    pitch = Math.max(-35, Math.min(35, pitch + dy * 0.18));
  }, { passive: true });

  window.addEventListener('touchend', () => { dragActive = false; }, { passive: true });
}

function spawnEnemy() {
  // Spawn across a 160-degree forward arc so players turn around without losing track
  const spawnYaw = normAngle(yaw + (Math.random() - 0.5) * 140);
  const spawnPitch = (Math.random() - 0.5) * 18;
  const dist = 0.78 + Math.random() * 0.42; // scale factor (0.78 far .. 1.2 near)
  const dir = Math.random() < 0.5 ? -1 : 1;

  enemies.push({
    id: nextId++,
    yaw: spawnYaw,
    pitch: spawnPitch,
    dist,
    strafeDir: dir,
    strafeTimer: 1.2 + Math.random() * 2.0,
    hp: cfg.hp,
    maxHp: cfg.hp,
    fireCooldown: cfg.fireMin + Math.random() * (cfg.fireMax - cfg.fireMin),
    telegraph: 0, // >0 while warning glint is visible before firing
    hitFlash: 0,
    bobPhase: Math.random() * Math.PI * 2,
  });
}

function spawnWave(num) {
  wave = num;
  enemies = [];
  const count = cfg.baseCount + Math.floor((wave - 1) * 1.5);
  for (let i = 0; i < count; i++) spawnEnemy();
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
  yaw = 0;
  pitch = 0;
  tracers = [];
  waveClearTimer = 0;

  attachGyroAndTouch();
  spawnWave(1);
}

export function stopSoloMode() {
  active = false;
  enemies = [];
  tracers = [];
  bannerTimer = 0;
}

export function isSoloActive() {
  return active;
}

export function recenterSoloGyro() {
  baseYaw = null;
  yaw = 0;
  pitch = 0;
}

function projectEnemy(e, w, h) {
  const dyaw = normAngle(e.yaw - yaw);
  const dpitch = e.pitch - pitch;
  if (Math.abs(dyaw) > FOV_X * 0.72) return null;

  const sx = w * 0.5 + (dyaw / (FOV_X * 0.5)) * (w * 0.5);
  const sy = h * 0.52 - (dpitch / (FOV_Y * 0.5)) * (h * 0.5);
  const height = Math.round(h * 0.28 * e.dist);
  const width = Math.round(height * 0.36);

  return {
    sx,
    sy,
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

  // Test closest-to-screen enemies first
  const sorted = [...enemies].sort((a, b) => b.dist - a.dist);
  for (const e of sorted) {
    const p = projectEnemy(e, w, h);
    if (!p) continue;

    // Head hitbox (generous for fast mobile play)
    const hdx = aimX - p.sx;
    const hdy = aimY - p.headY;
    const headHit = (hdx * hdx + hdy * hdy) <= Math.pow(p.headR * 1.45, 2);

    // Body hitbox
    const bodyHit =
      Math.abs(aimX - p.sx) <= p.width * 0.72 &&
      aimY >= p.shoulderY - p.headR * 0.4 &&
      aimY <= p.footY;

    if (headHit || bodyHit) {
      const dmg = Math.round(damage * (headHit ? 1.85 : 1));
      e.hp -= dmg;
      e.hitFlash = 0.12;
      const killed = e.hp <= 0;
      if (killed) {
        enemies = enemies.filter((x) => x.id !== e.id);
      }
      return { hit: true, isHead: headHit, dmg, killed, remaining: enemies.length };
    }
  }
  return null;
}

export function updateAndDrawSolo(ctx, w, h, dt) {
  if (!active) return;

  if (bannerTimer > 0) bannerTimer = Math.max(0, bannerTimer - dt);

  // Wave progression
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

    // Strafe gently around player
    e.strafeTimer -= dt;
    if (e.strafeTimer <= 0) {
      e.strafeDir *= -1;
      e.strafeTimer = 1.1 + Math.random() * 1.8;
    }
    e.yaw = normAngle(e.yaw + e.strafeDir * cfg.speed * dt);

    // Telegraph & fire cycle
    if (e.telegraph > 0) {
      e.telegraph -= dt;
      if (e.telegraph <= 0) {
        const p = projectEnemy(e, w, h);
        const targetX = w * 0.5 + (Math.random() - 0.5) * w * 0.24;
        const targetY = h * 0.5 + (Math.random() - 0.5) * h * 0.20;
        if (p) {
          tracers.push({
            x1: p.sx + p.width * 0.42,
            y1: p.shoulderY + p.height * 0.06,
            x2: targetX,
            y2: targetY,
            life: 0.12, // ~120ms high-speed visible tracer trail
            maxLife: 0.12,
          });
        }
        // Hit chance reduced slightly if player turns quickly / dodges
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

  // Draw enemies (stick-man / tactical vector silhouette)
  ctx.save();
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
    ctx.lineWidth = Math.max(2.5, p.height * 0.04);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = bodyColor;
    ctx.shadowBlur = e.telegraph > 0 ? 14 : 6;

    // Head
    ctx.beginPath();
    ctx.arc(p.sx, p.headY + bob, p.headR, 0, Math.PI * 2);
    ctx.stroke();

    // Spine
    ctx.beginPath();
    ctx.moveTo(p.sx, p.shoulderY - p.headR * 0.25 + bob);
    ctx.lineTo(p.sx, p.hipY + bob);
    // Legs
    ctx.moveTo(p.sx, p.hipY + bob);
    ctx.lineTo(p.sx - p.width * 0.34, p.footY);
    ctx.moveTo(p.sx, p.hipY + bob);
    ctx.lineTo(p.sx + p.width * 0.34, p.footY);
    // Arms holding vector weapon
    ctx.moveTo(p.sx, p.shoulderY + bob);
    ctx.lineTo(p.sx - p.width * 0.36, p.shoulderY + p.height * 0.14 + bob);
    ctx.moveTo(p.sx, p.shoulderY + bob);
    ctx.lineTo(p.sx + p.width * 0.38, p.shoulderY + p.height * 0.06 + bob);
    ctx.stroke();

    // Simple vector rifle/pistol silhouette
    ctx.lineWidth = Math.max(3, p.height * 0.045);
    ctx.beginPath();
    ctx.moveTo(p.sx + p.width * 0.25, p.shoulderY + p.height * 0.06 + bob);
    ctx.lineTo(p.sx + p.width * 0.56, p.shoulderY + p.height * 0.06 + bob);
    ctx.stroke();

    // Telegraph warning glint right before shooting
    if (e.telegraph > 0) {
      const glintR = p.headR * (0.9 + Math.sin(e.telegraph * 40) * 0.25);
      ctx.fillStyle = '#ff4d5a';
      ctx.beginPath();
      ctx.arc(p.sx + p.width * 0.58, p.shoulderY + p.height * 0.06 + bob, glintR * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }

    // Minimal HP bar above head
    const bw = p.width * 0.95;
    const bx = p.sx - bw * 0.5;
    const by = p.headY - p.headR - 12 + bob;
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(bx, by, bw, 4);
    ctx.fillStyle = e.hp / e.maxHp > 0.4 ? '#38f2a6' : '#ff4d5a';
    ctx.fillRect(bx, by, bw * Math.max(0, e.hp / e.maxHp), 4);
  }

  // Draw short-lived enemy bullet tracers
  for (let i = tracers.length - 1; i >= 0; i--) {
    const t = tracers[i];
    t.life -= dt;
    if (t.life <= 0) {
      tracers.splice(i, 1);
      continue;
    }
    const alpha = t.life / t.maxLife;
    ctx.strokeStyle = `rgba(255, 220, 90, ${alpha.toFixed(2)})`;
    ctx.lineWidth = 2.5 * alpha + 1;
    ctx.shadowColor = '#ff7b00';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(t.x1, t.y1);
    ctx.lineTo(t.x2, t.y2);
    ctx.stroke();
  }

  // Off-screen edge arrows so you know where to turn your phone
  ctx.shadowBlur = 0;
  for (const e of enemies) {
    const dyaw = normAngle(e.yaw - yaw);
    if (Math.abs(dyaw) <= FOV_X * 0.72) continue;
    const isRight = dyaw > 0;
    const ax = isRight ? w - 26 : 26;
    const ay = h * 0.5;
    ctx.fillStyle = e.telegraph > 0 ? '#ff4d5a' : '#38f2a6';
    ctx.beginPath();
    ctx.moveTo(ax, ay - 9);
    ctx.lineTo(ax + (isRight ? 10 : -10), ay);
    ctx.lineTo(ax, ay + 9);
    ctx.closePath();
    ctx.fill();
  }

  // Wave banner
  if (bannerTimer > 0) {
    const a = Math.min(1, bannerTimer);
    ctx.globalAlpha = a;
    ctx.font = 'bold 28px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(bannerText, w * 0.5, h * 0.24);
  }

  ctx.restore();
}
