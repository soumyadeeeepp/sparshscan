// On-device learning engine.
//
// How it learns:
//  1. Every scan is stored as NUMBERS only (no images).
//  2. When a scan gets a CONFIRMED result (doctor-confirmed leprosy, healthy,
//     or another face condition), the model is retrained from scratch on all
//     confirmed scans. Unconfirmed scans are never used for training, so the
//     app cannot "learn its own mistakes".
//  3. Two things are learned:
//     a) Sign thresholds (e.g. how much eye gap is abnormal). They start at the
//        values in config.js and move towards what the data says, slowly at
//        first (shrinkage), faster as confirmed scans add up.
//     b) A logistic-regression model over all face measurements + answers.
//        It starts at the expert rule weights (prior) and is pulled towards
//        them, so a handful of scans cannot make it do something extreme.
//  4. Accuracy is measured honestly with leave-one-out testing: each confirmed
//     scan is predicted by a model that was trained WITHOUT it.

import { DEFAULT_THRESHOLDS, RULE_POINTS, LEARNING, APP_VERSION } from './config.js';
import { percentile } from './metrics.js';
import { detectSigns, ruleScore, levelFromProbability, maxLevel } from './scoring.js';

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const clone = (o) => JSON.parse(JSON.stringify(o));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round = (v, d = 4) => (finite(v) ? Math.round(v * 10 ** d) / 10 ** d : v);
const sigmoid = (z) => 1 / (1 + Math.exp(-z));

export const TRAIN_STATUSES = ['leprosy', 'healthy', 'other'];

export const FACE_FEATURES = [
  'closeGentleWorst',
  'closeGentleAsym',
  'scleraWorst',
  'blinkScoreMin',
  'closeTightWorst',
  'smileAsym',
  'browAsym',
  'browOIMin',
];
export const ANSWER_FEATURES = [
  'q_patchNoSensation',
  'q_patchReduced',
  'q_numbness',
  'q_weakness',
  'q_painlessWounds',
  'q_nerveThick',
  'q_nodules',
  'q_nasal',
  'q_eyeSymptoms',
  'q_contact',
];
export const MODEL_FEATURES = [...FACE_FEATURES, ...ANSWER_FEATURES];

const FACE_PRIOR_W = {
  closeGentleWorst: 0.5,
  closeGentleAsym: 0.4,
  scleraWorst: 0, // unreliable on real skin (MEEI); learned only from confirmed data
  blinkScoreMin: 0.3,
  closeTightWorst: 0.3,
  smileAsym: 0.5,
  browAsym: 0.4,
  browOIMin: 0, // unreliable on real skin (MEEI); learned only from confirmed data
};
const ANSWER_POINTS = {
  q_patchNoSensation: 6, // cardinal sign
  q_patchReduced: RULE_POINTS.patchReducedSensation,
  q_numbness: RULE_POINTS.numbness,
  q_weakness: RULE_POINTS.weakness,
  q_painlessWounds: RULE_POINTS.painlessWounds,
  q_nerveThick: RULE_POINTS.nerveThick,
  q_nodules: RULE_POINTS.nodules,
  q_nasal: RULE_POINTS.nasal,
  q_eyeSymptoms: RULE_POINTS.eyeSymptoms,
  q_contact: RULE_POINTS.contact,
};

export function expertWeights() {
  return MODEL_FEATURES.map((f) => (f in FACE_PRIOR_W ? FACE_PRIOR_W[f] : ANSWER_POINTS[f] * LEARNING.pointsToLogOdds));
}

export function defaultModel() {
  const w = expertWeights();
  return {
    format: 'sparshscan-model',
    version: 1,
    appVersion: APP_VERSION,
    createdAt: null,
    source: 'default',
    thresholds: clone(DEFAULT_THRESHOLDS),
    norm: clone(DEFAULT_THRESHOLDS), // fixed scaling for the regression inputs
    lr: { features: MODEL_FEATURES.slice(), weights: w.slice(), bias: LEARNING.baseLogOdds },
    trainedOn: { labelled: 0, pos: 0, neg: 0, priorLabelled: 0 },
    active: false,
    evaluation: null,
  };
}

