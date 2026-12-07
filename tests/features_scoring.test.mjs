import test from 'node:test';
import assert from 'node:assert/strict';
import { measureGeometry } from '../js/metrics.js';
import { summarizeStep, computeFeatures, validateStep } from '../js/features.js';
import { detectSigns, ruleScore, isAbnormal } from '../js/scoring.js';
import { DEFAULT_THRESHOLDS, MIN_VALID_FRAMES } from '../js/config.js';
import { MOUTH, BROW } from '../js/landmarks.js';
import { face, closeEye, movePoint } from './helpers.mjs';

function frames(P, n = 20, extra = {}) {
  const g = measureGeometry(P);
  return Array.from({ length: n }, (_, i) => ({ t: i * 33, ...g, skinLum: 150, balance: 0.95, bs: {}, ...extra }));
}

function liftBrow(P, side, dy) {
  let Q = P;
  for (const i of [...BROW[side].upper, ...BROW[side].lower]) Q = movePoint(Q, i, 0, -dy);
  return Q;
}

function scan({ gentleR = 0.95, gentleL = 0.95, smileR = 14, smileL = 14, browR = 6, browL = 6, bsBlink = 0.8 } = {}) {
  const P = face();
  const S = {
    baseline: summarizeStep('baseline', frames(P, 30, { sclR: 0.2, sclL: 0.2 })),
    gentle: summarizeStep('gentle', frames(closeEye(closeEye(P, 'R', gentleR), 'L', gentleL), 20, { sclR: gentleR > 0.9 ? 0.01 : 0.12, sclL: gentleL > 0.9 ? 0.01 : 0.12, bs: { eyeBlinkLeft: bsBlink, eyeBlinkRight: 0.85 } })),
    tight: summarizeStep('tight', frames(closeEye(closeEye(P, 'R', 0.98), 'L', 0.98))),
    brows: summarizeStep('brows', frames(liftBrow(liftBrow(P, 'R', browR), 'L', browL))),
    smile: summarizeStep('smile', frames(movePoint(movePoint(P, MOUTH.R, -smileR * 0.7, -smileR * 0.7), MOUTH.L, smileL * 0.7, -smileL * 0.7))),
  };
  return S;
}

test('healthy synthetic face -> no signs, low level', () => {
  const S = scan();
  const f = computeFeatures(S);
  assert.ok(f.closeGentleWorst < 0.1, `closeGentleWorst ${f.closeGentleWorst}`);
  assert.ok(f.smileAsym < 0.05 && f.browAsym < 0.05);
  assert.ok(f.gapMm_R < 0.6, `gap mm ${f.gapMm_R}`);
  const signs = detectSigns(f, DEFAULT_THRESHOLDS, {});
  assert.equal(signs.lagophthalmos.flag, false);
  assert.equal(signs.facialWeakness.flag, false);
  const r = ruleScore(signs, { patch: 'no' });
  assert.equal(r.level, 'low');
});

test('right eye not closing -> lagophthalmos on the right, urgent', () => {
  const S = scan({ gentleR: 0.35, bsBlink: 0.2 });
  const f = computeFeatures(S);
  assert.equal(f.closeGentleWorstSide, 'R');
  assert.ok(f.closeGentleWorst > 0.6 && f.scleraWorst > 0.5);
  assert.ok(f.gapMm_R > 3, `gap ${f.gapMm_R}`);
  const signs = detectSigns(f, DEFAULT_THRESHOLDS, {});
  assert.equal(signs.lagophthalmos.flag, true);
  assert.equal(signs.lagophthalmos.side, 'R');
  const r = ruleScore(signs, {});
  assert.equal(r.urgentEye, true);
  assert.equal(r.level, 'medium');
  assert.ok(r.findings.some((x) => x.key === 'f_lago'));
});

test('one-sided smile and brow weakness', () => {
  const f = computeFeatures(scan({ smileL: 3, browL: 1 }));
  assert.ok(f.smileAsym > 0.6, `smileAsym ${f.smileAsym}`);
  assert.equal(f.smileWeakSide, 'L');
  assert.equal(f.browWeakSide, 'L');
  const signs = detectSigns(f, DEFAULT_THRESHOLDS, {});
  assert.equal(signs.facialWeakness.flag, true);
  assert.equal(signs.facialWeakness.side, 'L');
});

test('effort checks ask for a retry', () => {
  const P = face();
  const base = summarizeStep('baseline', frames(P));
  assert.equal(validateStep('smile', summarizeStep('smile', frames(P)), base, MIN_VALID_FRAMES).reason, 'smileEffort');
  assert.equal(validateStep('brows', summarizeStep('brows', frames(P)), base, MIN_VALID_FRAMES).reason, 'browEffort');
  assert.equal(validateStep('gentle', summarizeStep('gentle', frames(P)), base, MIN_VALID_FRAMES).reason, 'eyesOpen');
  assert.equal(validateStep('gentle', summarizeStep('gentle', frames(P, 3)), base, MIN_VALID_FRAMES).reason, 'notEnoughFrames');
  assert.equal(validateStep('gentle', summarizeStep('gentle', frames(closeEye(closeEye(P, 'R', 0.9), 'L', 0.9))), base, MIN_VALID_FRAMES).ok, true);
});

