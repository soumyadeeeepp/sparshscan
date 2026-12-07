// Sign detectors + expert rules. The thresholds come from the current model
// (learner.js), so they improve as confirmed scans are added.

import { RULE_POINTS, LEVELS, WEAKNESS_ALONE, BLINK_NEEDS_OPEN } from './config.js';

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
  // Tuned on real faces (MEEI standard set): the difference in closure between
  // the two eyes and how open the worse eye stays separate open from closed eyes;
  // the white-of-the-eye pixel reading does not (bright eyelid skin looks white),
  // so it is recorded as supporting evidence only.
  const lag = signs.lagophthalmos;
  const asymBad = isAbnormal(f.closeGentleAsym, T.closeGentleAsym);
  const worstBad = isAbnormal(f.closeGentleWorst, T.closeGentleWorst);
  const blinkBad = isAbnormal(f.blinkScoreMin, T.blinkScoreMin);
  lag.measured = asymBad !== null || worstBad !== null || blinkBad !== null || !!f.operatorConfirmedTried;
  if (asymBad) lag.evidence.push('closeGentleAsym');
  if (worstBad) lag.evidence.push('closeGentleWorst');
  const blinkCounts = !!blinkBad && typeof f.closeGentleWorst === 'number' && f.closeGentleWorst >= BLINK_NEEDS_OPEN;
  if (blinkCounts) lag.evidence.push('blinkScoreMin');
  if (isAbnormal(f.scleraWorst, T.scleraWorst)) lag.evidence.push('scleraWorst');
  const tightBad = isAbnormal(f.closeTightWorst, T.closeTightWorst);
  if (tightBad) lag.evidence.push('closeTightWorst');
  if (f.operatorConfirmedTried) lag.evidence.push('operatorConfirmed');
  lag.flag = !!asymBad || !!worstBad || blinkCounts || !!f.operatorConfirmedTried;
  lag.severe = lag.flag && !!tightBad;
  lag.side = lag.flag ? f.closeGentleWorstSide || null : null;
  if (lag.flag && f.operatorConfirmedTried && !asymBad && !worstBad && !blinkCounts) lag.side = 'both';

  // One side of the face weaker: smile AND eyebrow raise weaker on the same side
  // (as in a facial nerve palsy), or one of them very uneven on its own.
  // Healthy faces in the MEEI set each had at most one movement uneven.
  const fw = signs.facialWeakness;
  const sm = isAbnormal(f.smileAsym, T.smileAsym);
  const br = isAbnormal(f.browAsym, T.browAsym);
  fw.measured = sm !== null || br !== null;
  const paired = !!(sm && br && f.smileWeakSide && f.smileWeakSide === f.browWeakSide);
  const smAlone = typeof f.smileAsym === 'number' && f.smileAsym >= WEAKNESS_ALONE.smileAsym;
  const brAlone = typeof f.browAsym === 'number' && f.browAsym >= WEAKNESS_ALONE.browAsym;
  if (sm) fw.evidence.push('smileAsym');
  if (br) fw.evidence.push('browAsym');
  fw.flag = paired || smAlone || brAlone;
  fw.side = fw.flag ? (paired || smAlone ? f.smileWeakSide : f.browWeakSide) || null : null;

  // Outer eyebrow loss. The camera reading of eyebrow density did not separate
  // healthy from thin eyebrows on real faces (natural tapering, threading, light),
  // so this sign now comes from the question; the camera value is kept for the record.
  const md = signs.madarosis;
  md.measured = answers.eyebrowLoss === 'yes' || answers.eyebrowLoss === 'no';
  if (answers.eyebrowLoss === 'yes') {
    md.flag = true;
    md.evidence.push('reported');
    md.side = 'both';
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
    if (signs.madarosis.flag) add('f_eyebrow_loss', 'medium', P.madarosisReported);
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