export function isValidModel(m) {
  try {
    return (
      m &&
      m.format === 'sparshscan-model' &&
      m.version === 1 &&
      Object.keys(DEFAULT_THRESHOLDS).every((k) => m.thresholds[k] && finite(m.thresholds[k].value)) &&
      Array.isArray(m.lr.features) &&
      m.lr.features.join(',') === MODEL_FEATURES.join(',') &&
      m.lr.weights.length === MODEL_FEATURES.length &&
      m.lr.weights.every(finite) &&
      finite(m.lr.bias)
    );
  } catch {
    return false;
  }
}

export function totalLabelled(model) {
  return (model.trainedOn?.labelled || 0) + (model.trainedOn?.priorLabelled || 0);
}

// ---------- inputs ----------
export function answerVector(a = {}) {
  const patch = a.patch === 'yes' || a.patch === 'unsure';
  const yes = (k) => (a[k] === 'yes' ? 1 : 0);
  return {
    q_patchNoSensation: patch && a.patchSensation === 'none' ? 1 : 0,
    q_patchReduced: patch && a.patchSensation === 'reduced' ? 1 : 0,
    q_numbness: yes('numbness'),
    q_weakness: yes('weakness'),
    q_painlessWounds: yes('painlessWounds'),
    q_nerveThick: yes('nerveThick'),
    q_nodules: yes('nodules'),
    q_nasal: yes('nasal'),
    q_eyeSymptoms: yes('eyeSymptoms'),
    q_contact: yes('contact'),
  };
}

/** Face features are scaled so that 0 = at the starting threshold, +1 = one "scale" more abnormal. Missing = 0 (no evidence). */
export function featureVector(record, norm) {
  const f = record.features || {};
  const av = answerVector(record.answers || {});
  return MODEL_FEATURES.map((name) => {
    if (name in av) return av[name];
    if (name === 'browOIMin' && (record.answers?.eyebrowShaping === 'yes' || f.browRefOk === false)) return 0;
    const th = norm[name];
    const v = f[name];
    if (!th || !finite(v)) return 0;
    const z = (v - th.value) / th.scale;
    return clamp(th.dir === 'below' ? -z : z, -3, 3);
  });
}

export function predictProbability(model, record) {
  const x = featureVector(record, model.norm);
  let z = model.lr.bias;
  for (let j = 0; j < x.length; j++) z += model.lr.weights[j] * x[j];
  return sigmoid(z);
}

// ---------- training ----------
/** MAP logistic regression with a Gaussian prior centred on `prior` weights. */
export function fitLogistic(X, y, prior, opts = LEARNING) {
  const n = X.length;
  let w = prior.weights.slice();
  let b = prior.bias;
  if (!n) return { weights: w, bias: b };
  const d = w.length;
  const lam = opts.priorStrength;
  const lr = opts.learningRate;
  const iters = opts.iterations;
  for (let it = 0; it < iters; it++) {
    const gw = new Array(d).fill(0);
    let gb = 0;
    for (let i = 0; i < n; i++) {
      let z = b;
      const xi = X[i];
      for (let j = 0; j < d; j++) z += w[j] * xi[j];
      const e = sigmoid(z) - y[i];
      for (let j = 0; j < d; j++) gw[j] += e * xi[j];
      gb += e;
    }
    for (let j = 0; j < d; j++) w[j] -= (lr * (gw[j] + lam * (w[j] - prior.weights[j]))) / n;
    b -= (lr * (gb + lam * (b - prior.bias))) / n;
  }
  return { weights: w.map((v) => round(v, 5)), bias: round(b, 5) };
}

