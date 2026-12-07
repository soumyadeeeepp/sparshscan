#!/usr/bin/env node
// Train the shared starting model from one or more data exports.
//
//   node tools/train_model.mjs private-data/phone1.json private-data/phone2.json
//   node tools/train_model.mjs private-data/*.json --out model/model.json
//
// The data exports contain health information: keep them in private-data/
// (ignored by git). The output model.json contains only numbers and is safe
// to commit. With no input files it writes the expert-rules starting model.

import { readFileSync, writeFileSync } from 'node:fs';
import { retrain, defaultModel, labelledRecords } from '../js/learner.js';
import { DEFAULT_THRESHOLDS } from '../js/config.js';

const args = process.argv.slice(2);
let out = 'model/model.json';
const files = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out') out = args[++i];
  else files.push(args[i]);
}

const byId = new Map();
for (const f of files) {
  const d = JSON.parse(readFileSync(f, 'utf8'));
  if (d.format !== 'sparshscan-data' || !Array.isArray(d.records)) {
    console.error(`${f}: not a SparshScan data export`);
    process.exit(1);
  }
  for (const r of d.records) {
    const old = byId.get(r.id);
    if (!old || (r.updatedAt || r.createdAt || '') > (old.updatedAt || old.createdAt || '')) byId.set(r.id, r);
  }
}
const records = [...byId.values()];
const model = retrain(records, defaultModel());
writeFileSync(out, `${JSON.stringify(model, null, 2)}\n`);

const lab = labelledRecords(records);
const pct = (v) => (typeof v === 'number' ? `${Math.round(v * 100)}%` : '-');
console.log(`Scans: ${records.length} total, ${lab.length} confirmed (${model.trainedOn.pos} leprosy, ${model.trainedOn.neg} not leprosy)`);
console.log(`Learned model active: ${model.active ? 'yes' : 'no (needs more confirmed scans)'}`);
const ev = model.evaluation;
if (ev && !ev.insufficient) {
  console.log(`\nHonest accuracy (${ev.method}):`);
  console.log(`  Sensitivity: ${pct(ev.sensitivity)}  (${ev.tp}/${ev.tp + ev.fn} leprosy cases flagged)`);
  console.log(`  Specificity: ${pct(ev.specificity)}  (${ev.tn}/${ev.tn + ev.fp} non-leprosy cleared)`);
  for (const [s, v] of Object.entries(ev.perSign)) {
    if (v.n) console.log(`  ${s.padEnd(15)} sens ${pct(v.sensitivity)} (${v.tp}/${v.tp + v.fn})  spec ${pct(v.specificity)} (${v.tn}/${v.tn + v.fp})`);
  }
} else {
  console.log('\nNot enough confirmed scans to measure accuracy yet.');
}
console.log('\nThresholds:');
for (const k of Object.keys(DEFAULT_THRESHOLDS)) {
  const th = model.thresholds[k];
  const L = th.learned;
  console.log(`  ${k.padEnd(18)} ${String(DEFAULT_THRESHOLDS[k].value).padEnd(6)} -> ${th.value}${L ? `  (${L.method}, ${L.nPos} with sign / ${L.nNeg} without)` : ''}`);
}
console.log(`\nWrote ${out}`);
