import { startSoloMode, stopSoloMode, checkSoloShot, updateAndDrawSolo, isSoloActive } from './game/soloMode.js';
import { MATCH_DEFAULTS, WEAPONS } from './game/config.js';
import {
  isMuted, playEmpty, playHit, playHurt, playReload, playShot, playSwitch, setMuted, unlockAudio
} from './game/audio.js';
import { CameraRig, findBestOutfitMatch, hsvToCss, sampleBoxTorso } from './game/camera.js';
import { PersonDetector } from './game/detector.js';
import { RoomNet } from './game/network.js';
import { WeaponRenderer } from './game/weaponView.js';
import { ViewModel3D } from './game/view3d.js';
import './styles.css';
import { checkFreshBuild } from './game/autoUpdate.js';
checkFreshBuild();

const $ = (id) => document.getElementById(id);
const gameVideo = $('game-video');
const view3dCanvas = $('viewmodel-canvas');
const worldCanvas = $('world-fx-canvas');
const worldCtx = worldCanvas.getContext('2d');
const fxCanvas = $('fx-canvas');
const fxCtx = fxCanvas.getContext('2d');

const setFxErr = (label, err) => console.error(`[CamStrike ${label}]`, err);

const detCanvas = document.createElement('canvas');

const camera = new CameraRig();
const detector = new PersonDetector();
const weaponView = new WeaponRenderer();
let view3d = null;
try {
  view3d = new ViewModel3D(view3dCanvas);
} catch (err) {
  $('model-status').textContent = `3D unavailable: ${err.message}`;
}

const myId = (crypto.randomUUID?.() || Math.random().toString(36).slice(2)).slice(0, 8);
let scanStream = null;
let scanFacing = 'environment';
let myOutfit = null;
let isHost = false;
let phase = 'lobby';
let mode = 'tdm';
let matchEndMs = 0;
let remainingSec = 180;
let lastHostTick = 0;
let players = new Map();
let teamScores = { red: 0, blue: 0 };

let hp = MATCH_DEFAULTS.maxHp;
let respawnUntil = 0;
let wIdx = 0;
let ammo = WEAPONS.map((w) => ({ mag: w.magSize, res: w.reserve }));
let reloadUntil = 0;
let reloadTotal = 0;
let nextFireAt = 0;
let firing = false;
let ads = false;
let currentZoom = 1;
let targetZoom = 1;
let aiMode = 'fire';
let nextDetectAt = 0;
let lastDetBoxes = [];

let recoilPitch = 0;
let recoilYaw = 0;
let recoilDir = 1;
let burstCount = 0;
let camKickPitch = 0;
let camKickYaw = 0;
let camKickRoll = 0;
let camKickDir = 1;
let scopePulse = 0;
let lastCamState = { shiftX: 0, shiftY: 0, kickZoom: 1 };
let lastOptZoom = -1;
function resetCamKick() {
  camKickPitch = 0;
  camKickYaw = 0;
  camKickRoll = 0;
  scopePulse = 0;
  lastCamState = { shiftX: 0, shiftY: 0, kickZoom: 1 };
  const s = $('scope-overlay');
  if (s) s.style.transform = '';
}

let fpsFrames = 0;
let fpsWindowStart = performance.now();
let currentFps = 0;
let maxFrameMs = 0;
let lastMaxFrameMs = 0;
let lastChKey = '';
let lastScopeTf = '__init__';

const net = new RoomNet({
  peerJoin: () => {
    broadcastSelf();
    if (isHost) broadcastState();
  },
  peerLeave: (peerId) => {
    for (const [id, p] of players) if (p.peerId === peerId) players.delete(id);
    renderPlayerList();
  },
  join: (p, peerId) => {
    players.set(p.id, { ...p, peerId });
    renderPlayerList();
    if (isHost) broadcastState();
  },
  start: (cfg) => beginMatch(cfg),
  hit: (ev) => handleIncomingHit(ev),
  state: (st) => {
    if (isHost) return;
    teamScores = st.teamScores;
    remainingSec = st.remainingSec;
    st.players.forEach((p) => {
      const old = players.get(p.id) || {};
      players.set(p.id, { ...old, ...p });
    });
    renderPlayerList();
    updateHudScores();
    if (remainingSec <= 0 && phase === 'playing') showScoreboard();
  }
});

function selfProfile() {
  const existing = players.get(myId);
  return {
    id: myId,
    name: $('lobby-name-input').value.trim() || 'Player',
    team: $('lobby-team-select').value,
    outfit: myOutfit,
    kills: existing?.kills || 0,
    score: existing?.score || 0,
    deaths: existing?.deaths || 0
  };
}

function broadcastSelf() {
  const me = selfProfile();
  players.set(myId, me);
  net.send('join', me);
  renderPlayerList();
}

