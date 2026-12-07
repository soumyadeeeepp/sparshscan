// Sign detectors + expert rules. The thresholds come from the current model
// (learner.js), so they improve as confirmed scans are added.

import { RULE_POINTS, LEVELS } from './config.js';

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const LEVEL_ORDER = ['low', 'medium', 'high'];
export const maxLevel = (a, b) => (LEVEL_ORDER.indexOf(a) >= LEVEL_ORDER.indexOf(b) ? a : b);

/** true = abnormal, false = normal, null = not measured */
export function isAbnormal(value, th) {
  if (!th || !finite(value)) return null;
  return th.dir === 'above' ? value > th.value : value < th.value;
}

export function detectSigns(f, T, answers = {}) {
  const signs = {
    lagophthalmos: { flag: false, measured: false, evidence: [], side: null, severe: false },
    facialWeakness: { flag: false, measured: false, evidence: [], side: null },
    madarosis: { flag: false, measured: false, evidence: [], side: null, both: false, skipped: null },
  };

  // Eye not closing fully.
  // Direct visual evidence (white of the eye still visible with the eyes closed)
  // is enough on its own. Landmark geometry and the AI blink score tend to "see"
  // a closed eye even when a thin gap remains (found when testing MediaPipe),
  // so those need two pieces of evidence together.
  const lag = signs.lagophthalmos;
  const scl = isAbnormal(f.scleraWorst, T.scleraWorst);
  if (scl !== null) lag.measured = true;
  if (scl) lag.evidence.push('scleraWorst');
  let geo = 0;
  for (const k of ['closeGentleWorst', 'closeGentleAsym', 'blinkScoreMin']) {
    const a = isAbnormal(f[k], T[k]);
    if (a !== null) lag.measured = true;
    if (a) {
      lag.evidence.push(k);
      geo++;
    }
  }
  const tightBad = isAbnormal(f.closeTightWorst, T.closeTightWorst);
  if (tightBad) {
    lag.evidence.push('closeTightWorst');
    geo++;
  }
  if (f.operatorConfirmedTried) {
    lag.measured = true;
    lag.evidence.push('operatorConfirmed');
  }
  lag.flag = !!scl || geo >= 2 || !!f.operatorConfirmedTried;
  const tightSclera = isAbnormal(f.scleraTightWorst, T.scleraWorst);
  lag.severe = lag.flag && !!(tightBad || tightSclera);
  lag.side = lag.flag ? (scl ? f.scleraWorstSide : f.closeGentleWorstSide) || null : null;
  if (lag.flag && f.operatorConfirmedTried && !scl && geo < 2) lag.side = 'both';

  // One side of the face weaker (smile or eyebrow raise).
  const fw = signs.facialWeakness;
  const sm = isAbnormal(f.smileAsym, T.smileAsym);
  const br = isAbnormal(f.browAsym, T.browAsym);
  fw.measured = sm !== null || br !== null;
  if (sm) fw.evidence.push('smileAsym');
  if (br) fw.evidence.push('browAsym');
  fw.flag = fw.evidence.length > 0;
  fw.side = sm ? f.smileWeakSide : br ? f.browWeakSide : null;

  // Outer eyebrow loss.
  const md = signs.madarosis;
  if (answers.eyebrowShaping === 'yes') md.skipped = 'shaping';
  else if (f.browRefOk === false) md.skipped = 'reference';
  else {
    const r = isAbnormal(f.browOI_R, T.browOIMin);
    const l = isAbnormal(f.browOI_L, T.browOIMin);
    md.measured = r !== null || l !== null;
    if (r) md.evidence.push('browOI_R');
    if (l) md.evidence.push('browOI_L');
    md.flag = !!(r || l);
    md.both = !!(r && l);
    md.side = md.both ? 'both' : r ? 'R' : l ? 'L' : null;
  }
  return signs;
}

/**
 * Expert rules. Returns { level, points, findings[], cardinal, urgentEye }.
 * findings: { key, sev: 'high'|'medium'|'info', vars }
 */
