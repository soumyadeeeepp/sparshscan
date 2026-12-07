// Test helpers: synthetic faces built from MediaPipe's canonical face model.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { toPx } from '../js/metrics.js';

const fixture = JSON.parse(readFileSync(fileURLToPath(new URL('./fixtures/canonical_face.json', import.meta.url)), 'utf8'));
export const W = fixture.width;
export const H = fixture.height;

export function face() {
  return toPx(fixture.landmarks, W, H);
}

export function transform(P, { angleDeg = 0, scale = 1, dx = 0, dy = 0 } = {}) {
  const a = (angleDeg * Math.PI) / 180;
  const cx = W / 2;
  const cy = H / 2;
  return P.map((p) => {
    const x = (p.x - cx) * scale;
    const y = (p.y - cy) * scale;
    return { x: cx + x * Math.cos(a) - y * Math.sin(a) + dx, y: cy + x * Math.sin(a) + y * Math.cos(a) + dy };
  });
}

/** Move the upper-lid points of one eye towards the lower lid. amount 1 = fully closed. */
export function closeEye(P, side, amount) {
  const pairs = side === 'R' ? [[160, 144], [159, 145], [158, 153], [161, 163], [157, 154], [246, 7], [173, 155]] : [[387, 373], [386, 374], [385, 380], [388, 390], [384, 381], [466, 249], [398, 382]];
  const Q = P.map((p) => ({ ...p }));
  for (const [u, l] of pairs) {
    Q[u] = { x: P[u].x + (P[l].x - P[u].x) * amount, y: P[u].y + (P[l].y - P[u].y) * amount };
  }
  return Q;
}

export function movePoint(P, idx, dx, dy) {
  const Q = P.map((p) => ({ ...p }));
  Q[idx] = { x: P[idx].x + dx, y: P[idx].y + dy };
  return Q;
}

/** Plain RGBA image filled with one colour. */
export function makeImage(w, h, [r, g, b]) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = 255;
  }
  return { data, width: w, height: h, ox: 0, oy: 0 };
}

/** Paint every pixel inside the polygon (pixel coords). */
export function fillPolygon(img, poly, [r, g, b]) {
  const xs = poly.map((p) => p.x);
  const ys = poly.map((p) => p.y);
  for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++) {
    for (let x = Math.floor(Math.min(...xs)); x <= Math.ceil(Math.max(...xs)); x++) {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const a = poly[i];
        const c = poly[j];
        if (a.y > y !== c.y > y && x < ((c.x - a.x) * (y - a.y)) / (c.y - a.y) + a.x) inside = !inside;
      }
      if (inside && x >= 0 && y >= 0 && x < img.width && y < img.height) {
        const k = (y * img.width + x) * 4;
        img.data[k] = r;
        img.data[k + 1] = g;
        img.data[k + 2] = b;
      }
    }
  }
}