function broadcastState() {
  if (!isHost || net.solo) return;
  net.send('state', {
    teamScores,
    remainingSec,
    players: Array.from(players.values())
  });
}

function resize() {
  const w = Math.max(1, window.innerWidth);
  const h = Math.max(1, window.innerHeight);
  worldCanvas.width = w;
  worldCanvas.height = h;
  fxCanvas.width = w;
  fxCanvas.height = h;
  view3d?.resize();
}
window.addEventListener('resize', resize);
resize();

async function startScanPreview() {
  stopScanPreview();
  try {
    scanStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: scanFacing }, width: { ideal: 640 }, height: { ideal: 360 } }
    });
    const vid = $('scan-video');
    vid.srcObject = scanStream;
    vid.classList.toggle('mirror', scanFacing === 'user');
    await vid.play();
  } catch {
    $('scan-status').textContent = 'Camera permission needed';
  }
}

function stopScanPreview() {
  if (scanStream) {
    scanStream.getTracks().forEach((t) => t.stop());
    scanStream = null;
  }
}

$('btn-flip-scan').onclick = () => {
  scanFacing = scanFacing === 'user' ? 'environment' : 'user';
  startScanPreview();
};

$('btn-scan-outfit').onclick = () => {
  unlockAudio();
  const sample = camera.sampleCenterTorso($('scan-video'));
  if (!sample) return;
  myOutfit = sample;
  $('scan-swatch').style.background = hsvToCss(sample);
  $('scan-status').textContent = sample.s < 0.16 ? 'Neutral outfit (low color)' : 'Outfit locked';
  $('scan-warn').classList.toggle('hidden', sample.s >= 0.16);
  $('scan-warn').textContent = 'Dark/white outfits match less reliably—bright shirts work best.';
  broadcastSelf();
};

$('btn-ai-toggle').onclick = () => {
  aiMode = aiMode === 'fire' ? 'live' : aiMode === 'live' ? 'off' : 'fire';
  if (aiMode !== 'live') lastDetBoxes = [];
  $('btn-ai-toggle').classList.toggle('off', aiMode === 'off');
  nextDetectAt = 0;
  updatePerfPill();
};

const btnDelToggle = document.createElement('button');
btnDelToggle.id = 'btn-del-toggle';
btnDelToggle.type = 'button';
btnDelToggle.className = 'del-pill';
btnDelToggle.textContent = 'WC (CPU)';
btnDelToggle.onclick = (e) => {
  e.stopPropagation();
  const next = detector.delegate === 'CPU' ? 'GPU' : 'CPU';
  detector.setDelegate(next);
  updatePerfPill();
};
$('hud')?.appendChild(btnDelToggle);
detector.onDelegateChange = () => updatePerfPill();

function updatePerfPill() {
  const tag = aiMode.toUpperCase();
  const backend = detector.mode === 'worker'
    ? `W${detector.delegate[0]}`
    : detector.mode === 'main'
      ? `M${detector.delegate[0]}`
      : '--';
  const mx = lastMaxFrameMs > 0 ? ` ${Math.round(lastMaxFrameMs)}ms` : '';
  const ai = aiMode === 'off' ? 'AI OFF' : `${tag} ${backend} ${detector.lastMs || 0}ms`;
  $('btn-ai-toggle').textContent = `${currentFps}FPS${mx} · ${ai}`;
  if (btnDelToggle) {
    const isGpu = detector.delegate === 'GPU';
    btnDelToggle.textContent = detector.switching ? 'SWITCH…' : isGpu ? 'WG (GPU)' : 'WC (CPU)';
    btnDelToggle.classList.toggle('gpu', isGpu);
  }
}

function genCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

function openRoomPanel(code) {
  $('lobby-entry-panel').classList.add('hidden');
  $('lobby-room-panel').classList.remove('hidden');
  $('room-code-display').textContent = code;
  $('btn-start-match').classList.toggle('hidden', !isHost);
  broadcastSelf();
}

$('btn-create').onclick = () => {
  unlockAudio();
  isHost = true;
  players.clear();
  const code = net.join(genCode());
  openRoomPanel(code);
};

$('btn-join').onclick = () => {
  unlockAudio();
  const raw = $('lobby-code-input').value.trim();
  if (!raw) return;
  isHost = false;
  players.clear();
  const code = net.join(raw);
  openRoomPanel(code);
};

$('btn-leave-room').onclick = () => {
  net.leave();
  isHost = false;
  $('lobby-room-panel').classList.add('hidden');
  $('lobby-entry-panel').classList.remove('hidden');
};

