import { FilesetResolver, ObjectDetector } from '@mediapipe/tasks-vision';

const WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm';

let detector = null;
let vision = null;
let delegate = 'CPU';
let cachedBytes = null;
let switching = false;
let lastTs = -1;
let scratchCanvas = null;
let scratchCtx = null;
let scratchMode = '';

async function createDetector(bytes, del) {
  if (!vision) vision = await FilesetResolver.forVisionTasks(WASM_URL);
  return ObjectDetector.createFromOptions(vision, {
    baseOptions: { modelAssetBuffer: bytes.slice(0), delegate: del },
    runningMode: 'VIDEO',
    scoreThreshold: 0.42,
    categoryAllowlist: ['person'],
    maxResults: 6
  });
}

async function initDetector(bytes, preferred = 'CPU') {
  self.postMessage({ type: 'status', message: 'Initializing vision worker…' });
  const first = preferred === 'GPU' ? 'GPU' : 'CPU';
  const second = first === 'GPU' ? 'CPU' : 'GPU';
  try {
    detector = await createDetector(bytes, first);
    delegate = first;
  } catch {
    detector = await createDetector(bytes, second);
    delegate = second;
  }
  cachedBytes = bytes;
  lastTs = -1;
  self.postMessage({ type: 'ready', delegate });
}

async function switchDelegate(want) {
  const target = want === 'GPU' ? 'GPU' : 'CPU';
  if (!cachedBytes || target === delegate) {
    self.postMessage({ type: 'delegate', delegate });
    return;
  }
  try { detector?.close?.(); } catch {}
  detector = null;
  try {
    detector = await createDetector(cachedBytes, target);
    delegate = target;
  } catch {
    detector = await createDetector(cachedBytes, 'CPU');
    delegate = 'CPU';
  }
  lastTs = -1;
  self.postMessage({ type: 'delegate', delegate });
}

function toSource(bitmap, width, height) {
  if (typeof OffscreenCanvas === 'undefined') return bitmap;
  const wantMode = delegate === 'CPU' ? 'cpu' : 'gpu';
  if (
    !scratchCanvas ||
    scratchCanvas.width !== width ||
    scratchCanvas.height !== height ||
    scratchMode !== wantMode
  ) {
    scratchCanvas = new OffscreenCanvas(width, height);
    scratchCtx =
      scratchCanvas.getContext(
        '2d',
        delegate === 'CPU'
          ? { willReadFrequently: true, alpha: false }
          : { alpha: false }
      ) || scratchCanvas.getContext('2d');
    scratchMode = wantMode;
  }
  scratchCtx.drawImage(bitmap, 0, 0, width, height);
  return scratchCanvas;
}

self.onmessage = async (e) => {
  const msg = e.data;
  if (!msg) return;

  if (msg.type === 'init') {
    try {
      await initDetector(new Uint8Array(msg.modelBytes), msg.delegate || 'CPU');
    } catch (err) {
      self.postMessage({ type: 'init-error', error: err?.message || String(err) });
    }
    return;
  }

  if (msg.type === 'set-delegate') {
    switching = true;
    try {
      await switchDelegate(msg.delegate);
    } catch (err) {
      self.postMessage({ type: 'delegate', delegate, error: err?.message || String(err) });
    } finally {
      switching = false;
    }
    return;
  }

  if (msg.type === 'detect') {
    const { id, bitmap, width, height } = msg;
    if (switching || !detector) {
      bitmap?.close?.();
      self.postMessage({
        type: 'error',
        id,
        error: switching ? 'Switching backend' : 'Detector not ready'
      });
      return;
    }
    try {
      const t0 = performance.now();
      const source = toSource(bitmap, width, height);
      if (source !== bitmap) bitmap?.close?.();

      const ts = Math.max(Math.round(t0), lastTs + 1);
      lastTs = ts;

      let res;
      try {
        res = detector.detectForVideo(source, ts);
      } catch (err) {
        if (delegate === 'GPU' && cachedBytes) {
          try { detector.close?.(); } catch {}
          detector = await createDetector(cachedBytes, 'CPU');
          delegate = 'CPU';
          self.postMessage({ type: 'delegate', delegate });
          const retryTs = Math.max(Math.round(performance.now()), lastTs + 1);
          lastTs = retryTs;
          res = detector.detectForVideo(source, retryTs);
        } else {
          throw err;
        }
      }

      const ms = Math.round(performance.now() - t0);
      const boxes = (res?.detections || []).map((d) => ({
        score: d.categories?.[0]?.score || 0,
        originX: d.boundingBox.originX,
        originY: d.boundingBox.originY,
        width: d.boundingBox.width,
        height: d.boundingBox.height
      }));
      self.postMessage({ type: 'result', id, boxes, ms, delegate });
    } catch (err) {
      self.postMessage({ type: 'error', id, error: err?.message || String(err) });
    } finally {
      bitmap?.close?.();
    }
  }
};
