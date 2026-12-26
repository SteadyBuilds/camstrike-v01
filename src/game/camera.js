export class CameraRig {
  constructor() {
    this.stream = null;
    this.track = null;
    this.video = null;
    this.detCtx = null;
    this.facing = 'environment';
    this.opticalZoom = 1;
    this.maxOpticalZoom = 1;
    this.lastCssZoom = -1;
    this.lastTransform = '';
  }

  async start(facing = this.facing, videoEl = null) {
    this.stop();
    this.facing = facing;
    if (videoEl) this.video = videoEl;
    if (!this.video) throw new Error('Missing video element');
    this.lastCssZoom = -1;
    this.lastTransform = '';
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: facing },
        width: { ideal: 1280 },
        height: { ideal: 720 }
      }
    });
    this.video.srcObject = this.stream;
    await this.video.play();
    this.track = this.stream.getVideoTracks()[0] || null;
    const caps = this.track?.getCapabilities?.() || {};
    this.maxOpticalZoom = caps.zoom?.max ? Math.min(caps.zoom.max, 4) : 1;
    this.opticalZoom = caps.zoom?.min || 1;
    return this.stream;
  }

  stop() {
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
      this.track = null;
    }
    if (this.video) {
      this.video.srcObject = null;
      this.video.style.transform = 'scale(1)';
    }
    this.lastCssZoom = -1;
    this.lastTransform = '';
  }

  async applyOpticalZoom(targetZoom) {
    if (!this.track || this.maxOpticalZoom <= 1) {
      this.opticalZoom = 1;
      return 1;
    }
    const clamped = Math.max(1, Math.min(this.maxOpticalZoom, targetZoom));
    try {
      await this.track.applyConstraints({ advanced: [{ zoom: clamped }] });
      this.opticalZoom = clamped;
    } catch {
      this.opticalZoom = 1;
    }
    return this.opticalZoom;
  }

  applyDigitalZoom(totalZoom = 1, shiftX = 0, shiftY = 0, scoped = false, pulseScale = 1) {
    if (!this.video) return { digitalZoom: 1, effZoom: 1, kickZoom: 1, shiftX: 0, shiftY: 0 };
    const digitalZoom = Math.max(1, totalZoom / Math.max(1, this.opticalZoom));
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const padY = scoped ? h * 0.10 : 0;
    const padX = scoped ? Math.max(0, (w - h * 0.80) * 0.5) : 0;
    const needX = 1 + (2 * Math.max(0, Math.abs(shiftX) - padX)) / w;
    const needY = 1 + (2 * Math.max(0, Math.abs(shiftY) - padY)) / h;
    const effZoom = Math.max(digitalZoom * pulseScale, needX, needY);
    const kickZoom = effZoom / digitalZoom;
    const tf = `translate(${shiftX.toFixed(1)}px, ${shiftY.toFixed(1)}px) scale(${effZoom.toFixed(3)})`;
    if (tf !== this.lastTransform) {
      this.lastTransform = tf;
      this.lastCssZoom = effZoom;
      this.video.style.transform = tf;
    }
    return { digitalZoom, effZoom, kickZoom, shiftX, shiftY };
  }

  captureFrame(detCanvas, totalZoom = 1) {
    if (!this.video || !detCanvas) return false;
    const vw = this.video.videoWidth;
    const vh = this.video.videoHeight;
    if (!vw || !vh) return false;

    const viewAspect = window.innerWidth / Math.max(1, window.innerHeight);
    const vidAspect = vw / vh;
    let baseW = vw;
    let baseH = vh;
    if (vidAspect > viewAspect) baseW = vh * viewAspect;
    else baseH = vw / viewAspect;

    const digitalZoom = Math.max(1, totalZoom / Math.max(1, this.opticalZoom));
    const sw = baseW / digitalZoom;
    const sh = baseH / digitalZoom;
    const sx = (vw - sw) / 2;
    const sy = (vh - sh) / 2;

    const targetW = 320;
    const targetH = Math.max(160, Math.round(targetW / viewAspect));
    if (detCanvas.width !== targetW || detCanvas.height !== targetH) {
      detCanvas.width = targetW;
      detCanvas.height = targetH;
      this.detCtx = detCanvas.getContext('2d', { alpha: false });
    } else if (!this.detCtx) {
      this.detCtx = detCanvas.getContext('2d', { alpha: false });
    }
    this.detCtx.drawImage(this.video, sx, sy, sw, sh, 0, 0, targetW, targetH);
    return true;
  }

  sampleCenterTorso(videoEl) {
    const vw = videoEl.videoWidth;
    const vh = videoEl.videoHeight;
    if (!vw || !vh) return null;
    const c = document.createElement('canvas');
    c.width = 24;
    c.height = 24;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(videoEl, vw * 0.34, vh * 0.28, vw * 0.32, vh * 0.44, 0, 0, 24, 24);
    return extractHsvProfile(ctx.getImageData(0, 0, 24, 24).data);
  }
}

