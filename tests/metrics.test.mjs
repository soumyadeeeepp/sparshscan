import test from 'node:test';
import assert from 'node:assert/strict';
import {
  eyeOpenness, iod, irisDiameter, headPose, faceFrame, measureGeometry, detectBlinks,
  eyebrowDensity, scleraFraction, skinReference, frameQuality, asymmetry, percentile, median, dist,
} from '../js/metrics.js';
import { EYE, BROW, MOUTH } from '../js/landmarks.js';
import { QUALITY } from '../js/config.js';
import { face, transform, closeEye, movePoint, makeImage, fillPolygon, W, H } from './helpers.mjs';

test('landmark sides: patient right eye is on the image left', () => {
  const P = face();
  assert.ok(P[EYE.R.outer].x < P[EYE.L.outer].x);
  assert.ok(P[EYE.R.outer].x < P[EYE.R.inner].x, 'outer corner of right eye is further from the nose');
  assert.ok(P[BROW.R.upper[0]].x < P[BROW.R.upper[4]].x, 'brow index 0 is the outer (temple) end');
  assert.ok(P[BROW.L.upper[0]].x > P[BROW.L.upper[4]].x);
  assert.ok(P[BROW.R.upper[2]].y < P[BROW.R.lower[2]].y, 'upper brow line is above lower line');
  assert.ok(P[MOUTH.R].x < P[MOUTH.L].x);
});

test('eye openness: open vs closed', () => {
  const P = face();
  const open = eyeOpenness(P, 'R').ear;
  assert.ok(open > 0.15 && open < 0.4, `open EAR ${open}`);
  const closed = eyeOpenness(closeEye(P, 'R', 0.95), 'R').ear;
  assert.ok(closed < open * 0.15, `closed EAR ${closed}`);
  const half = eyeOpenness(closeEye(P, 'R', 0.5), 'R').ear;
  assert.ok(Math.abs(half / open - 0.5) < 0.05);
  // other eye unaffected
  assert.equal(eyeOpenness(closeEye(P, 'R', 0.95), 'L').ear, eyeOpenness(P, 'L').ear);
});

test('iris diameter matches the synthetic 11.7 mm iris', () => {
  const P = face();
  assert.ok(Math.abs(irisDiameter(P) - 1.17 * 28) < 0.5);
  assert.equal(irisDiameter(P.slice(0, 468)), null);
});

test('head pose: roll and yaw', () => {
  const P = face();
  const p0 = headPose(P);
  assert.ok(Math.abs(p0.rollDeg) < 0.5 && Math.abs(p0.yaw) < 0.02);
  const p15 = headPose(transform(P, { angleDeg: 15 }));
  assert.ok(Math.abs(p15.rollDeg - 15) < 0.5);
});

test('face frame removes head movement, tilt and distance', () => {
  const P = face();
  const smile = movePoint(movePoint(P, MOUTH.R, -12, -10), MOUTH.L, 12, -10);
  const ex = (A, Bs) => dist(faceFrame(Bs)(Bs[MOUTH.R]), faceFrame(A)(A[MOUTH.R]));
  const base = ex(P, smile);
  const moved = ex(transform(P, { angleDeg: 8, scale: 1.3, dx: 40, dy: -20 }), transform(smile, { angleDeg: -5, scale: 0.8, dx: -30 }));
  assert.ok(Math.abs(base - moved) < 1e-9, `${base} vs ${moved}`);
  assert.ok(base > 0.05);
});

test('measureGeometry returns everything needed', () => {
  const g = measureGeometry(face());
  for (const k of ['iod', 'irisD', 'earR', 'earL', 'vR', 'vL', 'earMean', 'nMouthR', 'nMouthL', 'nBrowR', 'nBrowL', 'pose']) {
    assert.ok(g[k] !== undefined && g[k] !== null, k);
  }
  assert.ok(g.nBrowR.y < 0, 'brows are above the eye line');
  assert.ok(g.nMouthR.y > 0, 'mouth is below the eye line');
});

