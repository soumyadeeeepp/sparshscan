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

let landmarkerPromise = null;

export function loadLandmarker() {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      let vision;
      try {
        vision = await import(abs(MEDIAPIPE.bundle));
      } catch {
        vision = await import(MEDIAPIPE.cdnBundle);
      }
      const { FaceLandmarker, FilesetResolver } = vision;
      const localWasm = await exists(abs(`${MEDIAPIPE.wasmBase}/vision_wasm_internal.wasm`));
      const fileset = await FilesetResolver.forVisionTasks(localWasm ? abs(MEDIAPIPE.wasmBase) : MEDIAPIPE.cdnWasmBase);
      const modelPath = (await exists(abs(MEDIAPIPE.model))) ? abs(MEDIAPIPE.model) : MEDIAPIPE.cdnModel;
      const options = (delegate) => ({
        baseOptions: { modelAssetPath: modelPath, delegate },
        runningMode: 'VIDEO',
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
      landmarkerPromise = null; // allow a retry
      throw e;
    });
  }
  return landmarkerPromise;
}

export async function startCamera(video, facing = 'user') {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('no-camera-api');
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } },
    audio: false,
  });
  video.srcObject = stream;
  video.muted = true;
  video.setAttribute('playsinline', '');
  await video.play();
  return stream;
}

export function stopCamera(stream) {
  if (stream) stream.getTracks().forEach((t) => t.stop());
}
