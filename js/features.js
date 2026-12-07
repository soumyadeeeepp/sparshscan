// Turns per-frame measurements into per-step summaries, then into the
// feature set that the detectors and the learning engine use.

import { median, asymmetry, detectBlinks, dist } from './metrics.js';
import { IRIS_DIAMETER_MM, EFFORT } from './config.js';

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const medPoint = (pts) => {
  const p = pts.filter(Boolean);
  return p.length ? { x: median(p.map((q) => q.x)), y: median(p.map((q) => q.y)) } : null;
};
const round = (v, d = 4) => (finite(v) ? Math.round(v * 10 ** d) / 10 ** d : null);

/**
 * frames: frames captured AFTER the settle time, with good quality.
 * series: every good frame of the step (used to count blinks).
 */
export function summarizeStep(stepId, frames, series = frames, durationMs = null) {
  if (!frames.length) return null;
  const m = (k) => median(frames.map((f) => f[k]));
  const s = {
    step: stepId,
    n: frames.length,
    earR: m('earR'),
    earL: m('earL'),
    vR: m('vR'),
    vL: m('vL'),
    iod: m('iod'),
    irisD: m('irisD'),
    sclR: m('sclR'),
    sclL: m('sclL'),
    skinLum: m('skinLum'),
    balance: m('balance'),
    nMouthR: medPoint(frames.map((f) => f.nMouthR)),
    nMouthL: medPoint(frames.map((f) => f.nMouthL)),
    nBrowR: medPoint(frames.map((f) => f.nBrowR)),
    nBrowL: medPoint(frames.map((f) => f.nBrowL)),
    bs: {},
  };
  for (const name of ['eyeBlinkLeft', 'eyeBlinkRight', 'eyeSquintLeft', 'eyeSquintRight', 'mouthSmileLeft', 'mouthSmileRight', 'browOuterUpLeft', 'browOuterUpRight']) {
    const v = median(frames.map((f) => f.bs && f.bs[name]));
    if (finite(v)) s.bs[name] = v;
  }
  const browStats = (side) => {
    const list = frames.map((f) => f[`brow${side}`]).filter(Boolean);
    if (!list.length) return null;
    return {
      thirds: [0, 1, 2].map((i) => median(list.map((b) => b.thirds[i]))),
      oi: median(list.map((b) => b.oi)),
      inner: median(list.map((b) => b.inner)),
      refLum: median(list.map((b) => b.refLum)),
    };
  };
  s.browR = browStats('R');
  s.browL = browStats('L');
  if (stepId === 'baseline' && finite(s.earR) && finite(s.earL)) {
    const openEar = (s.earR + s.earL) / 2;
    const blinks = detectBlinks(series.map((f) => ({ t: f.t, ear: f.earMean })), openEar);
    const span = durationMs || (series.length > 1 ? series[series.length - 1].t - series[0].t : 0);
    s.blinkCount = blinks.length;
    s.blinkRate = span > 3000 ? (blinks.length / span) * 60000 : null;
    s.blinkDepth = median(blinks.map((b) => b.depth));
  }
  return s;
}

/** Checks a step result; returns {ok} or {ok:false, reason}. */
export function validateStep(stepId, s, baseline, minFrames) {
  if (!s || s.n < minFrames) return { ok: false, reason: 'notEnoughFrames' };
  if ((stepId === 'gentle' || stepId === 'tight') && baseline) {
    const rR = s.earR / baseline.earR;
    const rL = s.earL / baseline.earL;
    if (rR > EFFORT.bothEyesOpenRatio && rL > EFFORT.bothEyesOpenRatio) return { ok: false, reason: 'eyesOpen' };
  }
  if (stepId === 'smile' && baseline) {
    const ex = Math.max(dist(s.nMouthR, baseline.nMouthR), dist(s.nMouthL, baseline.nMouthL));
    if (!(ex >= EFFORT.minSmileExcursion)) return { ok: false, reason: 'smileEffort' };
  }
  if (stepId === 'brows' && baseline) {
    const ex = Math.max(baseline.nBrowR.y - s.nBrowR.y, baseline.nBrowL.y - s.nBrowL.y);
    if (!(ex >= EFFORT.minBrowExcursion)) return { ok: false, reason: 'browEffort' };
  }
  return { ok: true };
}

const worse = (r, l, higherIsWorse = true) => {
  if (!finite(r) && !finite(l)) return { v: null, side: null };
  if (!finite(r)) return { v: l, side: 'L' };
  if (!finite(l)) return { v: r, side: 'R' };
  if (higherIsWorse) return r >= l ? { v: r, side: 'R' } : { v: l, side: 'L' };
  return r <= l ? { v: r, side: 'R' } : { v: l, side: 'L' };
};