let scratchCanvas = null;
let scratchCtx = null;

export function sampleBoxTorso(canvas, box) {
  if (!scratchCanvas) {
    scratchCanvas = document.createElement('canvas');
    scratchCanvas.width = 16;
    scratchCanvas.height = 16;
    scratchCtx = scratchCanvas.getContext('2d', { willReadFrequently: true });
  }
  const x = Math.max(0, Math.floor(box.originX + box.width * 0.25));
  const y = Math.max(0, Math.floor(box.originY + box.height * 0.24));
  const w = Math.max(4, Math.min(canvas.width - x, Math.floor(box.width * 0.5)));
  const h = Math.max(4, Math.min(canvas.height - y, Math.floor(box.height * 0.34)));
  scratchCtx.drawImage(canvas, x, y, w, h, 0, 0, 16, 16);
  return extractHsvProfile(scratchCtx.getImageData(0, 0, 16, 16).data);
}

function rgbToHsv(r, g, b) {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
    else if (max === gn) h = ((bn - rn) / d + 2) * 60;
    else h = ((rn - gn) / d + 4) * 60;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

function extractHsvProfile(data) {
  let sinSum = 0, cosSum = 0, sSum = 0, vSum = 0, count = 0;
  for (let i = 0; i < data.length; i += 4) {
    const hsv = rgbToHsv(data[i], data[i + 1], data[i + 2]);
    const rad = (hsv.h * Math.PI) / 180;
    const w = 0.2 + hsv.s;
    sinSum += Math.sin(rad) * w;
    cosSum += Math.cos(rad) * w;
    sSum += hsv.s;
    vSum += hsv.v;
    count++;
  }
  if (!count) return { h: 0, s: 0, v: 0 };
  let h = (Math.atan2(sinSum, cosSum) * 180) / Math.PI;
  if (h < 0) h += 360;
  return { h: Math.round(h), s: +(sSum / count).toFixed(2), v: +(vSum / count).toFixed(2) };
}

export function hsvDistance(a, b) {
  if (!a || !b) return 999;
  const rawH = Math.abs(a.h - b.h);
  const dH = Math.min(rawH, 360 - rawH) / 180;
  const satWeight = Math.min(a.s, b.s) < 0.16 ? 0.25 : 1.0;
  const dS = Math.abs(a.s - b.s);
  const dV = Math.abs(a.v - b.v);
  return dH * 1.4 * satWeight + dS * 0.75 + dV * 0.85;
}

export function findBestOutfitMatch(sample, candidates, threshold = 0.62) {
  let best = null;
  let bestDist = threshold;
  for (const p of candidates) {
    if (!p.outfit) continue;
    const d = hsvDistance(sample, p.outfit);
    if (d < bestDist) {
      bestDist = d;
      best = p;
    }
  }
  return best;
}

export function hsvToCss(hsv) {
  if (!hsv) return '#444';
  const l = Math.round(hsv.v * (1 - hsv.s / 2) * 100);
  const sl = l === 0 || l === 100 ? 0 : Math.round(((hsv.v - l / 100) / Math.min(l / 100, 1 - l / 100)) * 100);
  return `hsl(${hsv.h} ${Math.min(100, Math.max(0, sl))}% ${Math.min(92, Math.max(8, l))}%)`;
}