$('btn-solo').onclick = async () => {
  unlockAudio();
  isHost = true;
  players.clear();
  players.set(myId, selfProfile());
  net.enterSolo();
  const diff = ($('solo-diff-select') && $('solo-diff-select').value) || 'medium';
  startSoloMode(diff, {
    onPlayerHit: (dmg) => {
      if (phase !== 'playing') return;
      playHurt();
      const dv = $('damage-vignette');
      if (dv) { dv.classList.add('active'); setTimeout(() => dv.classList.remove('active'), 160); }
      const me = players.get(myId);
      if (me) {
        me.hp = Math.max(0, (typeof me.hp === 'number' ? me.hp : 100) - dmg);
        const bar = $('hud-hp-bar');
        const txt = $('hud-hp-text');
        if (bar) bar.style.width = `${me.hp}%`;
        if (txt) txt.textContent = `${me.hp} HP`;
        if (me.hp <= 0) {
          pushFeed(`Defeated in Solo AR Wave! Respawning…`);
          me.hp = 100;
          setTimeout(() => {
            if (bar) bar.style.width = '100%';
            if (txt) txt.textContent = '100 HP';
          }, 900);
        }
      }
    },
    onWaveChange: (wave, count, label) => {
      pushFeed(`WAVE ${wave} · ${count} targets (${label})`);
    }
  });
  beginMatch({ mode: 'ffa', durationSec: 180 });
};

$('btn-start-match').onclick = () => {
  unlockAudio();
  const cfg = {
    mode: $('lobby-mode-select').value,
    durationSec: Number($('lobby-time-select').value) || 180
  };
  net.send('start', cfg);
  beginMatch(cfg);
};

function renderPlayerList() {
  const list = $('player-list');
  list.innerHTML = '';
  for (const p of players.values()) {
    const row = document.createElement('div');
    row.className = 'player-item';
    row.innerHTML = `<span class="player-dot" style="background:${hsvToCss(p.outfit)}"></span>
      <span>${p.name}${p.id === myId ? ' (you)' : ''}</span>
      <span class="player-team">${p.team}</span>`;
    list.appendChild(row);
  }
}

async function enableFullscreenAndGyro() {
  const docEl = document.documentElement;
  try {
    if (!document.fullscreenElement && !document.webkitFullscreenElement) {
      if (docEl.requestFullscreen) {
        try {
          await docEl.requestFullscreen({ navigationUI: 'hide' });
        } catch {
          await docEl.requestFullscreen();
        }
      } else if (docEl.webkitRequestFullscreen) {
        await docEl.webkitRequestFullscreen();
      }
    }
  } catch {}
  let locked = false;
  try {
    if (screen.orientation?.lock) {
      await screen.orientation.lock('landscape');
      locked = true;
    }
  } catch {}
  if (typeof DeviceOrientationEvent?.requestPermission === 'function') {
    try { await DeviceOrientationEvent.requestPermission(); } catch {}
  }
  return {
    fullscreen: Boolean(document.fullscreenElement || document.webkitFullscreenElement),
    locked
  };
}

async function beginMatch(cfg) {
  await enableFullscreenAndGyro();
  stopScanPreview();
  mode = cfg.mode;
  remainingSec = cfg.durationSec;
  matchEndMs = performance.now() + remainingSec * 1000;
  teamScores = { red: 0, blue: 0 };
  hp = MATCH_DEFAULTS.maxHp;
  respawnUntil = 0;
  ads = false;
  wIdx = 0;
  ammo = WEAPONS.map((w) => ({ mag: w.magSize, res: w.reserve }));
  reloadUntil = 0;
  targetZoom = 1;
  currentZoom = 1;
  recoilPitch = 0;
  recoilYaw = 0;
  burstCount = 0;
  resetCamKick();
  lastOptZoom = -1;
  nextDetectAt = 0;
  lastDetBoxes = [];
  detector.lastMs = 0;

  $('lobby-overlay').classList.add('hidden');
  $('scoreboard-overlay').classList.add('hidden');
  $('scope-overlay').classList.add('hidden');
  $('crosshair').classList.remove('hidden');
  $('hud').classList.remove('hidden');
  $('reticle-layer').classList.remove('hidden');
  $('hud-room-badge').textContent = net.code || 'SOLO';

  buildWeaponStrip();
  updateHudAmmo();
  updateHudHp();
  updateHudScores();
  updatePerfPill();
  if (WEAPONS[wIdx].use3d) view3d?.setWeapon(WEAPONS[wIdx]);

  try {
    await camera.start('environment', gameVideo);
  } catch (err) {
    pushFeed(`Camera error: ${err.message}`);
  }
  phase = 'playing';
}

function exitToLobby() {
  phase = 'lobby';
  firing = false;
  ads = false;
  camera.stop();
  view3d?.setVisible(false);
  $('hud').classList.add('hidden');
  $('reticle-layer').classList.add('hidden');
  $('crosshair').classList.remove('hidden');
  $('scope-overlay').classList.add('hidden');
  resetCamKick();
  $('respawn-overlay').classList.add('hidden');
  $('scoreboard-overlay').classList.add('hidden');
  $('lobby-overlay').classList.remove('hidden');
  startScanPreview();
}

