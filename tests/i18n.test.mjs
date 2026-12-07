import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DICTS, t, setLang } from '../js/i18n.js';
import { QUESTIONS, optionKey } from '../js/questions.js';
import { STEPS, DEFAULT_THRESHOLDS } from '../js/config.js';
import { ruleScore, detectSigns } from '../js/scoring.js';

test('English and Hindi have exactly the same keys, none empty', () => {
  const en = Object.keys(DICTS.en).sort();
  const hi = Object.keys(DICTS.hi).sort();
  assert.deepEqual(hi, en);
  for (const [lang, d] of Object.entries(DICTS)) {
    for (const [k, v] of Object.entries(d)) assert.ok(typeof v === 'string' && v.trim(), `${lang}.${k} empty`);
  }
});

test('placeholders match between languages', () => {
  const ph = (s) => (s.match(/\{\w+\}/g) || []).sort().join(',');
  for (const k of Object.keys(DICTS.en)) assert.equal(ph(DICTS.hi[k]), ph(DICTS.en[k]), k);
});

test('every literal t("key") in the code exists', () => {
  const dir = new URL('../js/', import.meta.url);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    for (const m of src.matchAll(/\bt\('([a-zA-Z0-9_]+)'/g)) assert.ok(m[1] in DICTS.en, `${f}: missing key ${m[1]}`);
    for (const m of src.matchAll(/\bsay\('([a-zA-Z0-9_]+)'/g)) assert.ok(m[1] in DICTS.en, `${f}: missing key ${m[1]}`);
  }
});

test('every dynamic key exists', () => {
  const keys = [];
  for (const q of QUESTIONS) {
    keys.push(`q_${q.id}`);
    for (const o of q.options) keys.push(optionKey(q, o));
  }
  for (const s of STEPS) keys.push(`step_${s.id}`, `step_${s.id}_say`, `photo_step_${s.id}`, `photo_short_${s.id}`);
  for (const l of ['low', 'medium', 'high']) keys.push(`level_${l}`, `level_${l}_text`, `lvl_${l}`);
  for (const s of ['leprosy', 'healthy', 'other', 'unknown']) keys.push(`lab_${s}`, `lab_short_${s}`);
  for (const s of ['lagophthalmos', 'facialWeakness', 'madarosis']) keys.push(`lab_sign_${s}`);
  for (const s of ['R', 'L', 'both', 'null']) keys.push(`side_${s}`);
  for (const r of ['notEnoughFrames', 'smileEffort', 'browEffort']) keys.push(`retry_${r}`);
  for (const q of ['noFace', 'tooFar', 'tooClose', 'tilt', 'turn', 'offFrame', 'dark', 'bright', 'uneven', 'good']) keys.push(`q_${q}`);
  for (const m of ['healthy-range', 'best-split']) keys.push(`method_${m.replace('-', '_')}`);
  for (const s of ['f', 'm', 'o', 'na']) keys.push(`sex_${s}`);
  for (const k of Object.keys(DEFAULT_THRESHOLDS)) assert.ok(k);
  // every finding key that scoring can produce
  const everything = {
    patch: 'yes', patchSensation: 'reduced', nerveThick: 'yes', numbness: 'yes', weakness: 'yes', painlessWounds: 'yes',
    nodules: 'yes', nasal: 'yes', eyeSymptoms: 'yes', contact: 'yes', previouslyTreated: 'yes', priorFacialPalsy: 'yes',
  };
  const signs = detectSigns({ closeGentleWorst: 0.9, closeGentleAsym: 0.5, closeTightWorst: 0.9, smileAsym: 0.9, browOI_R: 0.1, browOI_L: 0.1, browRefOk: true }, DEFAULT_THRESHOLDS, {});
  const f1 = ruleScore(signs, everything).findings.map((f) => f.key);
  const f2 = ruleScore(null, { patch: 'yes', patchSensation: 'none' }, undefined, false).findings.map((f) => f.key);
  const f3 = ruleScore(null, { patch: 'yes', patchSensation: 'untested' }).findings.map((f) => f.key);
  const f4 = ruleScore(null, { patch: 'yes', patchSensation: 'normal', nerveThick: 'yes' }).findings.map((f) => f.key);
  const f5 = ruleScore(detectSigns({ browOI_R: 0.1, browOI_L: 0.9, browRefOk: true }, DEFAULT_THRESHOLDS, {}), {}).findings.map((f) => f.key);
  const f6 = ruleScore(detectSigns({ browRefOk: false }, DEFAULT_THRESHOLDS, {}), {}).findings.map((f) => f.key);
  const f7 = ruleScore(detectSigns({}, DEFAULT_THRESHOLDS, { eyebrowShaping: 'yes' }), { eyebrowShaping: 'yes' }).findings.map((f) => f.key);
  const f8 = ruleScore(detectSigns({ closeGentleWorst: 0.9, closeGentleAsym: 0.5 }, DEFAULT_THRESHOLDS, {}), {}).findings.map((f) => f.key);
  keys.push(...f1, ...f2, ...f3, ...f4, ...f5, ...f6, ...f7, ...f8);
  for (const k of keys) assert.ok(k in DICTS.en, `missing key ${k}`);
});

test('t() fills placeholders and falls back to English', () => {
  setLang('hi');
  assert.equal(t('step_count', { i: 2, n: 5 }), 'चरण 2 / 5');
  setLang('xx');
  assert.equal(t('btn_next'), 'Next');
  setLang('en');
});
