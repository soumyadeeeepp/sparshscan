// Runs the camera, the face landmarker and the 5-step scan protocol.

import { loadLandmarker, startCamera, stopCamera } from './camera.js';
import {
  toPx, measureGeometry, analysisROI, skinReference, frameQuality, scleraFraction, eyebrowDensity, blendshapeMap,
} from './metrics.js';
import { summarizeStep, validateStep } from './features.js';
import { STEPS, QUALITY, MIN_VALID_FRAMES, MAX_STEP_RETRIES } from './config.js';
import { DRAW } from './landmarks.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class ScanSession {
  constructor({ video, canvas, facing = 'user', onFrame = () => {} }) {
    this.video = video;
    this.canvas = canvas;
    this.facing = facing;
    this.onFrame = onFrame;
    this.work = document.createElement('canvas');
    this.wctx = this.work.getContext('2d', { willReadFrequently: true });
    this.latest = null;
    this.capture = null;
    this.running = false;
    this.aborted = false;
    this.lastVideoTime = -1;
  }

  async init() {
    this.landmarker = await loadLandmarker();
    this.stream = await startCamera(this.video, this.facing);
    this.running = true;
    this.loop();
  }

  async switchCamera(facing) {
    stopCamera(this.stream);
    this.facing = facing;
    this.stream = await startCamera(this.video, facing);
  }

  stop() {
    this.running = false;
    this.aborted = true;
    stopCamera(this.stream);
    this.stream = null;
  }

  loop() {
    if (!this.running) return;
    requestAnimationFrame(() => this.loop());
    const v = this.video;
    if (v.readyState < 2 || !v.videoWidth || v.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = v.currentTime;
    let res;
    try {
      res = this.landmarker.detectForVideo(v, performance.now());
    } catch {
      return;
    }
    this.process(res, performance.now());
  }

  process(res, now) {
    const W = this.video.videoWidth;
    const H = this.video.videoHeight;
    if (!res || !res.faceLandmarks || !res.faceLandmarks.length) {
      this.latest = { face: false, t: now, quality: { ok: false, pixelOk: false, issues: ['noFace'] } };
      this.draw(null);
      this.onFrame(this.latest);
      return;
    }
    const P = toPx(res.faceLandmarks[0], W, H);
    if (this.work.width !== W || this.work.height !== H) {
      this.work.width = W;
      this.work.height = H;
    }
    const roi = analysisROI(P, W, H);
    this.wctx.drawImage(this.video, 0, 0, W, H);
    const id = this.wctx.getImageData(roi.x, roi.y, roi.w, roi.h);
    const img = { data: id.data, width: id.width, height: id.height, ox: roi.x, oy: roi.y };
    const skin = skinReference(img, P);
    const quality = frameQuality(P, W, H, skin, QUALITY);
    const frame = {
      face: true,
      t: now,
      ...measureGeometry(P),
      skinLum: skin ? skin.lum : null,
      balance: skin ? skin.balance : null,
      quality,
      bs: blendshapeMap(res.faceBlendshapes && res.faceBlendshapes[0] && res.faceBlendshapes[0].categories),
    };
    const cap = this.capture;
    if (cap && quality.pixelOk) {
      if (cap.pixels.sclera) {
        frame.sclR = scleraFraction(img, P, 'R', skin);
        frame.sclL = scleraFraction(img, P, 'L', skin);
      }
      if (cap.pixels.brows && cap.count++ % 2 === 0) {
        frame.browR = eyebrowDensity(img, P, 'R');
        frame.browL = eyebrowDensity(img, P, 'L');
      }
    }
    if (cap && quality.ok) {
      cap.series.push(frame);
      if (now - cap.start >= cap.settleMs) cap.frames.push(frame);
    }
    this.latest = frame;
    this.draw(P, quality);
    this.onFrame(frame);
  }

  draw(P, quality) {
    const c = this.canvas;
    const W = this.video.videoWidth || 640;
    const H = this.video.videoHeight || 480;
    if (c.width !== W) c.width = W;
    if (c.height !== H) c.height = H;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    if (!P) return;
    ctx.lineWidth = Math.max(1.5, W / 450);
    ctx.strokeStyle = quality && quality.ok ? 'rgba(34, 197, 94, 0.9)' : 'rgba(250, 204, 21, 0.95)';
    const path = (poly, close) => {
      ctx.beginPath();
      poly.forEach((i, k) => (k ? ctx.lineTo(P[i].x, P[i].y) : ctx.moveTo(P[i].x, P[i].y)));
      if (close) ctx.closePath();
      ctx.stroke();
    };
    DRAW.eyes.forEach((p) => path(p, true));
    DRAW.brows.forEach((p) => path(p, false));
    DRAW.lips.forEach((p) => path(p, false));
  }

  /** Resolves true once the face has been in good position for ~0.6 s (or false after maxMs). */
  async waitForQuality(maxMs = 6000) {
    const start = performance.now();
    let goodSince = null;
    while (performance.now() - start < maxMs) {
      if (this.aborted) return false;
      const q = this.latest && this.latest.quality;
      if (q && q.ok) {
        goodSince = goodSince || performance.now();
        if (performance.now() - goodSince > 600) return true;
      } else goodSince = null;
      await sleep(100);
    }
    return false;
  }

  captureStep(step) {
    return new Promise((resolve) => {
      this.capture = {
        step: step.id,
        start: performance.now(),
        settleMs: step.settleMs,
        frames: [],
        series: [],
        count: 0,
        pixels: { sclera: ['baseline', 'gentle', 'tight'].includes(step.id), brows: step.id === 'baseline' },
      };
      setTimeout(() => {
        const c = this.capture;
        this.capture = null;
        resolve(c);
      }, step.durationMs);
    });
  }

  /**
   * Runs the 5 steps. hooks:
   *  progress(i, n), instruction(stepId, phase), countdown(n|null), say(key) -> Promise,
   *  beep(), message(key) -> Promise, askEyesClosed() -> Promise<'tried'|'redo'>
   * Returns { baseline, gentle, tight, brows, smile } (failed steps are null).
   */
  async run(hooks) {
    this.aborted = false;
    const results = {};
    let baseline = null;
    for (let i = 0; i < STEPS.length; i++) {
      const step = STEPS[i];
      hooks.progress(i, STEPS.length);
      let summary = null;
      let tries = 0;
      for (;;) {
        if (this.aborted) throw new Error('aborted');
        hooks.instruction(step.id, 'prepare');
        await hooks.say(`step_${step.id}_say`);
        await this.waitForQuality(6000);
        if (!step.eyesClosed) {
          for (let c = 3; c >= 1; c--) {
            if (this.aborted) throw new Error('aborted');
            hooks.countdown(c);
            await sleep(700);
          }
          hooks.countdown(null);
        }
        hooks.instruction(step.id, 'capture');
        const cap = await this.captureStep(step);
        if (this.aborted) throw new Error('aborted');
        if (step.eyesClosed) {
          hooks.beep();
          hooks.say('open_eyes_say');
        }
        summary = summarizeStep(step.id, cap.frames, cap.series, step.durationMs);
        const check = validateStep(step.id, summary, baseline, MIN_VALID_FRAMES);
        if (check.ok) break;
        if (check.reason === 'eyesOpen') {
          const ans = await hooks.askEyesClosed();
          if (ans === 'tried') {
            summary.operatorConfirmedTried = true;
            break;
          }
        } else {
          await hooks.message(`retry_${check.reason}`);
        }
        tries++;
        if (tries > MAX_STEP_RETRIES) {
          // A weak smile/brow raise is still kept (its asymmetry is ignored later);
          // anything else that never worked is dropped.
          if (check.reason !== 'smileEffort' && check.reason !== 'browEffort') summary = null;
          await hooks.message('step_failed');
          break;
        }
      }
      results[step.id] = summary;
      if (step.id === 'baseline') {
        baseline = summary;
        if (!baseline) return results; // nothing else can be measured without a baseline
      }
    }
    hooks.progress(STEPS.length, STEPS.length);
    return results;
  }
}