$('btn-exit').onclick = exitToLobby;
$('btn-back-lobby').onclick = exitToLobby;
$('btn-play-again').onclick = () => {
  if (isHost || net.solo) {
    const cfg = { mode, durationSec: Number($('lobby-time-select').value) || 180 };
    net.send('start', cfg);
    beginMatch(cfg);
  }
};

$('btn-mute').onclick = () => {
  setMuted(!isMuted());
  $('btn-mute').textContent = isMuted() ? '🔇' : '🔊';
};

function buildWeaponStrip() {
  const strip = $('weapon-strip');
  strip.innerHTML = '';
  WEAPONS.forEach((w, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `wpn-chip ${idx === wIdx ? 'active' : ''}`;
    btn.textContent = w.use3d ? `${w.name} 3D` : w.name;
    btn.onclick = () => switchWeapon(idx);
    strip.appendChild(btn);
  });
}

function switchWeapon(idx) {
  if (idx === wIdx || idx < 0 || idx >= WEAPONS.length) return;
  const prev = WEAPONS[wIdx];
  wIdx = idx;
  const next = WEAPONS[wIdx];
  reloadUntil = 0;
  burstCount = 0;
  recoilPitch *= 0.3;
  recoilYaw *= 0.3;
  resetCamKick();

  const wasAds = ads;
  if (ads) toggleAds(false);
  else applyZoomForState();
  if (wasAds || currentZoom > 1.05) currentZoom = 1;

  if (prev.use3d && !next.use3d) view3d?.playHolster();
  if (next.use3d) view3d?.setWeapon(next);

  weaponView.triggerSwitch();
  playSwitch();
  buildWeaponStrip();
  updateHudAmmo();
}

function applyZoomForState() {
  const w = WEAPONS[wIdx];
  const showScope = ads && w.hasScope;
  const hideCrosshair = ads && (w.hasScope || w.use3d);
  targetZoom = ads ? w.zoom : 1;
  $('scope-overlay').classList.toggle('hidden', !showScope);
  $('crosshair').classList.toggle('hidden', hideCrosshair);
  $('scope-zoom-label').textContent = `${w.zoom.toFixed(1)}×`;
  $('btn-ads').classList.toggle('active', ads);
  const wantOpt = (ads && reloadUntil <= 0) ? Math.min(camera.maxOpticalZoom, w.zoom) : 1;
  lastOptZoom = wantOpt;
  camera.applyOpticalZoom(wantOpt);
}

function toggleAds(forceVal) {
  ads = typeof forceVal === 'boolean' ? forceVal : !ads;
  applyZoomForState();
}

function startReload() {
  const w = WEAPONS[wIdx];
  const st = ammo[wIdx];
  if (reloadUntil > 0 || st.mag >= w.magSize || st.res <= 0) return;
  const isEmpty = st.mag === 0;
  reloadTotal = w.reloadMs;
  reloadUntil = performance.now() + w.reloadMs;
  burstCount = 0;
  if (w.use3d) view3d?.playReload(isEmpty, w.reloadMs);
  playReload();
  updateHudAmmo();
}

function bindTouchBtn(id, onDown, onUp) {
  const el = $(id);
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    unlockAudio();
    onDown();
  });
  if (onUp) {
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) =>
      el.addEventListener(ev, () => onUp())
    );
  }
}

bindTouchBtn('btn-fire', () => { firing = true; tryFire(); }, () => { firing = false; burstCount = 0; });
bindTouchBtn('btn-reload', () => startReload());
bindTouchBtn('btn-ads', () => toggleAds());

function applyShotRecoil(w) {
  burstCount++;
  const mult = ads ? w.adsRecoilMult : 1;
  const climbScale = burstCount === 1 ? 0.72 : Math.min(1.25, 0.85 + burstCount * 0.04);
  recoilPitch = Math.min(w.maxPitch, recoilPitch + w.recoilPitch * mult * climbScale);
  if (Math.random() < 0.32) recoilDir = -recoilDir;
  const drift = (0.35 + Math.random() * 0.65) * w.recoilYaw * mult * recoilDir;
  recoilYaw = Math.max(-w.maxYaw, Math.min(w.maxYaw, recoilYaw + drift));

  const ck = w.camKick || { kickY: 16, kickX: 5, roll: 0.8, maxY: 36, maxX: 16, decay: 7, pulse: 0.025 };
  const sScale = Math.max(0.75, Math.min(1.6, window.innerHeight / 360));
  const kMult = ads ? 1 : 0.32;
  if (Math.random() < 0.48) camKickDir = -camKickDir;
  camKickPitch = Math.min(ck.maxY * sScale, camKickPitch + ck.kickY * kMult * sScale);
  const diag = (0.55 + Math.random() * 0.45) * ck.kickX * kMult * sScale * camKickDir;
  camKickYaw = Math.max(-ck.maxX * sScale, Math.min(ck.maxX * sScale, camKickYaw + diag));
  camKickRoll = Math.max(-3.6, Math.min(3.6, camKickRoll + camKickDir * ck.roll * kMult * (0.75 + Math.random() * 0.45)));
  scopePulse = Math.min(1.3, scopePulse + (ads ? 1 : 0.35));
}

