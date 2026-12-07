import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultModel, trainModel, retrain, assess, calibrateThresholds, youdenThreshold, featureVector,
  isValidModel, MODEL_FEATURES, predictProbability, evaluate,
} from '../js/learner.js';
import { DEFAULT_THRESHOLDS, LEARNING } from '../js/config.js';
import { Store, memoryStorage, recordsToCSV, newRecordId } from '../js/store.js';

// deterministic random numbers
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
const r = rng(42);
const gauss = () => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());

function healthy(i) {
  return {
    id: `h${i}`,
    createdAt: '2026-12-07',
    faceScanned: true,
    features: {
      closeGentleWorst: 0.3 + 0.05 * gauss(),
      closeGentleAsym: Math.abs(0.05 * gauss()),
      scleraWorst: Math.abs(0.02 * gauss()),
      blinkScoreMin: 0.75 + 0.05 * gauss(),
      closeTightWorst: 0.2 + 0.03 * gauss(),
      smileAsym: Math.abs(0.1 * gauss()),
      browAsym: Math.abs(0.12 * gauss()),
      browOIMin: 0.8 + 0.1 * gauss(),
      browRefOk: true,
    },
    answers: { patch: 'no', numbness: 'no' },
    label: { status: 'healthy', signs: {} },
  };
}
function patient(i, lago = true) {
  return {
    id: `p${i}`,
    createdAt: '2026-12-07',
    faceScanned: true,
    features: {
      closeGentleWorst: lago ? 0.7 + 0.08 * gauss() : 0.32,
      closeGentleAsym: lago ? 0.35 + 0.05 * gauss() : 0.04,
      scleraWorst: lago ? 0.3 + 0.08 * gauss() : 0.01,
      blinkScoreMin: lago ? 0.3 + 0.05 * gauss() : 0.75,
      closeTightWorst: 0.25,
      smileAsym: 0.2,
      browAsym: 0.2,
      browOIMin: 0.4 + 0.1 * gauss(),
      browRefOk: true,
    },
    answers: { patch: 'yes', patchSensation: i % 2 ? 'reduced' : 'normal', numbness: i % 3 ? 'yes' : 'no' },
    label: { status: 'leprosy', signs: { lagophthalmos: lago } },
  };
}

test('default model is valid and matches config', () => {
  const m = defaultModel();
  assert.ok(isValidModel(m));
  assert.equal(m.active, false);
  assert.equal(m.thresholds.closeGentleWorst.value, DEFAULT_THRESHOLDS.closeGentleWorst.value);
  assert.equal(isValidModel({ ...m, lr: { ...m.lr, weights: [1] } }), false);
});

test('feature vector: 0 at threshold, missing = no evidence', () => {
  const m = defaultModel();
  const at = Object.fromEntries(Object.entries(DEFAULT_THRESHOLDS).map(([k, t]) => [k, t.value]));
  const x = featureVector({ features: at, answers: {} }, m.norm);
  assert.ok(x.every((v) => Math.abs(v) < 1e-9));
  assert.equal(x.length, MODEL_FEATURES.length);
  const below = featureVector({ features: { browOIMin: 0.05 }, answers: {} }, m.norm);
  assert.ok(below[MODEL_FEATURES.indexOf('browOIMin')] > 0, 'low eyebrow ratio counts as abnormal');
  const shaped = featureVector({ features: { browOIMin: 0.05 }, answers: { eyebrowShaping: 'yes' } }, m.norm);
  assert.equal(shaped[MODEL_FEATURES.indexOf('browOIMin')], 0);
});

test('youden threshold separates two groups', () => {
  const c = youdenThreshold([0.7, 0.8, 0.9], [0.2, 0.3, 0.4], 'above');
  assert.ok(c > 0.4 && c < 0.7);
  const d = youdenThreshold([0.1, 0.2], [0.6, 0.8], 'below');
  assert.ok(d > 0.2 && d < 0.6);
});

test('thresholds: no data -> unchanged; healthy data -> moves gradually', () => {
  const t0 = calibrateThresholds([], DEFAULT_THRESHOLDS);
  assert.equal(t0.closeGentleWorst.value, DEFAULT_THRESHOLDS.closeGentleWorst.value);
  const few = calibrateThresholds([1, 2, 3].map(healthy), DEFAULT_THRESHOLDS);
  assert.equal(few.closeGentleWorst.learned, null, 'needs >= 5 healthy scans');
  const many = Array.from({ length: 40 }, (_, i) => healthy(i));
  const t = calibrateThresholds(many, DEFAULT_THRESHOLDS);
  const L = t.closeGentleWorst.learned;
  assert.equal(L.method, 'healthy-range');
  // learned value lies between the starting value and what the data says, closer to the data with 40 scans
  const S = DEFAULT_THRESHOLDS.closeGentleWorst.value;
  const v = t.closeGentleWorst.value;
  assert.ok(v >= Math.min(S, L.dataValue) && v <= Math.max(S, L.dataValue));
  assert.ok(Math.abs(v - L.dataValue) < Math.abs(S - v));
});

test('thresholds use best split when patients with the sign exist', () => {
  const recs = [...Array.from({ length: 15 }, (_, i) => healthy(i)), ...Array.from({ length: 8 }, (_, i) => patient(i))];
  const t = calibrateThresholds(recs, DEFAULT_THRESHOLDS);
  assert.equal(t.closeGentleWorst.learned.method, 'best-split');
  assert.ok(t.closeGentleWorst.learned.dataValue > 0.4 && t.closeGentleWorst.learned.dataValue < 0.65);
});