/** S = { baseline, gentle, tight, brows, smile } step summaries (any may be null). */
export function computeFeatures(S) {
  const B = S.baseline;
  const G = S.gentle;
  const T = S.tight;
  const f = { measured: {} };
  if (!B) return f;

  f.skinLum = round(B.skinLum, 1);
  f.lightBalance = round(B.balance, 3);
  f.blinkRate = round(B.blinkRate, 1);
  f.blinkDepth = round(B.blinkDepth, 3);
  f.openEarR = round(B.earR);
  f.openEarL = round(B.earL);

  if (G) {
    f.measured.gentle = true;
    f.closeGentle_R = round(G.earR / B.earR);
    f.closeGentle_L = round(G.earL / B.earL);
    const w = worse(f.closeGentle_R, f.closeGentle_L);
    f.closeGentleWorst = w.v;
    f.closeGentleWorstSide = w.side;
    f.closeGentleAsym = round(Math.abs(f.closeGentle_R - f.closeGentle_L));
    // sclera: only meaningful if the white of the eye was visible with eyes open
    f.sclera_R = finite(G.sclR) && B.sclR > 0.02 ? round(G.sclR / B.sclR) : null;
    f.sclera_L = finite(G.sclL) && B.sclL > 0.02 ? round(G.sclL / B.sclL) : null;
    const sw = worse(f.sclera_R, f.sclera_L);
    f.scleraWorst = sw.v;
    f.scleraWorstSide = sw.side;
    if (finite(B.irisD) && B.irisD > 0 && finite(G.iod) && G.iod > 0) {
      const mmPerPx = (IRIS_DIAMETER_MM / B.irisD) * (B.iod / G.iod);
      f.gapMm_R = round(G.vR * mmPerPx, 2);
      f.gapMm_L = round(G.vL * mmPerPx, 2);
    }
    const bl = [G.bs.eyeBlinkLeft, G.bs.eyeBlinkRight].filter(finite);
    f.blinkScoreMin = bl.length ? round(Math.min(...bl), 3) : null;
    f.operatorConfirmedTried = !!G.operatorConfirmedTried;
  }
  if (T) {
    f.measured.tight = true;
    f.closeTight_R = round(T.earR / B.earR);
    f.closeTight_L = round(T.earL / B.earL);
    f.closeTightWorst = worse(f.closeTight_R, f.closeTight_L).v;
    f.scleraTight_R = finite(T.sclR) && B.sclR > 0.02 ? round(T.sclR / B.sclR) : null;
    f.scleraTight_L = finite(T.sclL) && B.sclL > 0.02 ? round(T.sclL / B.sclL) : null;
    f.scleraTightWorst = worse(f.scleraTight_R, f.scleraTight_L).v;
  }
  if (S.smile && B.nMouthR && S.smile.nMouthR) {
    f.measured.smile = true;
    const eR = dist(S.smile.nMouthR, B.nMouthR);
    const eL = dist(S.smile.nMouthL, B.nMouthL);
    f.smileExc_R = round(eR);
    f.smileExc_L = round(eL);
    const ok = Math.max(eR, eL) >= EFFORT.minSmileExcursion;
    f.smileAsym = ok ? round(asymmetry(eR, eL)) : null;
    f.smileWeakSide = eR < eL ? 'R' : 'L';
  }
  if (S.brows && B.nBrowR && S.brows.nBrowR) {
    f.measured.brows = true;
    const rR = B.nBrowR.y - S.brows.nBrowR.y; // positive = moved up
    const rL = B.nBrowL.y - S.brows.nBrowL.y;
    f.browExc_R = round(rR);
    f.browExc_L = round(rL);
    const ok = Math.max(rR, rL) >= EFFORT.minBrowExcursion;
    f.browAsym = ok ? round(asymmetry(Math.max(rR, 0), Math.max(rL, 0))) : null;
    f.browWeakSide = rR < rL ? 'R' : 'L';
  }
  if (B.browR && B.browL) {
    f.measured.eyebrows = true;
    f.browOI_R = round(B.browR.oi, 3);
    f.browOI_L = round(B.browL.oi, 3);
    f.browInner_R = round(B.browR.inner, 3);
    f.browInner_L = round(B.browL.inner, 3);
    f.browOIMin = worse(f.browOI_R, f.browOI_L, false).v;
    // if the "skin above the brow" is much darker than the cheeks, there is hair,
    // a scarf or a shadow there and the eyebrow reading cannot be trusted
    const ref = median([B.browR.refLum, B.browL.refLum]);
    f.browRefOk = finite(ref) && finite(B.skinLum) ? ref >= 0.6 * B.skinLum : false;
  }
  return f;
}