function tryFire() {
  if (phase !== 'playing' || respawnUntil > performance.now()) return;
  const now = performance.now();
  const w = WEAPONS[wIdx];
  const st = ammo[wIdx];
  if (reloadUntil > 0 || now < nextFireAt) return;
  if (st.mag <= 0) {
    playEmpty();
    nextFireAt = now + 220;
    startReload();
    return;
  }

  st.mag--;
  nextFireAt = now + w.fireMs;
  if (w.use3d) view3d?.playFire(ads);
  weaponView.triggerFire(w);
  playShot(w.id);
  navigator.vibrate?.(w.id === 'sniper' ? 35 : 14);
  const ch = $('crosshair');
  ch.classList.add('bloom');
  setTimeout(() => ch.classList.remove('bloom'), 65);
  updateHudAmmo();

  const vw = Math.max(1, window.innerWidth);
  const vh = Math.max(1, window.innerHeight);
  const screenAimX = ads ? 0.5 : 0.5 + recoilYaw / vw;
  const screenAimY = ads ? 0.5 : 0.5 - recoilPitch / vh;
  const kz = Math.max(0.5, lastCamState.kickZoom || 1);
  const sx = lastCamState.shiftX || 0;
  const sy = lastCamState.shiftY || 0;
  const aimX = Math.max(0, Math.min(1, 0.5 + ((screenAimX - 0.5) * vw - sx) / (vw * kz)));
  const aimY = Math.max(0, Math.min(1, 0.5 + ((screenAimY - 0.5) * vh - sy) / (vh * kz)));
  weaponView.addImpact(aimX, aimY, fxCanvas.width, fxCanvas.height, currentZoom);
  applyShotRecoil(w);

  if (aiMode === 'live') {
    resolveShot(w, aimX, aimY, currentZoom);
  } else if (aiMode === 'fire' && detector.ready && !detector.busy && now >= nextDetectAt) {
    const shotZoom = currentZoom;
    if (camera.captureFrame(detCanvas, shotZoom)) {
      nextDetectAt = now + 120;
      const req = detector.detectAsync(detCanvas);
      if (req) {
        req.then((boxes) => {
          if (phase !== 'playing' || aiMode !== 'fire') return;
          lastDetBoxes = boxes;
          resolveShot(w, aimX, aimY, shotZoom);
        }).catch(() => {});
      }
    }
  }
}

function resolveShot(w, aimX = 0.5, aimY = 0.5, shotZoom = 1) {
  const cw = detCanvas.width, ch = detCanvas.height;
  if (!cw || !ch || !lastDetBoxes.length) return;
  const cx = cw * aimX, cy = ch * aimY;
  const tol = (w.spreadPx / Math.max(1, window.innerWidth)) * cw;

  if (net.solo && isSoloActive()) {
    const sRes = checkSoloShot(aimX, aimY, worldCanvas.width, worldCanvas.height, w.damage);
    if (sRes && sRes.hit) {
      flashHitMarker(sRes.isHead);
      playHit(sRes.isHead);
      weaponView.addMark(
        aimX, aimY,
        sRes.killed ? (sRes.isHead ? `KO HEAD +${sRes.dmg}` : `KO +${sRes.dmg}`) : (sRes.isHead ? `HEAD +${sRes.dmg}` : `+${sRes.dmg}`),
        sRes.isHead ? '#ff4d5a' : '#38f2a6',
        sRes.isHead, fxCanvas.width, fxCanvas.height, shotZoom
      );
      let me = players.get(myId);
      if (!me) { me = selfProfile(); players.set(myId, me); }
      me.score += sRes.dmg;
      if (sRes.killed) me.kills++;
      teamScores.red += sRes.dmg;
      updateHudScores();
      return;
    }
  }
  const hitBox = lastDetBoxes.find((b) =>
    cx >= b.originX - tol && cx <= b.originX + b.width + tol &&
    cy >= b.originY - tol && cy <= b.originY + b.height + tol
  );
  if (!hitBox) return;

  const isHead = cy <= hitBox.originY + hitBox.height * MATCH_DEFAULTS.headTopFraction;
  const dmg = Math.round(w.damage * (isHead ? MATCH_DEFAULTS.headshotMult : 1));

  if (net.solo) {
    flashHitMarker(isHead);
    playHit(isHead);
    weaponView.addMark(aimX, aimY, isHead ? `HEAD +${dmg}` : `+${dmg}`, isHead ? '#ff4d5a' : '#38f2a6', isHead, fxCanvas.width, fxCanvas.height, shotZoom);
    let me = players.get(myId);
    if (!me) { me = selfProfile(); players.set(myId, me); }
    me.score += dmg;
    if (isHead) me.kills++;
    teamScores.red += dmg;
    updateHudScores();
    return;
  }

  const sample = sampleBoxTorso(detCanvas, hitBox);
  const myTeam = $('lobby-team-select').value;
  const enemies = Array.from(players.values()).filter(
    (p) => p.id !== myId && (mode === 'ffa' || p.team !== myTeam)
  );
  const target = findBestOutfitMatch(sample, enemies);
  if (!target) {
    pushFeed('Person hit — outfit did not match an enemy');
    return;
  }

  flashHitMarker(isHead);
  playHit(isHead);
  weaponView.addMark(
    aimX, aimY,
    isHead ? `HEAD -${dmg}` : `${target.name} -${dmg}`,
    isHead ? '#ff4d5a' : '#ffda6b',
    isHead,
    fxCanvas.width, fxCanvas.height, shotZoom
  );

  net.send('hit', {
    targetId: target.id,
    shooterId: myId,
    shooterName: selfProfile().name,
    shooterTeam: myTeam,
    dmg,
    isHead
  });
}