test('asymmetry, median, percentile', () => {
  assert.equal(asymmetry(1, 1), 0);
  assert.equal(asymmetry(1, 0), 1);
  assert.ok(Math.abs(asymmetry(0.1, 0.05) - 0.5) < 1e-12);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(percentile([0, 10], 0.95), 9.5);
  assert.equal(median([NaN, null, 5]), 5);
});

test('blink detection', () => {
  const series = [];
  for (let t = 0; t < 10000; t += 33) {
    const inBlink = (t >= 2000 && t < 2150) || (t >= 6000 && t < 6200);
    series.push({ t, ear: inBlink ? 0.05 : 0.3 });
  }
  const b = detectBlinks(series, 0.3);
  assert.equal(b.length, 2);
  assert.ok(b[0].depth < 0.2);
  // a long closure (2 s) is not a blink
  const long = series.map((s) => ({ ...s, ear: s.t > 3000 && s.t < 5000 ? 0.05 : 0.3 }));
  assert.equal(detectBlinks(long, 0.3).length, 0);
});

function skinImage() {
  return makeImage(W, H, [180, 130, 100]); // skin-like, saturation ~0.44
}

test('eyebrow density: full brow vs missing outer third', () => {
  const P = face();
  const poly = (side) => [...BROW[side].upper.map((i) => P[i]), ...BROW[side].lower.slice().reverse().map((i) => P[i])];
  const img = skinImage();
  fillPolygon(img, poly('R'), [35, 25, 20]);
  fillPolygon(img, poly('L'), [35, 25, 20]);
  const full = eyebrowDensity(img, P, 'R');
  assert.ok(full.oi > 0.85 && full.oi < 1.2, `full brow oi ${full.oi}`);
  assert.ok(full.inner > 0.5);
  // erase the outer third of the right brow (madarosis)
  const outerPoly = [P[70], P[63], P[53], P[46]];
  fillPolygon(img, outerPoly, [180, 130, 100]);
  const lost = eyebrowDensity(img, P, 'R');
  assert.ok(lost.oi < 0.35, `madarosis oi ${lost.oi}`);
  const other = eyebrowDensity(img, P, 'L');
  assert.ok(other.oi > 0.85, 'left brow unaffected');
});

test('sclera fraction: visible white vs closed lid', () => {
  const P = face();
  const img = skinImage();
  const skin = skinReference(img, P);
  assert.ok(skin && skin.balance > 0.99);
  assert.ok(scleraFraction(img, P, 'R', skin) < 0.01, 'only skin -> no sclera');
  fillPolygon(img, EYE.R.contour.map((i) => P[i]), [235, 235, 230]);
  const open = scleraFraction(img, P, 'R', skin);
  assert.ok(open > 0.15, `open eye sclera ${open}`);
  assert.ok(scleraFraction(img, P, 'L', skin) < 0.01);
});

test('frame quality flags distance, tilt and lighting', () => {
  const P = face();
  const img = skinImage();
  const good = frameQuality(P, W, H, skinReference(img, P), QUALITY);
  assert.ok(good.ok, JSON.stringify(good.issues));
  const far = transform(P, { scale: 0.3 });
  assert.ok(frameQuality(far, W, H, null, QUALITY).issues.includes('tooFar'));
  assert.ok(frameQuality(transform(P, { angleDeg: 20 }), W, H, null, QUALITY).issues.includes('tilt'));
  const dark = makeImage(W, H, [30, 20, 15]);
  assert.ok(frameQuality(P, W, H, skinReference(dark, P), QUALITY).issues.includes('dark'));
  // uneven: darken the right half of the image
  const uneven = skinImage();
  for (let y = 0; y < H; y++) for (let x = 0; x < W / 2; x++) {
    const k = (y * W + x) * 4;
    uneven.data[k] = 70; uneven.data[k + 1] = 50; uneven.data[k + 2] = 40;
  }
  const q = frameQuality(P, W, H, skinReference(uneven, P), QUALITY);
  assert.ok(q.ok && !q.pixelOk && q.issues.includes('uneven'));
  assert.ok(iod(P) > 0);
});