/** Threshold with the best sensitivity + specificity (ties -> more sensitive). */
export function youdenThreshold(pos, neg, dir) {
  const vals = [...new Set([...pos, ...neg])].sort((a, b) => a - b);
  const cands = [];
  for (let i = 0; i < vals.length - 1; i++) cands.push((vals[i] + vals[i + 1]) / 2);
  if (!cands.length) return null;
  const abn = (v, c) => (dir === 'above' ? v > c : v < c);
  let best = null;
  for (const c of cands) {
    const sens = pos.filter((v) => abn(v, c)).length / pos.length;
    const spec = neg.filter((v) => !abn(v, c)).length / neg.length;
    const J = sens + spec - 1;
    if (!best || J > best.J + 1e-12 || (Math.abs(J - best.J) <= 1e-12 && sens > best.sens)) best = { c, J, sens };
  }
  return best.c;
}

/** Which records count as positive / negative examples for a sign. */
export function signLabel(record, sign) {
  const L = record.label;
  if (!L) return null;
  const s = L.signs ? L.signs[sign] : null;
  if (s === true) return true;
  if (s === false) return false;
  if (L.status === 'healthy') return false; // healthy volunteers do not have the sign
  return null;
}

function usableForSign(record, sign) {
  if (sign === 'madarosis') {
    if (record.answers?.eyebrowShaping === 'yes') return false;
    if (record.features?.browRefOk === false) return false;
  }
  return true;
}

export function calibrateThresholds(records, priorThresholds, opts = LEARNING) {
  const out = {};
  for (const [k, th] of Object.entries(priorThresholds)) {
    const pos = [];
    const neg = [];
    for (const r of records) {
      const v = r.features ? r.features[k] : null;
      if (!finite(v) || !usableForSign(r, th.sign)) continue;
      const lab = signLabel(r, th.sign);
      if (lab === true) pos.push(v);
      else if (lab === false) neg.push(v);
    }
    let data = null;
    let nEff = 0;
    let method = null;
    if (pos.length >= 2 && neg.length >= 2) {
      data = youdenThreshold(pos, neg, th.dir);
      nEff = pos.length + neg.length;
      method = 'best-split';
    } else if (neg.length >= opts.minNegForPercentile) {
      data = percentile(neg, th.dir === 'above' ? opts.healthyPercentile : 1 - opts.healthyPercentile);
      nEff = neg.length;
      method = 'healthy-range';
    }
    const K = opts.thresholdShrinkK;
    const value = data === null ? th.value : (nEff * data + K * th.value) / (nEff + K);
    out[k] = {
      value: round(value, 4),
      dir: th.dir,
      scale: th.scale,
      sign: th.sign,
      learned: data === null ? null : { method, nPos: pos.length, nNeg: neg.length, dataValue: round(data, 4), start: round(th.value, 4) },
    };
  }
  return out;
}

export function labelledRecords(records) {
  return records.filter((r) => r.label && TRAIN_STATUSES.includes(r.label.status));
}

/**
 * Train a model on all confirmed scans, starting from `prior`
 * (the model bundled with the app, or the expert defaults).
 */
export function trainModel(records, prior = defaultModel(), opts = LEARNING) {
  const withLabels = records.filter((r) => r.label);
  const lab = labelledRecords(records);
  const thresholds = calibrateThresholds(withLabels, prior.thresholds, opts);
  const X = lab.map((r) => featureVector(r, prior.norm));
  const y = lab.map((r) => (r.label.status === 'leprosy' ? 1 : 0));
  const fit = fitLogistic(X, y, { weights: prior.lr.weights, bias: prior.lr.bias }, opts);
  const pos = y.reduce((s, v) => s + v, 0);
  const neg = y.length - pos;
  const priorN = totalLabelled(prior);
  const enough = lab.length >= opts.minLabelledForModel && pos >= opts.minPerClassForModel && neg >= opts.minPerClassForModel;
  return {
    format: 'sparshscan-model',
    version: 1,
    appVersion: APP_VERSION,
    createdAt: new Date().toISOString(),
    source: lab.length ? 'trained' : prior.source,
    thresholds,
    norm: clone(prior.norm),
    lr: { features: MODEL_FEATURES.slice(), weights: fit.weights, bias: fit.bias },
    trainedOn: { labelled: lab.length, pos, neg, priorLabelled: priorN },
    active: !!(prior.active || enough),
    evaluation: null,
  };
}