function handleIncomingHit(ev) {
  if (phase !== 'playing') return;
  if (ev.targetId === myId && respawnUntil <= performance.now()) {
    hp = Math.max(0, hp - ev.dmg);
    updateHudHp();
    playHurt();
    navigator.vibrate?.([40, 30, 60]);
    const vig = $('damage-vignette');
    vig.classList.add('flash');
    setTimeout(() => vig.classList.remove('flash'), 170);

    if (hp <= 0) {
      respawnUntil = performance.now() + MATCH_DEFAULTS.respawnSec * 1000;
      const me = players.get(myId);
      if (me) me.deaths = (me.deaths || 0) + 1;
      $('respawn-by').textContent = `${ev.isHead ? 'Headshot' : 'Tagged'} by ${ev.shooterName}`;
      $('respawn-overlay').classList.remove('hidden');
      pushFeed(`${ev.shooterName} tagged ${me?.name || 'you'}`);
    }
  }
  const shooter = players.get(ev.shooterId);
  if (shooter) {
    shooter.score = (shooter.score || 0) + ev.dmg;
    if (ev.isHead) shooter.kills = (shooter.kills || 0) + 1;
  }
  if (isHost && (ev.shooterTeam === 'red' || ev.shooterTeam === 'blue')) {
    teamScores[ev.shooterTeam] += ev.dmg;
    broadcastState();
  }
  updateHudScores();
}

function flashHitMarker(isHead) {
  const hm = $('hitmarker');
  hm.classList.toggle('head', isHead);
  hm.classList.add('show');
  setTimeout(() => hm.classList.remove('show'), 140);
}

function pushFeed(text) {
  const feed = $('hud-feed');
  const el = document.createElement('div');
  el.className = 'feed-item';
  el.textContent = text;
  feed.prepend(el);
  while (feed.children.length > 4) feed.lastChild.remove();
  setTimeout(() => el.remove(), 4000);
}

function updateHudAmmo() {
  const w = WEAPONS[wIdx];
  const st = ammo[wIdx];
  $('hud-weapon-name').textContent = reloadUntil > 0 ? 'RELOAD…' : w.name;
  $('hud-ammo').textContent = `${st.mag} / ${st.res}`;
}

function updateHudHp() {
  $('hud-hp-bar').style.width = `${hp}%`;
  $('hud-hp-bar').style.background = hp > 45 ? '#38f2a6' : hp > 20 ? '#ffc84d' : '#ff4d5a';
  $('hud-hp-text').textContent = `${hp} HP`;
}

function updateHudScores() {
  $('hud-score-red').textContent = teamScores.red;
  $('hud-score-blue').textContent = teamScores.blue;
  const mins = String(Math.floor(Math.max(0, remainingSec) / 60)).padStart(2, '0');
  const secs = String(Math.max(0, Math.floor(remainingSec % 60))).padStart(2, '0');
  $('hud-timer').textContent = `${mins}:${secs}`;
}

function showScoreboard() {
  phase = 'ended';
  firing = false;
  view3d?.setVisible(false);
  $('respawn-overlay').classList.add('hidden');
  $('hud').classList.add('hidden');
  $('reticle-layer').classList.add('hidden');
  $('scope-overlay').classList.add('hidden');
  resetCamKick();
  $('scoreboard-overlay').classList.remove('hidden');

  const sorted = Array.from(players.values()).sort((a, b) => (b.score || 0) - (a.score || 0));
  $('scoreboard-body').innerHTML = sorted.map((p, i) =>
    `<div class="sb-row"><span>${i + 1}. ${p.name} (${p.team})</span><strong>${p.score || 0} pts</strong></div>`
  ).join('') || '<div class="sb-row"><span>No scores recorded</span></div>';
}

