import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

function sliceClip(clip, startSec, endSec, customName = null) {
  const s = Math.max(0, startSec);
  const e = Math.min(clip.duration, endSec);
  const dur = Math.max(0.05, e - s);
  const tracks = [];
  for (const track of clip.tracks) {
    if (!track.times || track.times.length === 0) continue;
    const stride = track.getValueSize();
    const interp = track.createInterpolant();
    const times = [];
    const values = [];

    const pushSample = (localT, srcT) => {
      const res = interp.evaluate(srcT);
      times.push(localT);
      for (let k = 0; k < stride; k++) values.push(res[k]);
    };

    pushSample(0, s);
    for (let i = 0; i < track.times.length; i++) {
      const t = track.times[i];
      if (t > s + 0.0005 && t < e - 0.0005) {
        times.push(t - s);
        const off = i * stride;
        for (let k = 0; k < stride; k++) values.push(track.values[off + k]);
      }
    }
    pushSample(dur, e);

    const TrackCtor = track.constructor;
    const nt = new TrackCtor(track.name, times, values);
    if (typeof track.getInterpolation === 'function') {
      nt.setInterpolation(track.getInterpolation());
    }
    tracks.push(nt);
  }
  return new THREE.AnimationClip(customName || clip.name, dur, tracks);
}

function makeFlashTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,235,1)');
  g.addColorStop(0.28, 'rgba(255,205,95,0.95)');
  g.addColorStop(0.6, 'rgba(255,120,30,0.45)');
  g.addColorStop(1, 'rgba(255,90,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = 'rgba(255,238,165,0.85)';
  ctx.translate(64, 64);
  for (let i = 0; i < 6; i++) {
    ctx.rotate(Math.PI / 3);
    ctx.beginPath();
    ctx.moveTo(-6, 0);
    ctx.lineTo(0, -56);
    ctx.lineTo(6, 0);
    ctx.closePath();
    ctx.fill();
  }
  return new THREE.CanvasTexture(c);
}

export class ViewModel3D {
  constructor(canvas) {
    this.canvas = canvas;
    this.visible = false;
    this.entries = new Map();
    this.desiredId = null;
    this.activeId = null;

    this.flash = 0;
    this.kickBack = 0;
    this.kickPitch = 0;
    this.kickRoll = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.adsBlend = 0;
    this.breathT = 0;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      stencil: false,
      powerPreference: 'high-performance'
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.01, 20);