test('model only activates with enough confirmed scans of both kinds', () => {
  const m1 = trainModel([healthy(1), healthy(2), patient(1)]);
  assert.equal(m1.active, false);
  const recs = [...Array.from({ length: 12 }, (_, i) => healthy(i)), ...Array.from({ length: 6 }, (_, i) => patient(i))];
  const m2 = trainModel(recs);
  assert.equal(m2.active, true);
  assert.ok(isValidModel(m2));
  assert.equal(m2.trainedOn.labelled, 18);
  // learned model separates them
  const pP = predictProbability(m2, patient(99));
  const pH = predictProbability(m2, healthy(99));
  assert.ok(pP > pH + 0.3, `patient ${pP} healthy ${pH}`);
});

test('unconfirmed scans are never used for training', () => {
  const recs = [...Array.from({ length: 12 }, (_, i) => healthy(i)), ...Array.from({ length: 6 }, (_, i) => patient(i))];
  const a = trainModel(recs);
  const junk = Array.from({ length: 30 }, (_, i) => ({ ...patient(100 + i), id: `u${i}`, label: null }));
  const unknownStatus = Array.from({ length: 5 }, (_, i) => ({ ...healthy(200 + i), id: `k${i}`, label: { status: 'unknown', signs: {} } }));
  const b = trainModel([...recs, ...junk, ...unknownStatus]);
  assert.deepEqual(a.lr.weights, b.lr.weights);
  assert.equal(b.trainedOn.labelled, 18);
});

test('prior keeps a tiny dataset from doing something extreme', () => {
  const m = trainModel([healthy(1), { ...healthy(2), answers: { numbness: 'yes' } }]);
  const iNumb = MODEL_FEATURES.indexOf('q_numbness');
  const prior = defaultModel().lr.weights[iNumb];
  assert.ok(m.lr.weights[iNumb] > prior * 0.5, 'one healthy person with numbness does not erase the numbness weight');
});

test('learned model never lowers the expert rule level', () => {
  const recs = [...Array.from({ length: 12 }, (_, i) => healthy(i)), ...Array.from({ length: 6 }, (_, i) => patient(i))];
  const m = trainModel(recs);
  const cardinal = { id: 'x', faceScanned: false, features: {}, answers: { patch: 'yes', patchSensation: 'none' } };
  assert.equal(assess(m, cardinal).level, 'high');
});

test('leave-one-out evaluation reports honest accuracy', () => {
  const recs = [...Array.from({ length: 20 }, (_, i) => healthy(i)), ...Array.from({ length: 10 }, (_, i) => patient(i))];
  const ev = evaluate(recs);
  assert.equal(ev.method, 'leave-one-out');
  assert.equal(ev.n, 30);
  assert.equal(ev.tp + ev.fn, 10);
  assert.equal(ev.tn + ev.fp, 20);
  assert.ok(ev.sensitivity >= 0.8, `sens ${ev.sensitivity}`);
  assert.ok(ev.specificity >= 0.8, `spec ${ev.specificity}`);
  assert.ok(ev.perSign.lagophthalmos.n > 0);
  assert.equal(evaluate([healthy(1)]).insufficient, true);
  const m = retrain(recs);
  assert.ok(m.evaluation && m.evaluation.n === 30);
});

test('store: add, label later, export/import merge, CSV', () => {
  const s = new Store(memoryStorage());
  const id = newRecordId();
  s.addRecord({ id, createdAt: '2026-12-07T10:00:00Z', features: { closeGentleWorst: 0.3 }, answers: { patch: 'no' }, label: null });
  assert.equal(s.records().length, 1);
  s.updateRecord(id, { label: { status: 'healthy', signs: {} } });
  assert.equal(s.getRecord(id).label.status, 'healthy');
  const exp = s.exportData();
  const s2 = new Store(memoryStorage());
  assert.deepEqual(s2.importData(exp), { added: 1, updated: 0 });
  assert.deepEqual(s2.importData(exp), { added: 0, updated: 0 });
  assert.throws(() => s2.importData({ foo: 1 }));
  const csv = recordsToCSV(s.records());
  assert.ok(csv.split('\n')[0].startsWith('id,createdAt,code'));
  assert.ok(csv.includes('healthy'));
  s.setSettings({ lang: 'hi' });
  assert.equal(s.settings().lang, 'hi');
  assert.equal(s.settings().voice, true);
});

test('learning config sanity', () => {
  assert.ok(LEARNING.referProbability > 0 && LEARNING.referProbability < 1);
});

test('bundled model/model.json is valid and not stale', async () => {
  const { readFileSync } = await import('node:fs');
  const m = JSON.parse(readFileSync(new URL('../model/model.json', import.meta.url), 'utf8'));
  assert.ok(isValidModel(m));
  if (!m.trainedOn.labelled && !m.trainedOn.priorLabelled) {
    for (const [k, th] of Object.entries(DEFAULT_THRESHOLDS)) {
      assert.equal(m.thresholds[k].value, th.value, `model/model.json is stale for ${k}: run node tools/train_model.mjs`);
    }
  }
});