window.addEventListener('deviceorientation', (e) => {
  weaponView.updateGyro(e.alpha, e.beta, e.gamma, screen.orientation?.angle || 0);
});

let lastFrame = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const rawMs = now - lastFrame;
  const dt = Math.min(0.05, rawMs / 1000);
  lastFrame = now;

  if (phase !== 'playing') {
    maxFrameMs = 0;
    lastMaxFrameMs = 0;
    fpsFrames = 0;
    fpsWindowStart = now;
    return;
  }
  if (rawMs > maxFrameMs && rawMs < 2000) maxFrameMs = rawMs;
  if (net.solo && isSoloActive() && worldCanvas) {
    const wctx = worldCanvas.getContext('2d');
    if (wctx) {
      wctx.clearRect(0, 0, worldCanvas.width, worldCanvas.height);
      updateAndDrawSolo(wctx, worldCanvas.width, worldCanvas.height, dt);
    }
  }

  const w = WEAPONS[wIdx];

  fpsFrames++;
  if (now - fpsWindowStart >= 500) {
    currentFps = Math.round((fpsFrames * 1000) / (now - fpsWindowStart));
    lastMaxFrameMs = maxFrameMs;
    maxFrameMs = 0;
    fpsFrames = 0;
    fpsWindowStart = now;
    updatePerfPill();
  }

  const rec = Math.pow(Math.max(0.001, 1 - w.recoilRecover * 0.06), dt * 60);
  recoilPitch *= rec;
  recoilYaw *= rec;
  if (Math.abs(recoilPitch) < 0.05) recoilPitch = 0;
  if (Math.abs(recoilYaw) < 0.05) recoilYaw = 0;
  const chEl = $('crosshair');
  const chKey = `${recoilYaw.toFixed(1)},${recoilPitch.toFixed(1)}`;
  if (chKey !== lastChKey) {
    lastChKey = chKey;
    chEl.style.left = `calc(50% + ${recoilYaw.toFixed(1)}px)`;
    chEl.style.top = `calc(50% - ${recoilPitch.toFixed(1)}px)`;
  }

  const ck = w.camKick || { decay: 7, pulse: 0.025 };
  const cRec = Math.exp(-ck.decay * dt);
  camKickPitch *= cRec;
  camKickYaw *= cRec;
  camKickRoll *= cRec;
  scopePulse *= Math.exp(-9.0 * dt);
  if (Math.abs(camKickPitch) < 0.08) camKickPitch = 0;
  if (Math.abs(camKickYaw) < 0.08) camKickYaw = 0;
  if (Math.abs(camKickRoll) < 0.02) camKickRoll = 0;
  if (scopePulse < 0.005) scopePulse = 0;

  const effectiveAds = Boolean(ads && reloadUntil <= 0 && respawnUntil <= now);
  targetZoom = effectiveAds ? w.zoom : 1;
  const wantOpt = effectiveAds ? Math.min(camera.maxOpticalZoom, w.zoom) : 1;
  if (Math.abs(wantOpt - lastOptZoom) > 0.01) {
    lastOptZoom = wantOpt;
    camera.applyOpticalZoom(wantOpt);
  }
  chEl.classList.toggle('hidden', effectiveAds && (w.hasScope || w.use3d));

  currentZoom += (targetZoom - currentZoom) * Math.min(1, dt * 16);
  const scopedNow = Boolean(effectiveAds && w.hasScope);
  const shiftX = -camKickYaw;
  const shiftY = camKickPitch;
  const camPulse = scopedNow ? 1 + scopePulse * ck.pulse * 0.65 : 1;
  lastCamState = camera.applyDigitalZoom(currentZoom, shiftX, shiftY, scopedNow, camPulse);

  const scopeEl = $('scope-overlay');
  if (scopeEl) {
    scopeEl.classList.toggle('hidden', !scopedNow);
    const scopeTf = scopedNow
      ? `translate(${(camKickYaw * 0.28).toFixed(1)}px, ${(-camKickPitch * 0.28).toFixed(1)}px) scale(${(1 + scopePulse * ck.pulse).toFixed(3)}) rotate(${camKickRoll.toFixed(2)}deg)`
      : '';
    if (scopeTf !== lastScopeTf) {
      lastScopeTf = scopeTf;
      scopeEl.style.transform = scopeTf;
    }
  }

  if (aiMode === 'live' && detector.ready && !detector.busy && now >= nextDetectAt) {
    if (camera.captureFrame(detCanvas, currentZoom)) {
      nextDetectAt = now + 100;
      const req = detector.detectAsync(detCanvas);
      if (req) {
        req.then((boxes) => {
          if (phase !== 'playing' || aiMode !== 'live') return;
          lastDetBoxes = boxes;
          nextDetectAt = performance.now() + 80;
        }).catch(() => {});
      }
    } else {
      nextDetectAt = now + 200;
    }
  }

  const cw = detCanvas.width, ch = detCanvas.height;
  const centeredBox = aiMode === 'live'
    ? lastDetBoxes.find((b) =>
        cw * 0.5 >= b.originX && cw * 0.5 <= b.originX + b.width &&
        ch * 0.5 >= b.originY && ch * 0.5 <= b.originY + b.height
      )
    : null;
  chEl.classList.toggle('locked', Boolean(centeredBox));

  let reloadFrac = 0;
  if (reloadUntil > 0) {
    if (now >= reloadUntil) {
      const st = ammo[wIdx];
      const take = Math.min(w.magSize - st.mag, st.res);
      st.mag += take;
      st.res -= take;
      reloadUntil = 0;
      updateHudAmmo();
    } else {
      reloadFrac = 1 - (reloadUntil - now) / reloadTotal;
    }
  }

  if (firing && w.auto) tryFire();

  if (respawnUntil > 0) {
    if (now >= respawnUntil) {
      respawnUntil = 0;
      hp = MATCH_DEFAULTS.maxHp;
      updateHudHp();
      $('respawn-overlay').classList.add('hidden');
      if (w.use3d) view3d?.playDraw();
    } else {
      $('respawn-count').textContent = Math.ceil((respawnUntil - now) / 1000);
    }
  }

  if (isHost) {
    remainingSec = Math.max(0, Math.ceil((matchEndMs - now) / 1000));
    if (now - lastHostTick >= 1000) {
      lastHostTick = now;
      updateHudScores();
      broadcastState();
      if (remainingSec <= 0) showScoreboard();
    }
  }

  const normBoxes = aiMode === 'live' && cw && ch
    ? lastDetBoxes.map((b) => ({
        nx: b.originX / cw, ny: b.originY / ch, nw: b.width / cw, nh: b.height / ch
      }))
    : [];

  view3d?.setSway(weaponView.swayX, weaponView.swayY);
  try {
    view3d?.render(dt, {
      show: Boolean(w.use3d && respawnUntil <= now && !(ads && w.hasScope && reloadUntil <= 0)),
      ads,
      reloading: reloadUntil > 0,
      recoilPitch,
      recoilYaw
    });
  } catch (err) { setFxErr('3d', err); }

  const showWeapon = respawnUntil <= now;
  try {
    weaponView.renderWorld(worldCtx, worldCanvas.width, worldCanvas.height, dt, {
      showWeapon,
      boxes: normBoxes,
      zoom: currentZoom,
      shiftX: lastCamState.shiftX,
      shiftY: lastCamState.shiftY,
      kickZoom: lastCamState.kickZoom
    });
  } catch (err) { setFxErr('world', err); }
  try {
    weaponView.renderOverlay(fxCtx, fxCanvas.width, fxCanvas.height, dt, {
      weapon: w,
      reloadFrac,
      scoped: scopedNow,
      showWeapon,
      zoom: currentZoom,
      shiftX: lastCamState.shiftX,
      shiftY: lastCamState.shiftY,
      kickZoom: lastCamState.kickZoom
    });
  } catch (err) { setFxErr('ov', err); }
}

