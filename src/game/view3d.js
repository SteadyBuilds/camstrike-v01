import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const CAM_POS = new THREE.Vector3(0.011, 1.576, -0.101);
const PIVOT_ORIGIN = new THREE.Vector3(0.011, 1.48, 0.05);
const REL_PIVOT_ORIGIN = PIVOT_ORIGIN.clone().sub(CAM_POS);
const HIP_OFFSET = new THREE.Vector3(0, 0, 0);
const ADS_OFFSET = new THREE.Vector3(0.071, 0.054, 0.02);

// Exact active windows from m4_pbr.glb master timeline
const CLIP_RANGES = {
  Draw: [8.97, 10.00],
  Reload: [0.00, 3.67],
  Reload_Empty: [3.70, 7.50],
  Fire: [7.53, 8.33],
  Holster: [8.37, 8.93]
};

function sliceClip(clip, startSec, endSec) {
  const dur = Math.max(0.05, endSec - startSec);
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

    pushSample(0, startSec);
    for (let i = 0; i < track.times.length; i++) {
      const t = track.times[i];
      if (t > startSec + 0.0005 && t < endSec - 0.0005) {
        times.push(t - startSec);
        const off = i * stride;
        for (let k = 0; k < stride; k++) values.push(track.values[off + k]);
      }
    }
    pushSample(dur, endSec);

    const TrackCtor = track.constructor;
    const nt = new TrackCtor(track.name, times, values);
    if (typeof track.getInterpolation === 'function') {
      nt.setInterpolation(track.getInterpolation());
    }
    tracks.push(nt);
  }
  return new THREE.AnimationClip(clip.name, dur, tracks);
}

export class ViewModel3D {
  constructor(canvas) {
    this.canvas = canvas;
    this.ready = false;
    this.visible = false;
    this.root = null;

    // Eye-centered recoil group keeps rear aperture + front sight locked to hit pixels
    this.recoilGroup = new THREE.Group();
    this.recoilGroup.position.copy(CAM_POS);
    this.recoilGroup.rotation.order = 'YXZ';

    this.pivot = new THREE.Group();
    this.pivot.position.copy(REL_PIVOT_ORIGIN);
    this.recoilGroup.add(this.pivot);

    this.mixer = null;
    this.actions = {};
    this.activeAction = null;
    this.muzzleLight = null;
    this.muzzleSprite = null;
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
    this.camera.position.copy(CAM_POS);
    this.camera.lookAt(CAM_POS.x, CAM_POS.y, 10);

    const hemi = new THREE.HemisphereLight(0xeef4ff, 0x262b32, 0.95);
    this.scene.add(hemi);

    // Nudged forward/sideways and softened so the bare wrist stops blowing out
    const key = new THREE.DirectionalLight(0xfff1dc, 1.45);
    key.position.set(1.8, 3.6, 0.4);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0xa8d4ff, 1.0);
    rim.position.set(-2.0, 2.2, 2.5);
    this.scene.add(rim);

    // Muzzle flash local to PIVOT_ORIGIN (world barrel tip at -0.06, 1.46, 0.65)
    this.muzzleLight = new THREE.PointLight(0xffbe55, 0, 1.6, 2);
    this.muzzleLight.position.set(-0.071, -0.02, 0.60);
    this.pivot.add(this.muzzleLight);

    const flashTex = this.makeFlashTexture();
    const flashMat = new THREE.SpriteMaterial({
      map: flashTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0
    });
    this.muzzleSprite = new THREE.Sprite(flashMat);
    this.muzzleSprite.position.set(-0.071, -0.02, 0.61);
    this.muzzleSprite.scale.set(0.24, 0.24, 1);
    this.pivot.add(this.muzzleSprite);

