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
  } catch {}
}

export class PersonDetector {
  constructor() {
    this.detector = null;
    this.worker = null;
    this.mode = 'none';
    this.ready = false;
    this.busy = false;
    this.switching = false;
    this.pendingDelegate = null;
    this.onDelegateChange = null;
    this.reqId = 0;
    this.pending = new Map();
    this.lastTs = -1;
    this.lastBoxes = [];
    this.lastMs = 0;
    this.delegate = 'CPU';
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

    if (typeof Worker !== 'undefined' && typeof createImageBitmap === 'function') {
      try {
        onStatus('Starting vision worker…');
        const del = await this.initWorker(bytes, onStatus);
        this.mode = 'worker';
        this.delegate = del;
        this.ready = true;
        onStatus(`Vision ready (Worker ${del})`);
        this.onDelegateChange?.(del);
        return;
      } catch {
        this.terminateWorker();
        onStatus('Worker unavailable, using main thread…');
      }
    }

    await this.initMainThread(bytes, onStatus);
    this.onDelegateChange?.(this.delegate);
  }

  _flushDelegate() {
    if (!this.pendingDelegate || this.busy || this.switching || !this.worker) return;
    const want = this.pendingDelegate;
    this.pendingDelegate = null;
    if (want === this.delegate) {
      this.onDelegateChange?.(this.delegate);
      return;
    }
    this.switching = true;
    this.busy = true;
    this.lastMs = 0;
    this.onDelegateChange?.(this.delegate);
    this.worker.postMessage({ type: 'set-delegate', delegate: want });
  }

  setDelegate(next) {
    const want = next === 'GPU' ? 'GPU' : 'CPU';
    if (this.mode !== 'worker' || !this.worker) return;
    if (want === this.delegate && !this.switching) return;
    this.pendingDelegate = want;
    this._flushDelegate();
  }

  initWorker(bytes, onStatus) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const worker = new Worker(new URL('./detectorWorker.js', import.meta.url));
      this.worker = worker;

      const failInit = (err) => {
        if (settled) return;
        settled = true;
        reject(err instanceof Error ? err : new Error(String(err)));
      };

      worker.onmessage = (e) => {
        const msg = e.data;
        if (!msg) return;

        if (msg.type === 'status') {
          onStatus(msg.message);
        } else if (msg.type === 'ready') {
          if (!settled) {
            settled = true;
            resolve(msg.delegate || 'CPU');
          }
        } else if (msg.type === 'init-error') {
          failInit(new Error(msg.error || 'Worker init failed'));
        } else if (msg.type === 'delegate') {
          this.delegate = msg.delegate || this.delegate;
          this.switching = false;
          this.busy = false;
          this.lastMs = 0;
          this.onDelegateChange?.(this.delegate);
          this._flushDelegate();
        } else if (msg.type === 'result') {
          this.lastMs = msg.ms;
          this.lastBoxes = msg.boxes;
          if (msg.delegate) this.delegate = msg.delegate;
          this.busy = false;
          const p = this.pending.get(msg.id);
          if (p) {
            this.pending.delete(msg.id);
            p.resolve(msg.boxes);
          }
          this._flushDelegate();
        } else if (msg.type === 'error') {
          this.busy = false;
          const p = this.pending.get(msg.id);
          if (p) {
            this.pending.delete(msg.id);
            p.reject(new Error(msg.error || 'Worker detect failed'));
          }
          this._flushDelegate();
        }
      };

      worker.onerror = (ev) => {
        const err = new Error(ev.message || 'Vision worker error');
        if (!settled) {
          failInit(err);
          return;
        }
        this.switching = false;
        this.busy = false;
        for (const p of this.pending.values()) p.reject(err);
        this.pending.clear();
      };

      const bufCopy = bytes.slice(0).buffer;
      worker.postMessage({ type: 'init', modelBytes: bufCopy, delegate: this.delegate }, [bufCopy]);
    });
  }

  terminateWorker() {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.switching = false;
    this.busy = false;
    this.pendingDelegate = null;
    this.pending.clear();
  }

  async initMainThread(bytes, onStatus) {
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
      this.detector = await make('CPU');
      this.delegate = 'CPU';
      onStatus('Vision ready (CPU fallback)');
    } catch {
      this.detector = await make('GPU');
      this.delegate = 'GPU';
      onStatus('Vision ready (GPU fallback)');
    }
    this.mode = 'main';
    this.ready = true;
  }

  detect(canvas) {
    if (!this.ready || !this.detector) return this.lastBoxes;
    const t0 = performance.now();
    const ts = Math.max(Math.round(t0), this.lastTs + 1);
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

  detectAsync(canvas) {
    if (!this.ready || this.busy || this.switching) return null;
    if (this.mode === 'main') return Promise.resolve(this.detect(canvas));
    if (!this.worker) return null;

    this.busy = true;
    const id = ++this.reqId;
    const width = canvas.width;
    const height = canvas.height;

    return createImageBitmap(canvas)
      .then(
        (bitmap) =>
          new Promise((resolve, reject) => {
            this.pending.set(id, { resolve, reject });
            try {
              this.worker.postMessage(
                { type: 'detect', id, bitmap, width, height },
                [bitmap]
              );
            } catch (err) {
              bitmap.close?.();
              this.pending.delete(id);
              this.busy = false;
              reject(err);
            }
          })
      )
      .catch((err) => {
        this.busy = false;
        this.pending.delete(id);
        throw err;
      });
  }
}
