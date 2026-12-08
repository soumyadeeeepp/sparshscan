// SparshScan configuration.
// Every number here is a STARTING value. The learning engine (learner.js)
// recalibrates the thresholds from confirmed scans, so you normally do not
// edit these by hand. They are kept here so the starting point is visible.

export const APP_VERSION = '1.1.0';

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

// Geometry limits decide whether a frame is used at all. Light limits only
// switch off the pixel checks (white of the eye, eyebrow density): eye closure,
// smile and eyebrow movement are measured from landmarks and stay reliable in
// dim or uneven light, and on darker skin. Real phone and laptop tests showed
// that blocking whole frames for light made the scan ask to retry again and again.
export const QUALITY = {
  minIodFrac: 0.12,   // eye-to-eye distance must be >= 12% of the shorter frame side (not too far)
  maxIodFrac: 0.85,   // ... and <= 85% (not too close)
  maxRollDeg: 15,     // head tilt (movements are measured in a face-aligned frame)
  maxYaw: 0.15,       // head turned left/right
  hardMinLum: 22,     // below this the face model itself becomes unreliable
  minLum: 55,         // darker than this: pixel checks are skipped
  maxLum: 235,        // brighter than this: pixel checks are skipped
  minLightBalance: 0.6, // darker cheek / brighter cheek; below this pixel checks are skipped
};

// Scan protocol. Durations in milliseconds.
export const STEPS = [
  { id: 'baseline', durationMs: 10000, settleMs: 800, eyesClosed: false },
  { id: 'gentle', durationMs: 4000, settleMs: 1300, eyesClosed: true },
  { id: 'tight', durationMs: 3000, settleMs: 1000, eyesClosed: true },
  { id: 'brows', durationMs: 3000, settleMs: 1000, eyesClosed: false },
  { id: 'smile', durationMs: 3000, settleMs: 1000, eyesClosed: false },
];
export const MIN_VALID_FRAMES = 5;
export const MAX_STEP_RETRIES = 1;
// If a slow phone has not collected enough good frames when a step ends,
// keep capturing for up to this long before asking to retry.
export const STEP_EXTEND_MS = 3000;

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
//
// v1.1: tuned on 60 real people from the MEEI Facial Palsy Photo and Video
// Standard Set (10 healthy, 50 facial palsy), measured with this app's own code
// (tools/meei_eval.mjs). Eye closure was graded by eye on every photo.
//   closeGentleAsym: closed eyes 0.00-0.12, eyes with a visible gap 0.06-0.58 (14 of 15 >= 0.17)
//   closeGentleWorst: closed eyes up to 0.34, healthy up to 0.16
//   blinkScoreMin: closed eyes 0.41-0.80
//   smile / brow asymmetry: healthy up to ~0.18, with one healthy outlier each near 0.58
// The two pixel readings below did NOT separate healthy from abnormal on real
// skin, so they are kept for the record but no longer raise a flag on their own:
//   scleraWorst (closed eyelids read up to 1.78), browOIMin (healthy 0.00-0.72).
export const DEFAULT_THRESHOLDS = {
  closeGentleWorst: { value: 0.35, dir: 'above', scale: 0.15, sign: 'lagophthalmos' },
  closeGentleAsym: { value: 0.15, dir: 'above', scale: 0.1, sign: 'lagophthalmos' },
  scleraWorst: { value: 2.0, dir: 'above', scale: 0.5, sign: 'lagophthalmos' },
  blinkScoreMin: { value: 0.4, dir: 'below', scale: 0.15, sign: 'lagophthalmos' },
  closeTightWorst: { value: 0.45, dir: 'above', scale: 0.15, sign: 'lagophthalmos' },
  smileAsym: { value: 0.25, dir: 'above', scale: 0.15, sign: 'facialWeakness' },
  browAsym: { value: 0.25, dir: 'above', scale: 0.15, sign: 'facialWeakness' },
  browOIMin: { value: 0.45, dir: 'below', scale: 0.2, sign: 'madarosis' },
};

// Facial weakness needs the smile AND the eyebrow raise to be weaker on the same
// side (as in a facial nerve palsy), or one of them to be very uneven on its own.
export const WEAKNESS_ALONE = { smileAsym: 0.65, browAsym: 0.7 };
// The AI "eye closed" score only counts when the eye is also at least this open.
export const BLINK_NEEDS_OPEN = 0.2;

// Expert rule points (used directly by scoring.js and as the PRIOR for the learned model).
export const RULE_POINTS = {
  lagophthalmos: 3,
  facialWeakness: 3,
  madarosisBoth: 3,
  madarosisOne: 2,
  madarosisReported: 3, // eyebrows thinned or fell out on their own (asked, not measured)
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
