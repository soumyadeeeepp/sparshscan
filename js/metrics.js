// Pure measurement functions. No DOM access, so they run in the browser
// and in Node tests alike.
//
// Coordinates: P is an array of {x, y} in PIXELS of the un-mirrored camera
// frame. Images are ImageData-like objects:
//   { data: Uint8ClampedArray (RGBA), width, height, ox, oy }
// where (ox, oy) is the top-left of the region inside the full frame.

import { EYE, BROW, MOUTH, NOSE_TIP, FACE_EDGE, CHEEK } from './landmarks.js';

// ---------- small math helpers ----------
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const finite = (v) => typeof v === 'number' && Number.isFinite(v);

export function mean(arr) {
  const a = arr.filter(finite);
  return a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
}

export function median(arr) {
  const a = arr.filter(finite).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

export function percentile(arr, p) {
  const a = arr.filter(finite).sort((x, y) => x - y);
  if (!a.length) return null;
  const pos = (a.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return a[lo] + (a[hi] - a[lo]) * (pos - lo);
}

/** Asymmetry index in [0, 1]: 0 = both sides moved equally, 1 = one side did not move. */
export function asymmetry(a, b) {
  if (!finite(a) || !finite(b)) return null;
  const m = Math.max(Math.abs(a), Math.abs(b));
  return m > 0 ? Math.abs(a - b) / m : 0;
}

export function toPx(landmarks, W, H) {
  return landmarks.map((p) => ({ x: p.x * W, y: p.y * H }));
}

// ---------- geometry ----------
export function iod(P) {
  return dist(P[EYE.R.outer], P[EYE.L.outer]);
}

/** Eye openness. ear = mean lid gap / eye width (Eye Aspect Ratio). */
export function eyeOpenness(P, side) {
  const e = EYE[side];
  const width = dist(P[e.outer], P[e.inner]);
  const vertical = mean(e.pairs.map(([u, l]) => dist(P[u], P[l])));
  return { ear: width > 0 ? vertical / width : 0, vertical, width };
}

/** Mean iris diameter in pixels (needs the 478-point model). */
export function irisDiameter(P) {
  if (!P || P.length < 478) return null;
  const d = (side) => {
    const [a, b, c, e] = EYE[side].iris;
    return Math.max(dist(P[a], P[c]), dist(P[b], P[e]));
  };
  return (d('R') + d('L')) / 2;
}

/** Head pose from landmarks. roll in degrees; yaw is a ratio (0 = facing camera). */
export function headPose(P) {
  const r = P[EYE.R.outer];
  const l = P[EYE.L.outer];
  const rollDeg = (Math.atan2(l.y - r.y, l.x - r.x) * 180) / Math.PI;
  const dR = dist(P[NOSE_TIP], P[FACE_EDGE.R]);
  const dL = dist(P[NOSE_TIP], P[FACE_EDGE.L]);
  const yaw = dR + dL > 0 ? (dR - dL) / (dR + dL) : 0;
  return { rollDeg, yaw };
}

/**
 * Returns a function that maps a pixel point into a face-aligned frame:
 * origin between the outer eye corners, x-axis from the patient's right eye to
 * the left eye, y-axis pointing down, unit = eye-to-eye distance.
 * Movements measured in this frame do not change when the head moves,
 * tilts or comes closer to the camera.
 */
export function faceFrame(P) {
  const r = P[EYE.R.outer];
  const l = P[EYE.L.outer];
  const ox = (r.x + l.x) / 2;
  const oy = (r.y + l.y) / 2;
  const s = Math.hypot(l.x - r.x, l.y - r.y) || 1;
  const ux = (l.x - r.x) / s;
  const uy = (l.y - r.y) / s;
  return (p) => {
    const px = p.x - ox;
    const py = p.y - oy;
    return { x: (px * ux + py * uy) / s, y: (-px * uy + py * ux) / s };
  };
}

function avgPoint(P, idxs) {
  return {
    x: idxs.reduce((s, i) => s + P[i].x, 0) / idxs.length,
    y: idxs.reduce((s, i) => s + P[i].y, 0) / idxs.length,
  };
}

/** Geometric measurements for one frame. */
export function measureGeometry(P) {
  const toFace = faceFrame(P);
  const r = eyeOpenness(P, 'R');
  const l = eyeOpenness(P, 'L');
  return {
    iod: iod(P),
    irisD: irisDiameter(P),
    earR: r.ear,
    earL: l.ear,
    vR: r.vertical,
    vL: l.vertical,
    earMean: (r.ear + l.ear) / 2,
    nMouthR: toFace(P[MOUTH.R]),
    nMouthL: toFace(P[MOUTH.L]),
    nBrowR: toFace(avgPoint(P, BROW.R.mid)),
    nBrowL: toFace(avgPoint(P, BROW.L.mid)),
    pose: headPose(P),
  };
}

// ---------- pixels ----------
export function pixelAt(img, x, y) {
  const ix = Math.round(x) - (img.ox || 0);
  const iy = Math.round(y) - (img.oy || 0);
  if (ix < 0 || iy < 0 || ix >= img.width || iy >= img.height) return null;
  const i = (iy * img.width + ix) * 4;
  const r = img.data[i];
  const g = img.data[i + 1];
  const b = img.data[i + 2];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return { lum: 0.299 * r + 0.587 * g + 0.114 * b, sat: max === 0 ? 0 : (max - min) / max };
}

/** Median luminance/saturation in a square patch centred on (cx, cy). */
export function patchStats(img, cx, cy, half) {
  const step = Math.max(1, half / 6);
  const lums = [];
  const sats = [];
  for (let dy = -half; dy <= half; dy += step) {
    for (let dx = -half; dx <= half; dx += step) {
      const p = pixelAt(img, cx + dx, cy + dy);
      if (p) {
        lums.push(p.lum);
        sats.push(p.sat);
      }
    }
  }
  return { lum: median(lums), sat: median(sats), n: lums.length };
}

/** Skin colour reference from both cheeks, plus how even the lighting is. */
export function skinReference(img, P) {
  const half = Math.max(3, 0.07 * iod(P));
  const R = patchStats(img, P[CHEEK.R].x, P[CHEEK.R].y, half);
  const L = patchStats(img, P[CHEEK.L].x, P[CHEEK.L].y, half);
  if (!finite(R.lum) || !finite(L.lum)) return null;
  const hiL = Math.max(R.lum, L.lum);
  return {
    lum: (R.lum + L.lum) / 2,
    sat: median([R.sat, L.sat]),
    balance: hiL > 0 ? Math.min(R.lum, L.lum) / hiL : 0,
  };
}

/**
 * Fraction of "white of the eye" (sclera) pixels in an eye-aligned box.
 * Sclera = clearly less saturated than skin and at least as bright.
 * Compared later between eyes-open and eyes-closed: if sclera is still
 * visible when the eye should be closed, the eyelid is not closing fully.
 */
export function scleraFraction(img, P, side, skin) {
  if (!skin) return null;
  const e = EYE[side];
  const a = P[e.outer];
  const b = P[e.inner];
  const w = dist(a, b);
  if (w < 4) return null;
  const ux = (b.x - a.x) / w;
  const uy = (b.y - a.y) / w;
  const vx = -uy;
  const vy = ux;
  const satMax = Math.min(0.22, (skin.sat || 0.3) * 0.65);
  const lumMin = Math.max(70, skin.lum * 0.95);
  let n = 0;
  let k = 0;
  for (let i = 0; i <= 24; i++) {
    const t = -0.05 + (1.1 * i) / 24;
    for (let j = 0; j <= 12; j++) {
      const s = -0.3 + (0.6 * j) / 12;
      const p = pixelAt(img, a.x + (ux * t + vx * s) * w, a.y + (uy * t + vy * s) * w);
      if (!p) continue;
      n++;
      if (p.sat <= satMax && p.lum >= lumMin) k++;
    }
  }
  return n ? k / n : null;
}

function polyAt(P, idxs, u) {
  const n = idxs.length - 1;
  const f = Math.min(Math.max(u, 0), 1) * n;
  const i = Math.min(n - 1, Math.floor(f));
  const t = f - i;
  const p = P[idxs[i]];
  const q = P[idxs[i + 1]];
  return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
}

/**
 * Eyebrow hair density for the outer, middle and inner thirds of one brow.
 * "darkness" = how much darker the brow is than the skin just above it (0..1).
 * oi = outer / inner darkness. Leprosy typically removes the OUTER part first,
 * so a low oi on a brow that is not shaped/threaded is a warning sign.
 */
export function eyebrowDensity(img, P, side) {
  const b = BROW[side];
  const thirds = [
    [0, 1 / 3],
    [1 / 3, 2 / 3],
    [2 / 3, 1],
  ];
  const res = thirds.map(([u0, u1]) => {
    const brow = [];
    const ref = [];
    for (let i = 0; i <= 10; i++) {
      const u = u0 + ((u1 - u0) * i) / 10;
      const up = polyAt(P, b.upper, u);
      const lo = polyAt(P, b.lower, u);
      const dx = up.x - lo.x;
      const dy = up.y - lo.y;
      for (let j = 0; j <= 6; j++) {
        const v = j / 6;
        const pb = pixelAt(img, lo.x + dx * v, lo.y + dy * v);
        if (pb) brow.push(pb.lum);
        const o = 0.7 + 0.8 * v; // band of skin just above the brow
        const pr = pixelAt(img, up.x + dx * o, up.y + dy * o);
        if (pr) ref.push(pr.lum);
      }
    }
    const refLum = median(ref);
    const dark =
      brow.length && finite(refLum) && refLum > 0
        ? mean(brow.map((l) => Math.max(0, Math.min(1, (refLum - l) / refLum))))
        : null;
    return { dark, refLum };
  });
  const outer = res[0].dark;
  const inner = res[2].dark;
  return {
    thirds: res.map((r) => r.dark),
    refLum: median(res.map((r) => r.refLum)),
    inner,
    oi: finite(outer) && finite(inner) ? outer / Math.max(inner, 0.02) : null,
  };
}

/** Bounding box (pixels) that covers brows + reference band, eyes and cheeks. */
export function analysisROI(P, W, H) {
  const d = iod(P);
  const xs = [P[FACE_EDGE.R].x, P[FACE_EDGE.L].x, ...BROW.R.upper.map((i) => P[i].x), ...BROW.L.upper.map((i) => P[i].x)];
  const ys = [...BROW.R.upper, ...BROW.L.upper].map((i) => P[i].y);
  const x0 = Math.max(0, Math.floor(Math.min(...xs) - 0.05 * d));
  const x1 = Math.min(W, Math.ceil(Math.max(...xs) + 0.05 * d));
  const y0 = Math.max(0, Math.floor(Math.min(...ys) - 0.4 * d));
  const y1 = Math.min(H, Math.ceil(Math.max(P[CHEEK.R].y, P[CHEEK.L].y) + 0.15 * d));
  return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
}

// ---------- frame quality ----------
export function frameQuality(P, W, H, skin, Q) {
  const issues = [];
  // relative to the shorter side, so portrait (phone) and landscape (laptop)
  // video give the same 'too far / too close' advice
  const iodFrac = iod(P) / Math.min(W, H || W);
  if (iodFrac < Q.minIodFrac) issues.push('tooFar');
  if (iodFrac > Q.maxIodFrac) issues.push('tooClose');
  const pose = headPose(P);
  if (Math.abs(pose.rollDeg) > Q.maxRollDeg) issues.push('tilt');
  if (Math.abs(pose.yaw) > Q.maxYaw) issues.push('turn');
  const xs = [P[FACE_EDGE.R].x, P[FACE_EDGE.L].x];
  if (Math.min(...xs) < 0 || Math.max(...xs) > W) issues.push('offFrame');
  // Light problems only switch off the pixel-based measures (eyebrows, sclera);
  // landmark geometry stays usable unless it is far too dark.
  const light = [];
  if (skin) {
    if (Q.hardMinLum != null && skin.lum < Q.hardMinLum) issues.push('dark');
    else if (skin.lum < Q.minLum) light.push('dark');
    if (skin.lum > Q.maxLum) light.push('bright');
    if (skin.balance < Q.minLightBalance) light.push('uneven');
  }
  return {
    ok: issues.length === 0,
    pixelOk: issues.length === 0 && light.length === 0,
    issues: [...issues, ...light],
    lightIssue: light[0] || null,
    iodFrac,
    rollDeg: pose.rollDeg,
    yaw: pose.yaw,
  };
}

// ---------- blinks ----------
/** series: [{t (ms), ear}] ; openEar: typical open-eye EAR. */
export function detectBlinks(series, openEar) {
  if (!finite(openEar) || openEar <= 0) return [];
  const down = 0.6 * openEar;
  const up = 0.8 * openEar;
  const blinks = [];
  let inBlink = false;
  let start = 0;
  let minE = Infinity;
  for (const s of series) {
    if (!finite(s.ear)) continue;
    if (!inBlink && s.ear < down) {
      inBlink = true;
      start = s.t;
      minE = s.ear;
    } else if (inBlink) {
      minE = Math.min(minE, s.ear);
      if (s.ear > up) {
        const dur = s.t - start;
        if (dur >= 30 && dur <= 1000) blinks.push({ t: start, dur, depth: minE / openEar });
        inBlink = false;
      }
    }
  }
  return blinks;
}

/** MediaPipe blendshape list -> { name: score } */
export function blendshapeMap(categories) {
  const out = {};
  for (const c of categories || []) out[c.categoryName] = c.score;
  return out;
}