    const hemi = new THREE.HemisphereLight(0xeef4ff, 0x262b32, 0.95);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff1dc, 1.45);
    key.position.set(1.8, 3.6, 0.4);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0xa8d4ff, 1.0);
    rim.position.set(-2.0, 2.2, 2.5);
    this.scene.add(rim);

    // Shared muzzle flash light + sprite reparented to active weapon pivot
    this.muzzleLight = new THREE.PointLight(0xffbe55, 0, 1.6, 2);
    const flashMat = new THREE.SpriteMaterial({
      map: makeFlashTexture(),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0
    });
    this.muzzleSprite = new THREE.Sprite(flashMat);

    this.loader = new GLTFLoader();
    this.resize();
  }

  get ready() {
    return Boolean(this.activeId && this.entries.has(this.activeId));
  }

  get active() {
    return this.activeId ? this.entries.get(this.activeId) : null;
  }

  async loadWeapon(weaponCfg) {
    const m = weaponCfg.model;
    const gltf = await this.loader.loadAsync(m.url);

    const camPos = new THREE.Vector3(...(m.camPos || [0.011, 1.576, -0.101]));
    const pivotOrigin = new THREE.Vector3(...(m.pivotOrigin || [0.011, 1.48, 0.05]));
    const relPivot = pivotOrigin.clone().sub(camPos);

    const recoilGroup = new THREE.Group();
    recoilGroup.position.copy(camPos);
    recoilGroup.rotation.order = 'YXZ';
    recoilGroup.visible = false;

    const pivot = new THREE.Group();
    pivot.position.copy(relPivot);
    recoilGroup.add(pivot);

    const root = gltf.scene;
    if (m.scale && m.scale !== 1) root.scale.setScalar(m.scale);
    root.position.copy(pivotOrigin).negate();

    const mt = m.mats || {};
    root.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.frustumCulled = false;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((mat) => {
        if (!mat) return;
        const name = (mat.name || '').toLowerCase();
        if (name.includes('hand') || name.includes('arm')) {
          const h = mt.hand || {};
          mat.envMapIntensity = h.env ?? 0.10;
          if (typeof mat.roughness === 'number') mat.roughness = Math.max(mat.roughness, h.roughMin ?? 0.88);
          if ('specularIntensity' in mat) mat.specularIntensity = 0.12;
          if (mat.color && h.colorMult) mat.color.multiplyScalar(h.colorMult);
        } else if (name.includes('glove')) {
          const g = mt.glove || {};
          mat.envMapIntensity = g.env ?? 0.18;
          if (typeof mat.roughness === 'number') mat.roughness = Math.max(mat.roughness, g.roughMin ?? 0.82);
          if ('specularIntensity' in mat) mat.specularIntensity = 0.12;
        } else if (name.includes('bullet')) {
          mat.envMapIntensity = 1.1;
        } else {
          const gm = mt.gun || {};
          mat.envMapIntensity = gm.env ?? 0.90;
          if (gm.metalMax != null && !mat.metalnessMap && typeof mat.metalness === 'number') {
            mat.metalness = Math.min(mat.metalness, gm.metalMax);
          }
        }
        mat.needsUpdate = true;
      });
    });

    pivot.add(root);
    this.scene.add(recoilGroup);

    const mixer = new THREE.AnimationMixer(root);
    const actions = {};
    const clipMap = m.clips || {};
    const rawByName = new Map(gltf.animations.map((c) => [c.name, c]));

    for (const [role, spec] of Object.entries(clipMap)) {
      const raw = rawByName.get(spec.name);
      if (!raw) continue;
      const clip = spec.range ? sliceClip(raw, spec.range[0], spec.range[1], `${raw.name}_${role}`) : raw;
      const action = mixer.clipAction(clip);
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
      actions[role] = { action, spec, duration: clip.duration };
    }

    const entry = {
      id: weaponCfg.id,
      name: weaponCfg.name,
      cfg: m,
      camPos,
      relPivot,
      hipOffset: new THREE.Vector3(...(m.hipOffset || [0, 0, 0])),
      adsOffset: new THREE.Vector3(...(m.adsOffset || [0, 0, 0])),
      hipFov: m.hipFov || 62,
      adsFov: m.adsFov || 50,
      muzzleLocal: new THREE.Vector3(...(m.muzzleLocal || [0, 0, 0.5])),
      flashScale: m.flashScale || 0.22,
      recoilGroup,
      pivot,
      root,
      mixer,
      actions,
      activeAction: null
    };

    this.entries.set(weaponCfg.id, entry);
    if (!this.desiredId || this.desiredId === weaponCfg.id) {
      this.setWeapon(weaponCfg);
    }
    return entry;
  }

  async loadAll(weaponList, onStatus = () => {}) {
    if (!weaponList.length) return;
    if (!this.desiredId) this.desiredId = weaponList[0].id;
    onStatus(`Loading 3D (0/${weaponList.length})…`);
    let done = 0;
    const okNames = [];
    const failNames = [];

    await Promise.all(
      weaponList.map(async (w) => {
        try {
          await this.loadWeapon(w);
          okNames.push(w.name);
        } catch (err) {
          failNames.push(`${w.name}: ${err.message}`);
        } finally {
          done++;
          if (done < weaponList.length) {
            onStatus(`Loading 3D (${done}/${weaponList.length})…`);
          }
        }
      })
    );

    if (failNames.length) {
      onStatus(`3D: ${okNames.join(', ')} | err: ${failNames.join('; ')}`);
    } else {
      onStatus(`3D ready: ${okNames.join(', ')}`);
    }
  }

  setWeapon(weaponCfg) {
    if (!weaponCfg) return;
    this.desiredId = weaponCfg.id;
    const entry = this.entries.get(weaponCfg.id);
    if (!entry) return;

    if (this.activeId && this.activeId !== weaponCfg.id) {
      const prev = this.entries.get(this.activeId);
      if (prev) prev.recoilGroup.visible = false;
    }

    this.activeId = weaponCfg.id;
    this.kickBack = 0;
    this.kickPitch = 0;
    this.kickRoll = 0;
    this.flash = 0;
    this.adsBlend = 0;

    this.camera.position.copy(entry.camPos);
    this.camera.lookAt(entry.camPos.x, entry.camPos.y, entry.camPos.z + 10);
    this.camera.fov = entry.hipFov;
    this.camera.updateProjectionMatrix();

    entry.pivot.add(this.muzzleLight);
    entry.pivot.add(this.muzzleSprite);
    this.muzzleLight.position.copy(entry.muzzleLocal);
    this.muzzleSprite.position.copy(entry.muzzleLocal);
    this.muzzleLight.intensity = 0;
    this.muzzleSprite.material.opacity = 0;

    entry.recoilGroup.visible = this.visible;
    this.playDraw();
  }

  resize() {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setVisible(val) {
    this.visible = val;
    this.canvas.style.display = val ? 'block' : 'none';
    for (const [id, entry] of this.entries) {
      entry.recoilGroup.visible = val && id === this.activeId;
    }
    if (!val) this.renderer.clear();
  }

  playRole(role, fade = 0.05, timeScale = 1) {
    const entry = this.active;
    if (!entry) return 0;
    const item = entry.actions[role];
    if (!item) return 0;
    const { action, duration } = item;

    if (entry.activeAction === action) {
      action.stop();
      action.reset();
      action.setEffectiveTimeScale(timeScale);
      action.setEffectiveWeight(1);
      action.play();
      return duration;
    }

    if (fade <= 0.02) {
      entry.mixer.stopAllAction();
    } else if (entry.activeAction) {
      entry.activeAction.fadeOut(fade);
    }

    action.reset();
    action.setEffectiveTimeScale(timeScale);
    action.setEffectiveWeight(1);
    if (fade > 0.02) action.fadeIn(fade);
    action.play();
    entry.activeAction = action;
    return duration;
  }

  playDraw() {
    const item = this.active?.actions.draw;
    this.playRole('draw', 0.01, item?.spec.speed || 1.35);
  }

  playHolster() {
    const item = this.active?.actions.holster;
    this.playRole('holster', 0.03, item?.spec.speed || 1.45);
  }

  playFire(isAds = false) {
    const ks = this.active?.cfg?.kickScale ?? 1;
    if (isAds) {
      const isPistol = this.activeId === 'pistol';
      this.kickBack = Math.min((isPistol ? 0.020 : 0.028) * ks, this.kickBack + 0.014 * ks);
      this.kickPitch = isPistol ? 0 : Math.min(0.022 * ks, this.kickPitch + 0.010 * ks);
      this.kickRoll = (Math.random() - 0.5) * (isPistol ? 0.007 : 0.012) * ks;
    } else {
      this.kickBack = Math.min(0.036 * ks, this.kickBack + 0.018 * ks);
      this.kickPitch = Math.min(0.055 * ks, this.kickPitch + 0.022 * ks);
      this.kickRoll = (Math.random() - 0.5) * 0.022 * ks;
    }
    this.flash = 1.0;
    const item = this.active?.actions.fire;
    this.playRole('fire', 0.01, item?.spec.speed || 1.6);
  }

  playReload(isEmpty = false, reloadMs = 2000) {
    const entry = this.active;
    if (!entry) return;
    const role = isEmpty && entry.actions.reloadEmpty ? 'reloadEmpty' : 'reload';
    const item = entry.actions[role];
    if (!item) return;
    const scale = item.spec.matchMs
      ? Math.max(0.8, item.duration / Math.max(0.5, reloadMs / 1000))
      : (item.spec.speed || 1);
    this.playRole(role, 0.06, scale);
  }

  setSway(swayX, swayY) {
    this.swayX = swayX;
    this.swayY = swayY;
  }

  prewarm() {
    if (!this.entries.size) return;
    const saved = [];
    const seenTex = new Set();
    const lightParent = this.muzzleLight.parent;
    const spriteParent = this.muzzleSprite.parent;
    if (!lightParent) this.scene.add(this.muzzleLight);
    if (!spriteParent) this.scene.add(this.muzzleSprite);
    for (const entry of this.entries.values()) {
      saved.push([entry.recoilGroup, entry.recoilGroup.visible]);
      entry.recoilGroup.visible = true;
      entry.pivot.traverse((obj) => {
        const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
        for (const mat of mats) {
          for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) {
            const tex = mat[k];
            if (tex?.isTexture && !seenTex.has(tex)) {
              seenTex.add(tex);
              try { this.renderer.initTexture?.(tex); } catch {}
            }
          }
        }
      });
    }
    try { this.renderer.compile(this.scene, this.camera); } catch {}
    for (const [grp, vis] of saved) grp.visible = vis;
    if (!lightParent) this.scene.remove(this.muzzleLight);
    if (!spriteParent) this.scene.remove(this.muzzleSprite);
  }

  render(dt, { show, ads, reloading = false, recoilPitch = 0, recoilYaw = 0 }) {
    const entry = this.active;
    this.setVisible(Boolean(show && entry));
    if (!show || !entry) return;

    this.breathT += dt;
    const targetAds = ads && !reloading ? 1 : 0;
    this.adsBlend += (targetAds - this.adsBlend) * Math.min(1, dt * 14);
    this.kickBack *= Math.pow(0.002, dt);
    this.kickPitch *= Math.pow(0.003, dt);
    this.kickRoll *= Math.pow(0.004, dt);
    this.flash = Math.max(0, this.flash - dt * 22);

    const targetFov = entry.hipFov + (entry.adsFov - entry.hipFov) * this.adsBlend;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 12);
      this.camera.updateProjectionMatrix();
    }

    const breatheScale = 1 - this.adsBlend * 0.78;
    const bx = Math.sin(this.breathT * 1.6) * 0.0022 * breatheScale;
    const by = Math.cos(this.breathT * 3.2) * 0.0018 * breatheScale;
    const sx = (this.swayX / 28) * 0.014 * breatheScale;
    const sy = -(this.swayY / 18) * 0.011 * breatheScale;

    entry.pivot.position.lerpVectors(entry.hipOffset, entry.adsOffset, this.adsBlend).add(entry.relPivot);
    entry.pivot.position.x += bx + sx;
    entry.pivot.position.y += by + sy;
    entry.pivot.position.z -= this.kickBack * (ads ? 0.65 : 1);

    entry.pivot.rotation.set(
      -this.kickPitch * (ads ? 0.28 : 0.85),
      0,
      this.kickRoll * (ads ? 0.35 : 0.9)
    );

    const halfH = Math.max(1, window.innerHeight * 0.5);
    const tanHalfFov = Math.tan((this.camera.fov * Math.PI) / 360);
    const yawRad = Math.atan((recoilYaw / halfH) * tanHalfFov);
    const pitchRad = Math.atan((recoilPitch / halfH) * tanHalfFov * Math.cos(yawRad));

    const lockStrength = 0.85 + 0.15 * this.adsBlend;
    entry.recoilGroup.rotation.set(
      -pitchRad * lockStrength,
      -yawRad * lockStrength,
      0
    );

    const adsFlashMult = 1 - this.adsBlend * 0.28;
    this.muzzleLight.intensity = this.flash * (ads ? 5.2 : 7.5);
    this.muzzleSprite.material.opacity = this.flash * (ads ? 0.78 : 1);
    if (this.flash > 0) this.muzzleSprite.material.rotation = Math.random() * Math.PI * 2;
    const fScale = entry.flashScale * (0.68 + this.flash * 0.55) * adsFlashMult;
    this.muzzleSprite.scale.set(fScale, fScale, 1);

    entry.mixer.update(dt);
    this.renderer.render(this.scene, this.camera);
  }
}