/** Full assessment of one scan with a given model. */
export function assess(model, record) {
  const f = record.features || {};
  const a = record.answers || {};
  const signs = record.faceScanned ? detectSigns(f, model.thresholds, a) : null;
  const rules = ruleScore(signs, a, RULE_POINTS, !!record.faceScanned);
  let prob = null;
  let lrLevel = null;
  if (model.active) {
    prob = predictProbability(model, record);
    lrLevel = levelFromProbability(prob, LEARNING.referProbability);
  }
  // Safety: the learned model can raise the level, never lower it below the rules.
  const level = lrLevel ? maxLevel(rules.level, lrLevel) : rules.level;
  return { signs, rules, prob, lrLevel, level, refer: level !== 'low' };
}

// ---------- honest evaluation ----------
const rate = (a, b) => (a + b ? round(a / (a + b), 3) : null);

export function evaluate(records, prior = defaultModel(), opts = LEARNING) {
  const lab = labelledRecords(records);
  const signNames = ['lagophthalmos', 'facialWeakness', 'madarosis'];
  const pos = lab.filter((r) => r.label.status === 'leprosy').length;
  const res = { n: lab.length, pos, neg: lab.length - pos, method: null, insufficient: false };
  if (lab.length < 4 || pos < 1 || lab.length - pos < 1) {
    res.insufficient = true;
    return res;
  }
  const folds = lab.length <= 60 ? lab.length : 10;
  res.method = folds === lab.length ? 'leave-one-out' : '10-fold';
  const fastOpts = { ...opts, iterations: Math.min(opts.iterations, 400) };
  const c = { tp: 0, fn: 0, tn: 0, fp: 0 };
  const sc = Object.fromEntries(signNames.map((s) => [s, { tp: 0, fn: 0, tn: 0, fp: 0 }]));
  for (let k = 0; k < folds; k++) {
    const test = lab.filter((_, i) => i % folds === k);
    const testIds = new Set(test.map((r) => r.id));
    const train = records.filter((r) => !testIds.has(r.id));
    const m = trainModel(train, prior, fastOpts);
    for (const r of test) {
      const out = assess(m, r);
      const yes = r.label.status === 'leprosy';
      if (yes && out.refer) c.tp++;
      else if (yes) c.fn++;
      else if (out.refer) c.fp++;
      else c.tn++;
      if (out.signs) {
        for (const s of signNames) {
          const truth = usableForSign(r, s) ? signLabel(r, s) : null;
          const det = out.signs[s];
          if (truth === null || !det.measured) continue;
          const cs = sc[s];
          if (truth && det.flag) cs.tp++;
          else if (truth) cs.fn++;
          else if (det.flag) cs.fp++;
          else cs.tn++;
        }
      }
    }
  }
  Object.assign(res, c, {
    sensitivity: rate(c.tp, c.fn),
    specificity: rate(c.tn, c.fp),
    accuracy: rate(c.tp + c.tn, c.fn + c.fp),
    perSign: Object.fromEntries(
      signNames.map((s) => {
        const v = sc[s];
        return [s, { ...v, n: v.tp + v.fn + v.tn + v.fp, sensitivity: rate(v.tp, v.fn), specificity: rate(v.tn, v.fp) }];
      }),
    ),
  });
  return res;
}

/** Retrain + evaluate. This is what the app calls after every saved scan. */
export function retrain(records, prior = defaultModel(), opts = LEARNING) {
  const model = trainModel(records, prior, opts);
  model.evaluation = evaluate(records, prior, opts);
  return model;
}
