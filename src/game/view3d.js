import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const HIP_POS = new THREE.Vector3(0, 0, 0);
const ADS_POS = new THREE.Vector3(0.071, 0.036, 0.02);

export class ViewModel3D {
  constructor(canvas) {
    this.canvas = canvas;
    this.ready = false;
    this.visible = false;
    this.root = null;
    this.pivot = new THREE.Group();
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
    this.holsterTimer = 0;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Near plane 0.01 prevents rear sight/gloves clipping close to eye
    this.camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.01, 20);
    this.camera.position.set(0.011, 1.576, -0.101);
    this.camera.lookAt(0.011, 1.576, 10);

    const hemi = new THREE.HemisphereLight(0xeef4ff, 0x2a2f36, 1.15);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff4e0, 2.2);
    key.position.set(1.5, 4.0, -1.2);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0xa8d4ff, 1.1);
    rim.position.set(-2.0, 2.2, 2.5);
    this.scene.add(rim);

    // Muzzle flash sprite + dynamic light positioned at M4 barrel tip
    this.muzzleLight = new THREE.PointLight(0xffbe55, 0, 1.6, 2);
    this.muzzleLight.position.set(-0.06, 1.46, 0.65);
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
    this.muzzleSprite.position.set(-0.06, 1.46, 0.66);
    this.muzzleSprite.scale.set(0.24, 0.24, 1);
    this.pivot.add(this.muzzleSprite);

    this.scene.add(this.pivot);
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
    this.root.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.frustumCulled = false;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m) => {
        if (!m) return;
        const name = (m.name || '').toLowerCase();
        if (name.includes('hand') || name.includes('glove')) {
          m.envMapIntensity = 0.25;
          if (name.includes('hand')) m.color?.setRGB(1, 1, 1);
        } else if (name.includes('bullet')) {
          m.envMapIntensity = 1.1;
        } else {
          m.envMapIntensity = 0.85;
        }
        m.needsUpdate = true;
      });
    });

    this.pivot.add(this.root);

    this.mixer = new THREE.AnimationMixer(this.root);
    gltf.animations.forEach((clip) => {
      const action = this.mixer.clipAction(clip);
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = false;
      this.actions[clip.name] = action;
    });

    this.ready = true;
    onStatus(`M4 3D ready (${gltf.animations.length} anims)`);
    this.playClip('Draw', 0.01, 1.0);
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

  playClip(name, fade = 0.06, timeScale = 1, clamp = false) {
    if (!this.ready) return 0;
    const next = this.actions[name];
    if (!next) return 0;
    if (this.activeAction && this.activeAction !== next) {
      this.activeAction.fadeOut(fade);
    }
    next.reset();
    next.clampWhenFinished = clamp;
    next.setEffectiveTimeScale(timeScale);
    next.setEffectiveWeight(1);
    next.fadeIn(fade).play();
    this.activeAction = next;
    return next.getClip().duration;
  }

  playDraw() {
    this.holsterTimer = 0;
    this.playClip('Draw', 0.04, 1.15);
  }

  playHolster() {
    this.playClip('Holster', 0.05, 1.4, true);
  }

  playFire(fireMs = 92) {
    this.kickBack = Math.min(0.032, this.kickBack + 0.016);
    this.kickPitch = Math.min(0.07, this.kickPitch + 0.028);
    this.kickRoll = (Math.random() - 0.5) * 0.024;
    this.flash = 1.0;

    const clip = this.actions['Fire'];
    if (clip) {
      const targetSec = Math.max(0.08, (fireMs / 1000) * 1.15);
      const scale = Math.min(3.0, Math.max(1.0, clip.getClip().duration / targetSec));
      this.playClip('Fire', 0.02, scale);
    }
  }

  playReload(isEmpty = false, reloadMs = 2100) {
    const name = isEmpty && this.actions['Reload_Empty'] ? 'Reload_Empty' : 'Reload';
    const clip = this.actions[name];
    if (!clip) return;
    const scale = Math.max(0.6, clip.getClip().duration / Math.max(0.5, reloadMs / 1000));
    this.playClip(name, 0.08, scale);
  }

  setSway(swayX, swayY) {
    this.swayX = swayX;
    this.swayY = swayY;
  }

  render(dt, { show, ads }) {
    this.setVisible(show && this.ready);
    if (!show || !this.ready) return;

    this.breathT += dt;
    this.adsBlend += ((ads ? 1 : 0) - this.adsBlend) * Math.min(1, dt * 14);
    this.kickBack *= Math.pow(0.002, dt);
    this.kickPitch *= Math.pow(0.003, dt);
    this.kickRoll *= Math.pow(0.004, dt);
    this.flash = Math.max(0, this.flash - dt * 22);

    const breatheScale = 1 - this.adsBlend * 0.72;
    const bx = Math.sin(this.breathT * 1.6) * 0.0022 * breatheScale;
    const by = Math.cos(this.breathT * 3.2) * 0.0018 * breatheScale;
    const sx = (this.swayX / 28) * 0.014 * breatheScale;
    const sy = -(this.swayY / 18) * 0.011 * breatheScale;

    this.pivot.position.lerpVectors(HIP_POS, ADS_POS, this.adsBlend);
    this.pivot.position.x += bx + sx;
    this.pivot.position.y += by + sy;
    this.pivot.position.z -= this.kickBack * (ads ? 0.55 : 1);

    this.pivot.rotation.set(
      this.kickPitch * (ads ? 0.5 : 1),
      0,
      this.kickRoll * (ads ? 0.45 : 1)
    );

    const targetFov = ads ? 50 : 62;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 12);
      this.camera.updateProjectionMatrix();
    }

    this.muzzleLight.intensity = this.flash * 7.5;
    this.muzzleSprite.material.opacity = this.flash;
    this.muzzleSprite.material.rotation = Math.random() * Math.PI * 2;
    const fScale = 0.16 + this.flash * 0.14;
    this.muzzleSprite.scale.set(fScale, fScale, 1);

    if (this.mixer) this.mixer.update(dt);
    this.renderer.render(this.scene, this.camera);
  }
}