    this.scene.add(this.recoilGroup);
    this.resize();
  }

  makeFlashTexture() {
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

  async load(url, onStatus = () => {}) {
    onStatus('Loading 3D M4 (~6.3 MB)…');
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(url);

    this.root = gltf.scene;
    this.root.position.copy(PIVOT_ORIGIN).negate();
    this.root.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.frustumCulled = false;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m) => {
        if (!m) return;
        const name = (m.name || '').toLowerCase();
        if (name.includes('hand')) {
          m.envMapIntensity = 0.10;
          if (typeof m.roughness === 'number') m.roughness = Math.max(m.roughness, 0.88);
          if (m.color) m.color.multiplyScalar(0.76);
        } else if (name.includes('glove')) {
          m.envMapIntensity = 0.18;
        } else if (name.includes('bullet')) {
          m.envMapIntensity = 1.1;
        } else {
          m.envMapIntensity = 0.95;
        }
        m.needsUpdate = true;
      });
    });

    this.pivot.add(this.root);

    this.mixer = new THREE.AnimationMixer(this.root);
    gltf.animations.forEach((rawClip) => {
      const range = CLIP_RANGES[rawClip.name];
      const clip = range ? sliceClip(rawClip, range[0], range[1]) : rawClip;
      const action = this.mixer.clipAction(clip);
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
      this.actions[clip.name] = action;
    });

    this.ready = true;
    onStatus(`M4 3D ready (${gltf.animations.length} anims)`);
    this.playDraw();
  }

  resize() {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setVisible(val) {
    if (this.visible === val) return;
    this.visible = val;
    this.canvas.style.display = val ? 'block' : 'none';
    if (!val) this.renderer.clear();
  }

  playClip(name, fade = 0.05, timeScale = 1) {
    if (!this.ready) return 0;
    const next = this.actions[name];
    if (!next) return 0;

    if (this.activeAction === next) {
      next.stop();
      next.reset();
      next.setEffectiveTimeScale(timeScale);
      next.setEffectiveWeight(1);
      next.play();
      return next.getClip().duration;
    }

    if (fade <= 0.02) {
      this.mixer.stopAllAction();
    } else if (this.activeAction) {
      this.activeAction.fadeOut(fade);
    }

    next.reset();
    next.setEffectiveTimeScale(timeScale);
    next.setEffectiveWeight(1);
    if (fade > 0.02) next.fadeIn(fade);
    next.play();
    this.activeAction = next;
    return next.getClip().duration;
  }

  playDraw() {
    this.playClip('Draw', 0.01, 1.35);
  }

  playHolster() {
    this.playClip('Holster', 0.03, 1.5);
  }

  playFire(isAds = false) {
    if (isAds) {
      this.kickBack = Math.min(0.028, this.kickBack + 0.015);
      this.kickPitch = Math.min(0.022, this.kickPitch + 0.010);
      this.kickRoll = (Math.random() - 0.5) * 0.012;
    } else {
      this.kickBack = Math.min(0.036, this.kickBack + 0.018);
      this.kickPitch = Math.min(0.055, this.kickPitch + 0.022);
      this.kickRoll = (Math.random() - 0.5) * 0.022;
    }
    this.flash = 1.0;
    this.playClip('Fire', 0.01, 1.85);
  }

  playReload(isEmpty = false, reloadMs = 2100) {
    const name = isEmpty && this.actions['Reload_Empty'] ? 'Reload_Empty' : 'Reload';
    const clip = this.actions[name];
    if (!clip) return;
    const scale = Math.max(0.8, clip.getClip().duration / Math.max(0.5, reloadMs / 1000));
    this.playClip(name, 0.06, scale);
  }

  setSway(swayX, swayY) {
    this.swayX = swayX;
    this.swayY = swayY;
  }

  render(dt, { show, ads, recoilPitch = 0, recoilYaw = 0 }) {
    this.setVisible(show && this.ready);
    if (!show || !this.ready) return;

    this.breathT += dt;
    this.adsBlend += ((ads ? 1 : 0) - this.adsBlend) * Math.min(1, dt * 14);
    this.kickBack *= Math.pow(0.002, dt);
    this.kickPitch *= Math.pow(0.003, dt);
    this.kickRoll *= Math.pow(0.004, dt);
    this.flash = Math.max(0, this.flash - dt * 22);

    const targetFov = ads ? 50 : 62;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 12);
      this.camera.updateProjectionMatrix();
    }

    const breatheScale = 1 - this.adsBlend * 0.78;
    const bx = Math.sin(this.breathT * 1.6) * 0.0022 * breatheScale;
    const by = Math.cos(this.breathT * 3.2) * 0.0018 * breatheScale;
    const sx = (this.swayX / 28) * 0.014 * breatheScale;
    const sy = -(this.swayY / 18) * 0.011 * breatheScale;

    this.pivot.position.lerpVectors(HIP_OFFSET, ADS_OFFSET, this.adsBlend).add(REL_PIVOT_ORIGIN);
    this.pivot.position.x += bx + sx;
    this.pivot.position.y += by + sy;
    this.pivot.position.z -= this.kickBack * (ads ? 0.65 : 1);

    this.pivot.rotation.set(
      -this.kickPitch * (ads ? 0.28 : 0.85),
      0,
      this.kickRoll * (ads ? 0.35 : 0.9)
    );

    const halfH = Math.max(1, window.innerHeight * 0.5);
    const tanHalfFov = Math.tan((this.camera.fov * Math.PI) / 360);
    const yawRad = Math.atan((recoilYaw / halfH) * tanHalfFov);
    const pitchRad = Math.atan((recoilPitch / halfH) * tanHalfFov * Math.cos(yawRad));

    // Exact 1.0 lock in ADS so iron sights track bullet holes; slightly softer in hip-fire
    const lockStrength = 0.85 + 0.15 * this.adsBlend;
    this.recoilGroup.rotation.set(
      -pitchRad * lockStrength,
      -yawRad * lockStrength,
      0
    );

    this.muzzleLight.intensity = this.flash * 7.5;
    this.muzzleSprite.material.opacity = this.flash;
    this.muzzleSprite.material.rotation = Math.random() * Math.PI * 2;
    const fScale = 0.16 + this.flash * 0.14;
    this.muzzleSprite.scale.set(fScale, fScale, 1);

    if (this.mixer) this.mixer.update(dt);
    this.renderer.render(this.scene, this.camera);
  }
}
