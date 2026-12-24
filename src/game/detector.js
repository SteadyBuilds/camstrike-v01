import { FilesetResolver, ObjectDetector } from '@mediapipe/tasks-vision';

const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite';
const WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm';
const DB_NAME = 'camstrike-models';
const STORE_NAME = 'blobs';
const MODEL_KEY = 'efficientdet-lite0-int8';

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE_NAME);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getCachedModel() {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(MODEL_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function cacheModel(bytes) {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(bytes, MODEL_KEY);
  } catch {
    /* ignore storage limits or private mode */
  }
}

export class PersonDetector {
  constructor() {
    this.detector = null;
    this.ready = false;
    this.lastTs = -1;
    this.lastBoxes = [];
    this.lastMs = 0;
    this.delegate = 'GPU';
  }

  async init(onStatus = () => {}) {
    onStatus('Checking cached vision model…');
    let bytes = await getCachedModel();
    if (!bytes) {
      onStatus('Downloading person detector (~4.6 MB)…');
      const res = await fetch(MODEL_URL);
      if (!res.ok) throw new Error(`Model fetch failed (${res.status})`);
      bytes = new Uint8Array(await res.arrayBuffer());
      await cacheModel(bytes);
    }

    onStatus('Initializing MediaPipe vision…');
    const vision = await FilesetResolver.forVisionTasks(WASM_URL);
    const make = (delegate) =>
      ObjectDetector.createFromOptions(vision, {
        baseOptions: { modelAssetBuffer: bytes.slice(0), delegate },
        runningMode: 'VIDEO',
        scoreThreshold: 0.42,
        categoryAllowlist: ['person'],
        maxResults: 6
      });

    try {
      this.detector = await make('GPU');
      this.delegate = 'GPU';
      onStatus('Vision ready (GPU)');
    } catch {
      this.detector = await make('CPU');
      this.delegate = 'CPU';
      onStatus('Vision ready (CPU fallback)');
    }
    this.ready = true;
  }

  detect(canvas) {
    if (!this.ready || !this.detector) return this.lastBoxes;
    const t0 = performance.now();
    const ts = Math.max(t0, this.lastTs + 1);
    this.lastTs = ts;
    const res = this.detector.detectForVideo(canvas, ts);
    this.lastMs = Math.round(performance.now() - t0);
    this.lastBoxes = (res?.detections || []).map((d) => ({
      score: d.categories?.[0]?.score || 0,
      originX: d.boundingBox.originX,
      originY: d.boundingBox.originY,
      width: d.boundingBox.width,
      height: d.boundingBox.height
    }));
    return this.lastBoxes;
  }
}
