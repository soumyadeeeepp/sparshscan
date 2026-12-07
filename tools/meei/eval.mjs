// Runs SparshScan's own per-frame, per-step and scoring code on the MEEI photos.
// Usage: node tools/meei/eval.mjs [codeDir] [--json out.json]
// (run tools/meei/download.py and tools/meei/dump.py first)
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CODE = process.argv[2] && !process.argv[2].startsWith('--') ? resolve(process.argv[2]) : ROOT;
const outIdx = process.argv.indexOf('--json');
const M = await import(`${CODE}/js/metrics.js`);
const C = await import(`${CODE}/js/config.js`);
const F = await import(`${CODE}/js/features.js`);
const L = await import(`${CODE}/js/learner.js`);
const SCAN_PIXELS = {
  baseline: { sclera: true, brows: true },
  gentle: { sclera: true, brows: false },
  tight: { sclera: true, brows: false },
  brows: { sclera: false, brows: false },
  smile: { sclera: false, brows: false },
};
const DUMP = resolve(ROOT, 'data', 'meei_dump');
const LABELS = JSON.parse(readFileSync(resolve(ROOT, 'tools', 'meei', 'eye_closure_labels.json'), 'utf8'));
const PHOTO = { baseline: 1, brows: 2, gentle: 3, tight: 4, smile: 6 };

function frameFrom(meta, name, i, step) {
  const d = meta.photos[i];
  if (!d || !d.lms) return { face: false, quality: { ok: false, pixelOk: false, issues: ['noFace'] } };
  const P = M.toPx(d.lms, d.w, d.h);
  const img = { data: new Uint8ClampedArray(readFileSync(`${DUMP}/${name}_${i}.rgba`)), width: d.w, height: d.h, ox: 0, oy: 0 };
  const skin = M.skinReference(img, P);
  const quality = M.frameQuality(P, d.w, d.h, skin, C.QUALITY);
  const f = { face: true, t: 0, ...M.measureGeometry(P), skinLum: skin ? skin.lum : null, balance: skin ? skin.balance : null, quality, bs: M.blendshapeMap(d.bs) };
  const px = SCAN_PIXELS[step];
  if (px && quality.pixelOk) {
    if (px.sclera) { f.sclR = M.scleraFraction(img, P, 'R', skin); f.sclL = M.scleraFraction(img, P, 'L', skin); }
    if (px.brows) { f.browR = M.eyebrowDensity(img, P, 'R'); f.browL = M.eyebrowDensity(img, P, 'L'); }
  }
  return f;
}

function group(name) {
  if (name.startsWith('Normal')) return { group: 'Normal', sev: 'none', palsy: false };
  const m = name.match(/^(Complete|Severe|Moderate|Mild|NearNormal)Flaccid\d+$/);
  if (m) return { group: 'Flaccid', sev: m[1], palsy: true };
  const s = name.match(/^Synkinetic_(\w+?)\d+$/);
  return { group: 'Synkinetic', sev: s ? s[1] : '?', palsy: true };
}

const model = L.defaultModel();
const rows = [];
for (const file of readdirSync(DUMP).filter((f) => f.endsWith('.json')).sort()) {
  const meta = JSON.parse(readFileSync(`${DUMP}/${file}`, 'utf8'));
  const name = meta.name;
  const S = {}, val = {}, qIssues = {};
  for (const [step, i] of Object.entries(PHOTO)) {
    const fr = frameFrom(meta, name, i, step);
    qIssues[step] = fr.quality.ok ? '' : fr.quality.issues.join('+');
    S[step] = fr.face && fr.quality.ok ? F.summarizeStep(step, [fr]) : null;
  }
  for (const step of Object.keys(PHOTO)) val[step] = step === 'baseline' ? (S.baseline ? 'ok' : 'noBaseline') : (F.validateStep(step, S[step], S.baseline, 1).reason || 'ok');
  // the app retries a failed step, then continues without it: model that
  const used = { ...S };
  for (const step of ['gentle', 'tight', 'brows', 'smile']) if (val[step] !== 'ok' && val[step] !== 'eyesOpen') used[step] = null;
  const features = F.computeFeatures(used);
  if (val.gentle === 'eyesOpen') features.operatorConfirmedTried = true; // operator says they tried
  const out = L.assess(model, { faceScanned: true, features, answers: {} });
  rows.push({ name, ...group(name), val, qIssues, features, signs: Object.fromEntries(Object.entries(out.signs).map(([k, v]) => [k, !!v.flag])), points: out.rules.points, level: out.level, findings: out.rules.findings.map((x) => x.key) });
}

const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '–');
const by = (pred) => rows.filter(pred);
const N = by((r) => !r.palsy), P = by((r) => r.palsy);
const anyFace = (r) => r.signs.lagophthalmos || r.signs.facialWeakness || r.signs.madarosis;
console.log(`subjects ${rows.length}: healthy ${N.length}, palsy ${P.length}`);
console.log(`healthy flagged Medium/High (false alarm): ${N.filter((r) => r.level !== 'low').length}/${N.length} = ${pct(N.filter((r) => r.level !== 'low').length, N.length)}`);
for (const sev of ['Complete', 'Severe', 'Moderate', 'Mild', 'NearNormal']) {
  const g = by((r) => r.group === 'Flaccid' && r.sev === sev);
  if (g.length) console.log(`flaccid ${sev.padEnd(10)} weakness flagged ${g.filter((r) => r.signs.facialWeakness).length}/${g.length}  lago ${g.filter((r) => r.signs.lagophthalmos).length}/${g.length}  any face sign ${g.filter(anyFace).length}/${g.length}`);
}
const syn = by((r) => r.group === 'Synkinetic');
if (syn.length) console.log(`synkinetic        weakness flagged ${syn.filter((r) => r.signs.facialWeakness).length}/${syn.length}  lago ${syn.filter((r) => r.signs.lagophthalmos).length}/${syn.length}`);
const retry = {};
for (const r of rows) for (const [s, v] of Object.entries(r.val)) if (v !== 'ok') retry[`${s}:${v}`] = (retry[`${s}:${v}`] || 0) + 1;
console.log('step problems (would ask to retry):', JSON.stringify(retry));
const q = {};
for (const r of rows) for (const [s, v] of Object.entries(r.qIssues)) if (v) q[`${s}:${v}`] = (q[`${s}:${v}`] || 0) + 1;
console.log('frame quality refusals:', JSON.stringify(q));
const lab = (n) => (LABELS.gap_visible.includes(n) ? 1 : LABELS.uncertain.includes(n) ? null : 0);
const R2 = rows.filter((r) => r.features.measured && Object.keys(r.features.measured).length);
const gp = R2.filter((r) => lab(r.name) === 1), gn = R2.filter((r) => lab(r.name) === 0);
console.log(`eye not closing (graded by eye): detected ${gp.filter((r) => r.signs.lagophthalmos).length}/${gp.length}, wrongly flagged on closed eyes ${gn.filter((r) => r.signs.lagophthalmos).length}/${gn.length}`);
console.log('\nHEALTHY detail:');
for (const r of N) console.log(r.name.padEnd(12), r.level.padEnd(6), r.findings.join(','), JSON.stringify(Object.fromEntries(['closeGentleWorst', 'scleraWorst', 'closeTightWorst', 'blinkScoreMin', 'smileAsym', 'browAsym', 'browOIMin'].map((k) => [k, r.features[k]]))));
if (outIdx > 0) writeFileSync(process.argv[outIdx + 1], JSON.stringify(rows, null, 1));