export function ruleScore(signs, a = {}, P = RULE_POINTS, faceScanned = true) {
  let pts = 0;
  let cardinal = false;
  let urgentEye = false;
  const findings = [];
  const add = (key, sev, points = 0, vars = {}) => {
    pts += points;
    findings.push({ key, sev, vars, points });
  };

  // WHO cardinal sign 1: skin patch with definite loss of sensation
  if (a.patch === 'yes' || a.patch === 'unsure') {
    if (a.patchSensation === 'none') {
      cardinal = true;
      add('f_patch_no_sensation', 'high');
    } else if (a.patchSensation === 'reduced') add('f_patch_reduced', 'high', P.patchReducedSensation);
    else if (a.patchSensation === 'untested' || !a.patchSensation) add('f_patch_untested', 'medium', 1);
    else add('f_patch_normal', 'info');
  }
  // WHO cardinal sign 2: thickened nerve WITH sensory loss or weakness
  if (a.nerveThick === 'yes') {
    if (a.numbness === 'yes' || a.weakness === 'yes') {
      cardinal = true;
      add('f_nerve_with_loss', 'high');
    } else add('f_nerve_thick', 'high', P.nerveThick);
  }

  if (signs) {
    const lag = signs.lagophthalmos;
    if (lag.flag) {
      urgentEye = true;
      add(lag.severe ? 'f_lago_severe' : 'f_lago', 'high', P.lagophthalmos, { side: lag.side });
    }
    if (signs.facialWeakness.flag) add('f_facial_weak', 'medium', P.facialWeakness, { side: signs.facialWeakness.side });
    const md = signs.madarosis;
    if (md.flag) add(md.both ? 'f_madarosis_both' : 'f_madarosis_one', 'medium', md.both ? P.madarosisBoth : P.madarosisOne, { side: md.side });
    if (md.skipped === 'shaping') add('f_madarosis_skipped_shaping', 'info');
    if (md.skipped === 'reference') add('f_madarosis_skipped_ref', 'info');
    if ((lag.flag || signs.facialWeakness.flag) && a.priorFacialPalsy === 'yes') add('f_confounder_palsy', 'info');
  }
  if (!faceScanned) add('f_face_not_scanned', 'info');

  if (a.numbness === 'yes') add('f_numbness', 'medium', P.numbness);
  if (a.weakness === 'yes') add('f_weakness', 'medium', P.weakness);
  if (a.painlessWounds === 'yes') add('f_wounds', 'medium', P.painlessWounds);
  if (a.nodules === 'yes') add('f_nodules', 'medium', P.nodules);
  if (a.nasal === 'yes') add('f_nasal', 'info', P.nasal);
  if (a.eyeSymptoms === 'yes') {
    urgentEye = true;
    add('f_eye_symptoms', 'medium', P.eyeSymptoms);
  }
  if (a.contact === 'yes') add('f_contact', 'info', P.contact);
  if (a.previouslyTreated === 'yes') add('f_previously_treated', 'info');

  let level = 'low';
  if (cardinal || pts >= LEVELS.highAt) level = 'high';
  else if (pts >= LEVELS.mediumAt) level = 'medium';
  return { level, points: pts, findings, cardinal, urgentEye };
}

export function levelFromProbability(p, referP) {
  if (!finite(p)) return 'low';
  if (p >= Math.max(0.7, referP)) return 'high';
  if (p >= referP) return 'medium';
  return 'low';
}

/**
 * Who does what by when. level: final level; rules: ruleScore() output.
 * Returns { kind: 'none' | 'checkup' | 'urgent', days, eye, due (ISO date) }.
 */
export function referralPlan(level, rules, from = new Date()) {
  if (level === 'low') return { kind: 'none', days: null, eye: false, due: null };
  const urgent = level === 'high' || !!(rules && rules.urgentEye);
  const days = urgent ? 3 : 14;
  const due = new Date(from.getTime() + days * 86400000).toISOString();
  return { kind: urgent ? 'urgent' : 'checkup', days, eye: !!(rules && rules.urgentEye), due };
}