startScanPreview();
detector.init((msg) => { $('detector-status').textContent = msg; })
  .catch((err) => { $('detector-status').textContent = `Vision unavailable: ${err.message}`; });
if (view3d) {
  view3d.loadAll(
    WEAPONS.filter((w) => w.use3d && w.model),
    (msg) => { $('model-status').textContent = msg; }
  ).then(() => {
    try { view3d.prewarm?.(); } catch {}
  }).catch((err) => { $('model-status').textContent = `3D load failed: ${err.message}`; });
}
requestAnimationFrame(loop);

const btnStartLandscape = $('btn-start-landscape');
if (btnStartLandscape) {
  btnStartLandscape.addEventListener('click', async (e) => {
    e.stopPropagation();
    unlockAudio();
    const hint = $('rotate-hint');
    const res = await enableFullscreenAndGyro();
    setTimeout(() => {
      const stillPortrait = window.matchMedia?.('(orientation: portrait)').matches;
      if (!hint) return;
      if (!stillPortrait || res.locked) {
        hint.classList.add('hidden');
        hint.textContent = '';
      } else if (res.fullscreen) {
        hint.textContent = 'Fullscreen on — rotate your phone sideways to play.';
        hint.classList.remove('hidden');
      } else {
        hint.textContent = 'Rotate sideways or install CamStrike to Home screen for fullscreen.';
        hint.classList.remove('hidden');
      }
    }, 350);
  });
}
