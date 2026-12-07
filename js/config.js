// SparshScan configuration.
// Every number here is a STARTING value. The learning engine (learner.js)
// recalibrates the thresholds from confirmed scans, so you normally do not
// edit these by hand. They are kept here so the starting point is visible.

export const APP_VERSION = '1.0.0';

export const MEDIAPIPE = {
  // Vendored copy (works offline, no third-party requests at runtime).
  bundle: './vendor/mediapipe/vision_bundle.js',
  wasmBase: './vendor/mediapipe/wasm',
  model: './models/face_landmarker.task',
  // Same model as base64 text, for hosts that do not serve .task files (Claude artifacts).
  modelB64: './models/face_landmarker.task.b64.txt',
  // Fallbacks if the vendored files are missing.
  cdnBundle: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/vision_bundle.mjs',
  cdnWasmBase: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm',
  cdnModel:
    'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
};

export const QUALITY = {
  minIodFrac: 0.12,   // eye-to-eye distance must be >= 12% of frame width (not too far)
  maxIodFrac: 0.65,   // ... and <= 65% (not too close)
  maxRollDeg: 10,     // head tilt
  maxYaw: 0.12,       // head turned left/right
  minLum: 55,         // too dark
  maxLum: 230,        // overexposed
  minLightBalance: 0.6, // darker cheek / brighter cheek
};

// Scan protocol. Durations in milliseconds.
export const STEPS = [
  { id: 'baseline', durationMs: 10000, settleMs: 800, eyesClosed: false },
  { id: 'gentle', durationMs: 4000, settleMs: 1300, eyesClosed: true },
  { id: 'tight', durationMs: 3000, settleMs: 1000, eyesClosed: true },
  { id: 'brows', durationMs: 3000, settleMs: 1000, eyesClosed: false },
  { id: 'smile', durationMs: 3000, settleMs: 1000, eyesClosed: false },
];
export const MIN_VALID_FRAMES = 8;
export const MAX_STEP_RETRIES = 2;

// Average human iris diameter (mm). Used to convert pixels to millimetres.
export const IRIS_DIAMETER_MM = 11.7;

// Effort checks: if the person barely moved, ask them to repeat.
export const EFFORT = {
  minSmileExcursion: 0.035, // in units of eye-to-eye distance
  minBrowExcursion: 0.012,
  bothEyesOpenRatio: 0.8,    // if BOTH eyes stay this open on "close", ask the operator
};

// Feature thresholds used by the detectors.
// dir 'above' = a value ABOVE the threshold is abnormal; 'below' = BELOW is abnormal.
// `scale` is used to normalise the feature for the learned model.
export const DEFAULT_THRESHOLDS = {
  closeGentleWorst: { value: 0.55, dir: 'above', scale: 0.15, sign: 'lagophthalmos' },
  closeGentleAsym: { value: 0.22, dir: 'above', scale: 0.1, sign: 'lagophthalmos' },
  // White of the eye still visible with eyes closed. In tests with MediaPipe, a
  // clearly visible gap gave ~0.16 while normal closure gave ~0.0.
  scleraWorst: { value: 0.08, dir: 'above', scale: 0.08, sign: 'lagophthalmos' },
  blinkScoreMin: { value: 0.35, dir: 'below', scale: 0.15, sign: 'lagophthalmos' },
  closeTightWorst: { value: 0.45, dir: 'above', scale: 0.15, sign: 'lagophthalmos' },
  smileAsym: { value: 0.35, dir: 'above', scale: 0.15, sign: 'facialWeakness' },
  browAsym: { value: 0.45, dir: 'above', scale: 0.15, sign: 'facialWeakness' },
  browOIMin: { value: 0.45, dir: 'below', scale: 0.2, sign: 'madarosis' },
};

// Expert rule points (used directly by scoring.js and as the PRIOR for the learned model).
export const RULE_POINTS = {
  lagophthalmos: 3,
  facialWeakness: 3,
  madarosisBoth: 3,
  madarosisOne: 2,
  patchReducedSensation: 3,
  numbness: 2,
  weakness: 2,
  painlessWounds: 2,
  nerveThick: 3,
  nodules: 2,
  nasal: 1,
  eyeSymptoms: 1,
  contact: 1,
};
export const LEVELS = { mediumAt: 3, highAt: 6 };

// Learning engine settings.
export const LEARNING = {
  // How strongly the starting thresholds resist change. With k = 8, eight
  // confirmed scans move a threshold halfway towards what the data says.
  thresholdShrinkK: 8,
  minNegForPercentile: 5,  // need >= 5 healthy scans before using the healthy 95th percentile
  healthyPercentile: 0.95, // aim for ~5% false alarms per sign among healthy people
  // Learned model (logistic regression with an expert prior).
  priorStrength: 1.0,      // L2 pull towards the expert weights
  iterations: 800,
  learningRate: 0.15,
  pointsToLogOdds: 0.55,   // 1 rule point ~ 0.55 log-odds
  baseLogOdds: -3.0,       // low starting suspicion in screening
  referProbability: 0.35,  // learned probability at or above this = "refer"
  minLabelledForModel: 10, // learned model is only shown after this many confirmed scans
  minPerClassForModel: 3,
};
