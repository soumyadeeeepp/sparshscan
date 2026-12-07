// Builds the record that is saved for one screening.
// Only numbers and answers are kept: never photos, video, landmarks or a name.

import { APP_VERSION } from './config.js';
import { assess, totalLabelled } from './learner.js';
import { referralPlan } from './scoring.js';

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

/** c = { id, code, age, sex, faceScanned, scanMode, features, answers } */
export function buildRecord(c, model, now = new Date()) {
  const record = {
    id: c.id,
    createdAt: now.toISOString(),
    appVersion: APP_VERSION,
    code: c.code || '',
    age: c.age ?? null,
    sex: c.sex ?? null,
    faceScanned: !!c.faceScanned,
    scanMode: c.faceScanned ? c.scanMode || 'video' : null,
    features: c.features || { measured: {} },
    answers: c.answers || {},
    label: null,
  };
  const out = assess(model, record);
  record.result = {
    level: out.level,
    ruleLevel: out.rules.level,
    rulePoints: out.rules.points,
    prob: finite(out.prob) ? Math.round(out.prob * 1000) / 1000 : null,
    modelLabelled: totalLabelled(model),
  };
  const plan = referralPlan(out.level, out.rules, now);
  record.followUp = plan.kind === 'none' ? null : { kind: plan.kind, eye: plan.eye, due: plan.due, status: 'open' };
  return { record, out, plan };
}
