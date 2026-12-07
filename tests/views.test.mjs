import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { labCases, PERSONAS, learnAdd, renderLearn, simHealthy, simPatient, followPlan } from '../js/views.js';
import { computeFeatures } from '../js/features.js';
import { assess, defaultModel } from '../js/learner.js';
import { referralPlan } from '../js/scoring.js';
import { buildRecord } from '../js/record.js';

const PRE = JSON.parse(readFileSync(new URL('../demo/precomputed.json', import.meta.url), 'utf8'));
const SET = { kavita: 'healthy', ramesh: 'lago', salma: 'palsy', bhola: 'madarosis' };

test('every Failure Lab check passes', async () => {
  const cases = labCases(PRE, { inArtifact: () => false, headOk: async () => true });
  assert.equal(cases.length, 12);
  for (const c of cases) {
    const r = await c.run();
    assert.ok(r.pass, `${c.id}: ${r.text}`);
  }
});

test('Failure Lab reports a model that is not stored with the app', async () => {
  const c = labCases(PRE, { headOk: async () => false }).find((x) => x.id === 'offline');
  assert.equal((await c.run()).pass, false);
});

test('demo patients get the expected level from the real rules', () => {
  const expected = { kavita: 'low', ramesh: 'high', salma: 'medium', bhola: 'high' };
  const M = defaultModel();
  for (const p of PERSONAS) {
    const o = assess(M, { faceScanned: true, features: computeFeatures(PRE.summaries[SET[p.id]]), answers: p.answers });
    assert.equal(o.level, expected[p.id], p.id);
  }
});

test('referral plan: owner deadline by level', () => {
  const from = new Date('2026-12-07T10:00:00Z');
  assert.equal(referralPlan('low', {}, from).kind, 'none');
  const m = referralPlan('medium', { urgentEye: false }, from);
  assert.equal(m.kind, 'checkup');
  assert.equal(m.days, 14);
  assert.equal(m.due, '2026-12-21T10:00:00.000Z');
  const e = referralPlan('medium', { urgentEye: true }, from);
  assert.equal(e.kind, 'urgent');
  assert.equal(e.days, 3);
  assert.ok(e.eye);
  assert.equal(referralPlan('high', {}, from).days, 3);
});

test('saved record holds numbers and a follow-up, never images or names', () => {
  const M = defaultModel();
  const now = new Date('2026-12-07T10:00:00Z');
  const { record } = buildRecord(
    { id: 'x1', code: 'A-1', faceScanned: true, scanMode: 'photo', features: computeFeatures(PRE.summaries.lago), answers: { patch: 'yes', patchSensation: 'none' } },
    M,
    now,
  );
  assert.equal(record.result.level, 'high');
  assert.equal(record.followUp.status, 'open');
  assert.equal(record.followUp.due, '2026-12-10T10:00:00.000Z');
  assert.ok(!/data:image|base64|landmark/i.test(JSON.stringify(record)));
  assert.ok(!('name' in record));
  const low = buildRecord({ id: 'x2', faceScanned: false, answers: {} }, M, now).record;
  assert.equal(low.followUp, null);
  assert.equal(followPlan({ ...low, result: { level: 'high' } }).status, 'open');
});

test('Learning Lab: model activates from confirmed scans and ignores unconfirmed ones', () => {
  const root = { innerHTML: '' };
  learnAdd('reset');
  learnAdd('healthy');
  renderLearn(root);
  assert.match(root.innerHTML, /not active yet/);
  learnAdd('patients');
  learnAdd('unconfirmed');
  renderLearn(root);
  assert.match(root.innerHTML, /15 confirmed scans \(5 leprosy, 10 not leprosy\) · 5 unconfirmed \(ignored\)/);
  assert.match(root.innerHTML, /The learned model is active\./);
  assert.match(root.innerHTML, /<polyline class="l-sens"/);
  learnAdd('reset');
});

test('simulated people look like their group', () => {
  let s = 1;
  const r = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  const M = defaultModel();
  const h = Array.from({ length: 40 }, () => assess(M, simHealthy(r)).level);
  const p = Array.from({ length: 40 }, () => assess(M, simPatient(r)).level);
  assert.ok(h.filter((l) => l === 'low').length >= 30, `healthy low: ${h.filter((l) => l === 'low').length}`);
  assert.ok(p.filter((l) => l !== 'low').length >= 30, `patients flagged: ${p.filter((l) => l !== 'low').length}`);
});

test('every learned limit has a readable name in both languages', async () => {
  const { thresholdLabelKey } = await import('../js/views.js');
  const { DEFAULT_THRESHOLDS } = await import('../js/config.js');
  const { DICTS } = await import('../js/i18n.js');
  for (const k of Object.keys(DEFAULT_THRESHOLDS)) {
    const key = thresholdLabelKey(k);
    assert.ok(key, `no label for ${k}`);
    assert.ok(DICTS.en[key] && DICTS.hi[key], `missing text for ${key}`);
  }
});