test('weak smile effort -> asymmetry not computed (avoids false alarm)', () => {
  const f = computeFeatures(scan({ smileR: 1, smileL: 0.5 }));
  assert.equal(f.smileAsym, null);
});

test('eyebrow loss comes from the question, never from the camera alone', () => {
  // healthy faces in the MEEI set read as low as 0.00-0.26 here, so thin-looking
  // eyebrows on camera must not raise a flag
  const f = { browOI_R: 0.05, browOI_L: 0.1, browRefOk: true };
  assert.equal(detectSigns(f, DEFAULT_THRESHOLDS, {}).madarosis.flag, false);
  assert.equal(ruleScore(detectSigns(f, DEFAULT_THRESHOLDS, {}), {}).level, 'low');
  const s = detectSigns(f, DEFAULT_THRESHOLDS, { eyebrowLoss: 'yes' });
  assert.equal(s.madarosis.flag, true);
  const r = ruleScore(s, { eyebrowLoss: 'yes' });
  assert.ok(r.findings.some((x) => x.key === 'f_eyebrow_loss' && x.points === 3));
  assert.equal(r.level, 'medium');
});

test('eye closure rule matches the real-face (MEEI) calibration', () => {
  const T = DEFAULT_THRESHOLDS;
  // closed eyes with a bright eyelid that reads as eye-white: not flagged
  assert.equal(detectSigns({ closeGentleWorst: 0.12, closeGentleAsym: 0.03, blinkScoreMin: 0.66, scleraWorst: 1.78 }, T).lagophthalmos.flag, false);
  // one eye stays open (difference between the eyes)
  assert.equal(detectSigns({ closeGentleWorst: 0.26, closeGentleAsym: 0.18, closeGentleWorstSide: 'L', blinkScoreMin: 0.5 }, T).lagophthalmos.flag, true);
  // both eyes stay open
  assert.equal(detectSigns({ closeGentleWorst: 0.4, closeGentleAsym: 0.05, blinkScoreMin: 0.5 }, T).lagophthalmos.flag, true);
  // low AI closed-eye score only counts if the eye is also somewhat open
  assert.equal(detectSigns({ closeGentleWorst: 0.1, closeGentleAsym: 0.02, blinkScoreMin: 0.3 }, T).lagophthalmos.flag, false);
  assert.equal(detectSigns({ closeGentleWorst: 0.25, closeGentleAsym: 0.1, blinkScoreMin: 0.3 }, T).lagophthalmos.flag, true);
});

test('facial weakness needs smile and eyebrow weak on the same side, or one very uneven', () => {
  const T = DEFAULT_THRESHOLDS;
  // healthy outliers from the MEEI set: one movement uneven on its own
  assert.equal(detectSigns({ smileAsym: 0.58, browAsym: 0.15, smileWeakSide: 'L', browWeakSide: 'L' }, T).facialWeakness.flag, false);
  assert.equal(detectSigns({ smileAsym: 0.0, browAsym: 0.57, smileWeakSide: 'R', browWeakSide: 'L' }, T).facialWeakness.flag, false);
  // palsy: both weaker on the same side
  const s = detectSigns({ smileAsym: 0.45, browAsym: 0.46, smileWeakSide: 'L', browWeakSide: 'L' }, T).facialWeakness;
  assert.equal(s.flag, true);
  assert.equal(s.side, 'L');
  // different sides: not a facial nerve pattern
  assert.equal(detectSigns({ smileAsym: 0.4, browAsym: 0.4, smileWeakSide: 'L', browWeakSide: 'R' }, T).facialWeakness.flag, false);
  // one very uneven movement
  assert.equal(detectSigns({ smileAsym: 0.8, browAsym: 0.05, smileWeakSide: 'R', browWeakSide: 'L' }, T).facialWeakness.flag, true);
});

test('WHO cardinal signs force HIGH', () => {
  assert.equal(ruleScore(null, { patch: 'yes', patchSensation: 'none' }, undefined, false).level, 'high');
  assert.equal(ruleScore(null, { nerveThick: 'yes', numbness: 'yes' }, undefined, false).level, 'high');
  assert.equal(ruleScore(null, { patch: 'yes', patchSensation: 'normal' }, undefined, false).level, 'low');
  const mid = ruleScore(null, { numbness: 'yes', painlessWounds: 'yes' }, undefined, false);
  assert.equal(mid.level, 'medium');
  assert.ok(mid.findings.some((x) => x.key === 'f_face_not_scanned'));
});

test('isAbnormal directions', () => {
  assert.equal(isAbnormal(0.9, { value: 0.5, dir: 'above' }), true);
  assert.equal(isAbnormal(0.1, { value: 0.5, dir: 'below' }), true);
  assert.equal(isAbnormal(null, { value: 0.5, dir: 'below' }), null);
});
