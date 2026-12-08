// Loads MediaPipe Face Landmarker (vendored copy first, CDN as fallback)
// and opens the camera.

import { MEDIAPIPE } from './config.js';

const abs = (p) => new URL(p, document.baseURI).href;

async function exists(url) {
  try {
    const r = await fetch(url, { method: 'HEAD', cache: 'no-store' });
    return r.ok;
  } catch {
    return false;
  }
}

const landmarkerPromises = {};

/** mode 'VIDEO' for the live camera, 'IMAGE' for photo mode. */
export function loadLandmarker(mode = 'VIDEO') {
  if (!landmarkerPromises[mode]) {
    landmarkerPromises[mode] = (async () => {
      let vision;
      try {
        vision = await import(abs(MEDIAPIPE.bundle));
      } catch {
        vision = await import(MEDIAPIPE.cdnBundle);
      }
      const { FaceLandmarker, FilesetResolver } = vision;
      const localWasm = await exists(abs(`${MEDIAPIPE.wasmBase}/vision_wasm_internal.wasm`));
      const fileset = await FilesetResolver.forVisionTasks(localWasm ? abs(MEDIAPIPE.wasmBase) : MEDIAPIPE.cdnWasmBase);
      let modelSource;
      if (await exists(abs(MEDIAPIPE.model))) modelSource = { modelAssetPath: abs(MEDIAPIPE.model) };
      else if (await exists(abs(MEDIAPIPE.modelB64))) {
        const b64 = (await (await fetch(abs(MEDIAPIPE.modelB64))).text()).trim();
        const bin = atob(b64);
        const buf = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
        modelSource = { modelAssetBuffer: buf };
      } else modelSource = { modelAssetPath: MEDIAPIPE.cdnModel };
      const options = (delegate) => ({
        // a fresh copy each time: the buffer may be transferred to the WASM side
        baseOptions: { ...(modelSource.modelAssetBuffer ? { modelAssetBuffer: modelSource.modelAssetBuffer.slice() } : modelSource), delegate },
        runningMode: mode,
        numFaces: 1,
        outputFaceBlendshapes: true,
        minFaceDetectionConfidence: 0.5,
        minFacePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      try {
        return await FaceLandmarker.createFromOptions(fileset, options('GPU'));
      } catch {
        return await FaceLandmarker.createFromOptions(fileset, options('CPU'));
      }
    })().catch((e) => {
      delete landmarkerPromises[mode]; // allow a retry
      throw e;
    });
  }
  return landmarkerPromises[mode];
}

export async function startCamera(video, facing = 'user') {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('no-camera-api');
  // 640x480 is plenty for the face model and keeps phones fast. Phones held
  // upright get a portrait stream; laptops a landscape one. If a camera cannot
  // meet these wishes, fall back to whatever it offers.
  const portrait = typeof window !== 'undefined' && window.innerHeight > window.innerWidth;
  const ideal = portrait ? { width: { ideal: 480 }, height: { ideal: 640 } } : { width: { ideal: 640 }, height: { ideal: 480 } };
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, ...ideal, frameRate: { ideal: 30 } }, audio: false });
  } catch (e) {
    if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) throw e;
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing }, audio: false });
  }
  video.srcObject = stream;
  video.muted = true;
  video.setAttribute('playsinline', '');
  await video.play();
  return stream;
}

export function stopCamera(stream) {
  if (stream) stream.getTracks().forEach((t) => t.stop());
}
