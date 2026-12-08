// Prototype views: Demo patients, Failure Lab, Learning Lab, Follow-ups, About.
// Every result shown here is computed by the real SparshScan code.

import { t, getLang } from './i18n.js';
import { DEFAULT_THRESHOLDS, STEPS, APP_VERSION, QUALITY, MEDIAPIPE } from './config.js';
import { summarizeStep, computeFeatures, validateStep } from './features.js';
import { isAbnormal, referralPlan } from './scoring.js';
import { assess, retrain, defaultModel, trainModel, totalLabelled } from './learner.js';
import { analyzePhoto, drawLandmarks } from './scan.js';
import { loadImageFile, inArtifact } from './platform.js';
import { frameQuality, toPx } from './metrics.js';
import { QUESTIONS, optionKey } from './questions.js';
import { buildRecord } from './record.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const fmt = (v, d = 2) => (finite(v) ? v.toFixed(d) : '–');
const pct = (v) => (finite(v) ? `${Math.round(v * 100)}%` : '–');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const locale = () => (getLang() === 'hi' ? 'hi-IN' : 'en-IN');
export const fmtDate = (iso) => {
  try {
    return new Date(iso).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return String(iso).slice(0, 10);
  }
};

// ---------------------------------------------------------------- shared
let prePromise = null;
export function loadPrecomputed() {
  if (!prePromise) {
    prePromise = fetch('demo/precomputed.json')
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  }
  return prePromise;
}

export function referralHTML(plan) {
  if (!plan || plan.kind === 'none') return `<p>${t('ref_none')}</p>`;
  const date = fmtDate(plan.due);
  return `<p><strong>${t(plan.kind === 'urgent' ? 'ref_urgent' : 'ref_checkup', { d: plan.days, date })}</strong></p>
    ${plan.eye ? `<p class="note danger small">${t('ref_eye')}</p>` : ''}
    <p class="muted small">${t('ref_owner')}</p>`;
}

// [label, feature, scored]. Unscored readings are shown for the record only
// (they did not separate healthy from abnormal on real faces).
const MEASURES = [
  ['m_closeGentle', 'closeGentleWorst', true],
  ['m_closeAsym', 'closeGentleAsym', true],
  ['m_blinkScore', 'blinkScoreMin', true],
  ['m_closeTight', 'closeTightWorst', true],
  ['m_smileAsym', 'smileAsym', true],
  ['m_browAsym', 'browAsym', true],
  ['m_sclera', 'scleraWorst', false],
  ['m_browOI', 'browOIMin', false],
];

function barsHTML(f, T) {
  return MEASURES.map(([label, key, scored]) => {
    const th = T[key];
    const v = f[key];
    const bad = scored && isAbnormal(v, th);
    const fill = finite(v) ? Math.max(2, Math.min(100, (v / (th.value * 2)) * 100)) : 0;
    const limit = scored ? `${th.dir === 'above' ? '≤' : '≥'} ${fmt(th.value, 2)}` : `(${t('not_scored')})`;
    return `<div class="mbar ${bad ? 'bad' : ''} ${finite(v) && scored ? '' : 'na'}">
      <div class="mbar-label">${t(label)}</div>
      <div class="mbar-track"><div class="mbar-fill" style="width:${fill}%"></div><div class="mbar-mark"></div></div>
      <div class="mbar-val">${fmt(v, 2)} <span class="muted">${limit}</span></div>
    </div>`;
  }).join('');
}

function answersHTML(answers) {
  const rows = QUESTIONS.filter((q) => answers[q.id] && answers[q.id] !== 'no').map(
    (q) => `<li><span class="muted">${t(`q_${q.id}`)}</span> → <strong>${t(optionKey(q, answers[q.id]))}</strong></li>`,
  );
  return rows.length ? `<ul class="answers">${rows.join('')}</ul>` : `<p class="muted">${t('demo_all_no')}</p>`;
}

function findingsWithPoints(findings) {
  if (!findings.length) return `<p class="muted">${t('demo_no_rules')}</p>`;
  const order = { high: 0, medium: 1, info: 2 };
  return `<ul class="findings">${findings
    .slice()
    .sort((a, b) => order[a.sev] - order[b.sev])
    .map(
      (f) =>
        `<li class="sev-${f.sev}">${f.points ? `<span class="pts">+${f.points}</span> ` : ''}${esc(
          t(f.key, { side: t(`side_${f.vars && f.vars.side ? f.vars.side : 'null'}`) }),
        )}</li>`,
    )
    .join('')}</ul>`;
}

// ---------------------------------------------------------------- demo patients
const FACESETS = {
  healthy: { baseline: 'open.png', gentle: 'gentle.png', tight: 'tight.png', brows: 'brows.png', smile: 'smile.png' },
  lago: { baseline: 'open.png', gentle: 'lago_gentle.png', tight: 'lago_tight.png', brows: 'brows.png', smile: 'smile.png' },
  palsy: { baseline: 'open.png', gentle: 'gentle.png', tight: 'tight.png', brows: 'palsy_brows.png', smile: 'palsy_smile.png' },
  madarosis: { baseline: 'madarosis_open.png', gentle: 'gentle.png', tight: 'tight.png', brows: 'brows.png', smile: 'smile.png' },
};
const NO = {
  patch: 'no', numbness: 'no', weakness: 'no', painlessWounds: 'no', nerveThick: 'no', nodules: 'no', nasal: 'no',
  eyeSymptoms: 'no', contact: 'no', eyebrowLoss: 'no', priorFacialPalsy: 'no', previouslyTreated: 'no',
};
export const PERSONAS = [
  { id: 'kavita', set: 'healthy', answers: { ...NO } },
  {
    id: 'ramesh',
    set: 'lago',
    answers: { ...NO, patch: 'yes', patchSensation: 'reduced', numbness: 'yes', nerveThick: 'untested', eyeSymptoms: 'yes', contact: 'unsure' },
  },
  { id: 'salma', set: 'palsy', answers: { ...NO, weakness: 'yes' } },
  { id: 'bhola', set: 'madarosis', answers: { ...NO, nodules: 'yes', nasal: 'yes', contact: 'yes', eyebrowLoss: 'yes' } },
];

const demo = { personaId: 'ramesh', running: false, result: null };

export function renderDemo(root, ctx) {
  root.innerHTML = `
    <h2>${t('demo_title')}</h2>
    <p class="muted small">${t('demo_intro')}</p>
    <h3 class="sub">${t('demo_choose')}</h3>
    <div class="persona-grid">
      ${PERSONAS.map(
        (p) => `<button class="persona ${p.id === demo.personaId ? 'selected' : ''}" data-action="demo-pick" data-id="${p.id}">
          <img src="demo/faces/${FACESETS[p.set].baseline}" alt="" width="96" height="72" loading="lazy">
          <span class="pname">${t(`p_${p.id}_name`)}</span>
          <span class="pstory">${t(`p_${p.id}_story`)}</span>
          <span class="ptag">${t('demo_sample_tag')}</span>
        </button>`,
      ).join('')}
    </div>
    <button class="btn primary big" data-action="demo-run" ${demo.running ? 'disabled' : ''}>${
      demo.result && demo.result.personaId === demo.personaId ? t('demo_again') : t('demo_run')
    }</button>
    <div id="demo-stage"></div>
    <div id="demo-behind"></div>`;
  if (demo.result && demo.result.personaId === demo.personaId) {
    renderStage(root.querySelector('#demo-stage'), demo.result.personaId, demo.result.mode, demo.result.drawn);
    renderBehind(root.querySelector('#demo-behind'), demo.result);
  }
  void ctx;
}

export function pickPersona(root, ctx, id) {
  if (demo.running) return;
  demo.personaId = id;
  renderDemo(root, ctx);
}

function renderStage(stage, personaId, mode, drawn) {
  const p = PERSONAS.find((x) => x.id === personaId);
  stage.innerHTML = `<div class="demo-steps">${STEPS.map(
    (s, i) => `<figure class="dstep ${drawn ? 'done' : ''}" data-i="${i}">
      ${drawn && drawn[i] ? `<img src="${drawn[i]}" alt="">` : `<img src="demo/faces/${FACESETS[p.set][s.id]}" alt="">`}
      <figcaption>${t(`photo_short_${s.id}`)}</figcaption></figure>`,
  ).join('')}</div>
  <p class="status small" id="demo-status">${mode ? t(mode === 'live' ? 'demo_live' : 'demo_fallback') : t('demo_running')}</p>`;
}

export async function runDemo(root, ctx) {
  if (demo.running) return;
  const p = PERSONAS.find((x) => x.id === demo.personaId);
  demo.running = true;
  demo.result = null;
  renderDemo(root, ctx);
  const stage = root.querySelector('#demo-stage');
  renderStage(stage, p.id, null, null);
  const pre = await loadPrecomputed();
  let mode = 'live';
  const summaries = {};
  const drawn = [];
  for (let i = 0; i < STEPS.length; i++) {
    const step = STEPS[i];
    const cell = stage.querySelector(`.dstep[data-i="${i}"]`);
    if (cell) cell.classList.add('active');
    try {
      const blob = await (await fetch(`demo/faces/${FACESETS[p.set][step.id]}`)).blob();
      const canvas = await loadImageFile(blob, 640);
      if (mode === 'live') {
        try {
          const out = await analyzePhoto(canvas, step.id);
          if (!out.frame.face) throw new Error('no face');
          summaries[step.id] = summarizeStep(step.id, [out.frame], [out.frame], null);
          const c = document.createElement('canvas');
          c.width = canvas.width;
          c.height = canvas.height;
          const g = c.getContext('2d');
          g.drawImage(canvas, 0, 0);
          drawLandmarks(g, out.P, out.frame.quality, canvas.width);
          drawn[i] = c.toDataURL('image/jpeg', 0.85);
        } catch {
          mode = 'pre';
        }
      }
    } catch {
      mode = 'pre';
    }
    if (cell) {
      if (drawn[i]) cell.querySelector('img').src = drawn[i];
      cell.classList.remove('active');
      cell.classList.add('done');
    }
    await sleep(300);
  }
  const S = mode === 'live' ? summaries : pre && pre.summaries[p.set];
  const status = stage.querySelector('#demo-status');
  if (!S) {
    if (status) status.textContent = t('model_failed');
    demo.running = false;
    return;
  }
  const features = computeFeatures(S);
  const model = ctx.getModel();
  const record = { faceScanned: true, features, answers: p.answers };
  const out = assess(model, record);
  demo.result = { personaId: p.id, mode, drawn: mode === 'live' ? drawn : null, features, answers: p.answers, out, model, at: new Date().toISOString() };
  demo.running = false;
  renderDemo(root, ctx);
  const behind = root.querySelector('#demo-behind');
  if (behind) behind.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderBehind(el, R) {
  const { out, features: f, answers, mode, model } = R;
  const plan = referralPlan(out.level, out.rules, new Date(R.at));
  const chips = [
    t('consent_title'),
    ...STEPS.map((s) => t(`photo_short_${s.id}`)),
    t('q_title'),
    t('demo_rules'),
    t('demo_model'),
    t('demo_final'),
  ];
  const modelText = model.active && finite(out.prob)
    ? t('model_prob', { p: Math.round(out.prob * 100), n: totalLabelled(model) })
    : t('model_off_short');
  const audit = [
    t('audit_consent'),
    t('audit_steps', { n: STEPS.length, mode: t(mode === 'live' ? 'mode_live' : 'mode_pre') }),
    t('audit_quality'),
    t('audit_rules', { v: APP_VERSION, p: out.rules.points }),
    t('audit_model', { m: modelText }),
    t('audit_result', { level: t(`lvl_${out.level}`) }),
    ...(plan.kind !== 'none' ? [t('audit_referral', { date: fmtDate(plan.due) })] : []),
  ];
  const time = new Date(R.at);
  el.innerHTML = `
    <section class="behind">
      <h3>${t('demo_behind')}</h3>
      <div class="chips">${chips.map((c) => `<span class="chip">✓ ${esc(c)}</span>`).join('')}</div>
      <div class="behind-grid">
        <div class="card">
          <h4>${t('demo_measures')}</h4>
          ${barsHTML(f, model.thresholds)}
        </div>
        <div class="card">
          <h4>${t('demo_answers')}</h4>
          ${answersHTML(answers)}
          <h4>${t('demo_rules')}</h4>
          ${findingsWithPoints(out.rules.findings)}
          <p class="small">${out.rules.cardinal ? `<strong>${t('demo_cardinal')}</strong>` : t('demo_points', { p: out.rules.points })}</p>
          <h4>${t('demo_model')}</h4>
          <p class="small">${esc(modelText)}</p>
        </div>
      </div>
      <div class="level ${out.level}">
        <div class="level-title">${t('demo_final')}: ${t(`level_${out.level}`)}</div>
        ${out.rules.urgentEye ? `<p>${t('urgent_eye')}</p>` : ''}
      </div>
      <div class="card"><h4>${t('demo_next')}</h4>${referralHTML(plan)}</div>
      <details class="card"><summary>${t('demo_audit')}</summary>
        <ol class="audit">${audit
          .map((a, i) => `<li><time>${new Date(time.getTime() + i * 1000).toLocaleTimeString(locale())}</time> ${esc(a)}</li>`)
          .join('')}</ol>
      </details>
    </section>`;
}

// ---------------------------------------------------------------- simulated data (Learning Lab, Failure Lab)
function rng(seed) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}
function gauss(r) {
  return Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
}
let simId = 0;
// Simulated measurements follow the ranges measured on real faces in the MEEI
// facial palsy standard set (tools/meei_eval.mjs): healthy eyes close to 0.05-0.16
// of their open height; eyes that do not close stay at 0.16-0.81.
export function simHealthy(r) {
  return {
    id: `sim_h${simId++}`,
    createdAt: '2026-01-01T00:00:00Z',
    faceScanned: true,
    features: {
      closeGentleWorst: 0.07 + 0.04 * Math.abs(gauss(r)),
      closeGentleAsym: Math.abs(0.035 * gauss(r)),
      scleraWorst: Math.abs(0.4 * gauss(r)),
      blinkScoreMin: 0.68 + 0.07 * gauss(r),
      closeTightWorst: 0.14 + 0.05 * Math.abs(gauss(r)),
      smileAsym: Math.abs(0.08 * gauss(r)),
      browAsym: Math.abs(0.09 * gauss(r)),
      browOIMin: 0.4 + 0.2 * gauss(r),
      browRefOk: true,
      smileWeakSide: r() < 0.5 ? 'R' : 'L',
      browWeakSide: r() < 0.5 ? 'R' : 'L',
    },
    answers: { patch: 'no', numbness: r() < 0.1 ? 'yes' : 'no' },
    label: { status: 'healthy', signs: {} },
  };
}
export function simPatient(r) {
  const lago = r() < 0.55;
  const face = lago ? 'lago' : r() < 0.5 ? 'palsy' : 'brows';
  return {
    id: `sim_p${simId++}`,
    createdAt: '2026-01-01T00:00:00Z',
    faceScanned: true,
    features: {
      closeGentleWorst: lago ? 0.25 + 0.2 * Math.abs(gauss(r)) : 0.1 + 0.05 * Math.abs(gauss(r)),
      closeGentleAsym: lago ? 0.16 + 0.12 * Math.abs(gauss(r)) : Math.abs(0.04 * gauss(r)),
      scleraWorst: Math.abs((lago ? 1.0 : 0.4) * gauss(r)),
      blinkScoreMin: lago ? 0.4 + 0.12 * gauss(r) : 0.66 + 0.07 * gauss(r),
      closeTightWorst: lago ? 0.3 + 0.15 * Math.abs(gauss(r)) : 0.15,
      smileAsym: face === 'palsy' ? 0.45 + 0.15 * Math.abs(gauss(r)) : Math.abs(0.1 * gauss(r)),
      browAsym: face === 'palsy' ? 0.5 + 0.15 * Math.abs(gauss(r)) : Math.abs(0.1 * gauss(r)),
      browOIMin: 0.35 + 0.2 * gauss(r),
      browRefOk: true,
      smileWeakSide: 'L',
      browWeakSide: 'L',
    },
    answers: {
      eyebrowLoss: face === 'brows' ? 'yes' : 'no',
      patch: r() < 0.6 ? 'yes' : 'no',
      patchSensation: r() < 0.5 ? 'reduced' : 'normal',
      numbness: r() < 0.55 ? 'yes' : 'no',
    },
    label: { status: 'leprosy', signs: { lagophthalmos: lago } },
  };
}

// ---------------------------------------------------------------- Failure Lab
async function headOk(path) {
  try {
    const r = await fetch(new URL(path, document.baseURI).href, { method: 'HEAD', cache: 'no-store' });
    return r.ok;
  } catch {
    return false;
  }
}

export function labCases(pre, env = {}) {
  const M = defaultModel();
  const lvl = (o) => t(`lvl_${o.level}`);
  const S = pre.summaries;
  const H = computeFeatures(S.healthy);
  const W = pre.frame.w;
  const Hh = pre.frame.h;
  const P0 = toPx(pre.openLandmarks.map(([x, y]) => ({ x, y })), W, Hh);
  const clone = (o) => JSON.parse(JSON.stringify(o));
  return [
    {
      id: 'shaped',
      run: () => {
        const f = { ...H, browOI_R: 0.05, browOI_L: 0.06, browOIMin: 0.05, browRefOk: true };
        const o = assess(M, { faceScanned: true, features: f, answers: { eyebrowLoss: 'no' } });
        return { pass: !o.signs.madarosis.flag && o.level === 'low', text: t('chk_skipped', { level: lvl(o) }) };
      },
    },
    {
      id: 'palsy',
      run: () => {
        const o = assess(M, { faceScanned: true, features: computeFeatures(S.palsy), answers: { priorFacialPalsy: 'yes' } });
        const note = o.rules.findings.some((x) => x.key === 'f_confounder_palsy');
        return { pass: o.signs.facialWeakness.flag && note && o.level !== 'low', text: t('chk_note', { level: lvl(o) }) };
      },
    },
    {
      id: 'effort',
      run: () => {
        const B = S.healthy.baseline;
        const weak = { ...clone(B), step: 'smile' };
        const v = validateStep('smile', weak, B, 1);
        const f = computeFeatures({ ...S.healthy, smile: weak });
        return { pass: v.reason === 'smileEffort' && f.smileAsym === null, text: t('chk_retry', { reason: t('retry_smileEffort') }) };
      },
    },
    {
      id: 'eyes',
      run: () => {
        const B = S.healthy.baseline;
        const g = { ...clone(B), step: 'gentle' };
        const v = validateStep('gentle', g, B, 1);
        const f = { ...computeFeatures({ ...S.healthy, gentle: g }), operatorConfirmedTried: true };
        const o = assess(M, { faceScanned: true, features: f, answers: {} });
        const side = o.signs.lagophthalmos.side || 'null';
        return { pass: v.reason === 'eyesOpen' && o.signs.lagophthalmos.flag, text: t('chk_flag', { side: t(`side_${side}`) }) };
      },
    },
    {
      id: 'glare',
      run: () => {
        const f = { ...H, scleraWorst: 1.8, scleraWorstSide: 'R', scleraTightWorst: 1.4 };
        const o = assess(M, { faceScanned: true, features: f, answers: {} });
        return { pass: !o.signs.lagophthalmos.flag && o.level === 'low', text: t('chk_glare', { level: lvl(o) }) };
      },
    },
    {
      id: 'light',
      run: () => {
        const q = frameQuality(P0, W, Hh, { lum: 40, sat: 0.4, balance: 0.42 }, QUALITY);
        return { pass: q.ok && !q.pixelOk && q.issues.includes('dark') && q.issues.includes('uneven'), text: t('chk_pixel') };
      },
    },
    {
      id: 'far',
      run: () => {
        const small = P0.map((p) => ({ x: W / 2 + (p.x - W / 2) * 0.25, y: Hh / 2 + (p.y - Hh / 2) * 0.25 }));
        const a = (20 * Math.PI) / 180;
        const tilt = P0.map((p) => ({
          x: W / 2 + (p.x - W / 2) * Math.cos(a) - (p.y - Hh / 2) * Math.sin(a),
          y: Hh / 2 + (p.x - W / 2) * Math.sin(a) + (p.y - Hh / 2) * Math.cos(a),
        }));
        const q1 = frameQuality(small, W, Hh, null, QUALITY);
        const q2 = frameQuality(tilt, W, Hh, null, QUALITY);
        return {
          pass: q1.issues.includes('tooFar') && q2.issues.includes('tilt') && frameQuality(P0, W, Hh, null, QUALITY).ok,
          text: t('chk_quality', { issues: `${t('q_tooFar')} · ${t('q_tilt')}` }),
        };
      },
    },
    {
      id: 'camera',
      run: () => {
        const nav = typeof navigator === 'undefined' ? {} : navigator;
        const photo = (env.inArtifact || inArtifact)() || !(nav.mediaDevices && nav.mediaDevices.getUserMedia);
        return { pass: true, text: t('chk_photo', { mode: t(photo ? 'chk_photo_photo' : 'chk_photo_live') }) };
      },
    },
    {
      id: 'offline',
      run: async () => {
        const probe = env.headOk || headOk;
        const local = (await probe(MEDIAPIPE.model)) || (await probe(MEDIAPIPE.modelB64));
        return { pass: local, text: t('chk_offline', { where: t(local ? 'chk_offline_local' : 'chk_offline_web') }) };
      },
    },
    {
      id: 'cardinal',
      run: () => {
        const o = assess(M, { faceScanned: true, features: H, answers: { patch: 'yes', patchSensation: 'none' } });
        return { pass: o.level === 'high' && o.rules.cardinal, text: t('chk_level', { level: lvl(o) }) };
      },
    },
    {
      id: 'model',
      run: () => {
        const base = defaultModel();
        const m = { ...base, active: true, lr: { ...base.lr, bias: -15 } };
        const o = assess(m, { faceScanned: true, features: computeFeatures(S.lago), answers: {} });
        return { pass: o.lrLevel === 'low' && o.level === o.rules.level && o.level !== 'low', text: t('chk_model', { p: Math.round(o.prob * 100), level: lvl(o) }) };
      },
    },
    {
      id: 'unconf',
      run: () => {
        const r = rng(7);
        const recs = [...Array.from({ length: 12 }, () => simHealthy(r)), ...Array.from({ length: 6 }, () => simPatient(r))];
        const a = trainModel(recs, defaultModel());
        const junk = Array.from({ length: 8 }, () => ({ ...simPatient(r), label: null }));
        const b = trainModel([...recs, ...junk], defaultModel());
        const same = JSON.stringify(a.lr) === JSON.stringify(b.lr) && JSON.stringify(a.thresholds) === JSON.stringify(b.thresholds);
        return { pass: same, text: t('chk_same', { n: junk.length }) };
      },
    },
    {
      id: 'privacy',
      run: () => {
        const { record: rec } = buildRecord(
          { id: 'demo', code: 'A-12', faceScanned: true, scanMode: 'photo', features: computeFeatures(S.lago), answers: { patch: 'yes' } },
          M,
        );
        const keys = Object.keys(rec);
        const json = JSON.stringify(rec);
        const leaks = keys.filter((k) => /image|photo|video|landmark|pixel|name/i.test(k));
        const small = json.length < 4000 && !/data:image|base64/i.test(json);
        return { pass: leaks.length === 0 && small, text: t('chk_record', { fields: keys.join(', ') }) };
      },
    },
  ];
}

export async function renderLab(root) {
  root.innerHTML = `
    <h2>${t('lab_title')}</h2>
    <p class="muted small">${t('lab_intro')}</p>
    <div id="lab-summary" class="lab-summary"></div>
    <div id="lab-grid" class="lab-grid"></div>`;
  const pre = await loadPrecomputed();
  const grid = root.querySelector('#lab-grid');
  if (!pre || !grid) return;
  const cases = labCases(pre);
  let pass = 0;
  let html = '';
  for (const c of cases) {
    let r;
    try {
      r = await c.run();
    } catch (e) {
      r = { pass: false, text: String((e && e.message) || e) };
    }
    if (r.pass) pass++;
    html += `<article class="lab-card ${r.pass ? 'ok' : 'bad'}">
      <div class="lab-head"><h3>${t(`fl_${c.id}_t`)}</h3><span class="badge ${r.pass ? 'low' : 'high'}">${r.pass ? t('lab_pass') : t('lab_fail')}</span></div>
      <p><span class="lab-k">${t('lab_problem')}</span>${t(`fl_${c.id}_p`)}</p>
      <p><span class="lab-k">${t('lab_does')}</span>${t(`fl_${c.id}_d`)}</p>
      <p class="lab-check"><span class="lab-k">${t('lab_check')}</span><code>${esc(r.text)}</code></p>
    </article>`;
  }
  grid.innerHTML = html;
  const sum = root.querySelector('#lab-summary');
  if (sum) {
    sum.textContent = t('lab_summary', { n: pass, m: cases.length });
    sum.className = `lab-summary ${pass === cases.length ? 'ok' : 'bad'}`;
  }
}

// ---------------------------------------------------------------- Learning Lab
const lab = { recs: [], history: [], rand: rng(2026), model: null };

export function learnAdd(kind) {
  const r = lab.rand;
  if (kind === 'healthy') for (let i = 0; i < 10; i++) lab.recs.push(simHealthy(r));
  if (kind === 'patients') for (let i = 0; i < 5; i++) lab.recs.push(simPatient(r));
  if (kind === 'unconfirmed') for (let i = 0; i < 5; i++) lab.recs.push({ ...(r() < 0.5 ? simHealthy(r) : simPatient(r)), label: null });
  if (kind === 'reset') {
    lab.recs = [];
    lab.history = [];
    lab.rand = rng(2026);
    lab.model = null;
    return;
  }
  lab.model = retrain(lab.recs, defaultModel());
  const ev = lab.model.evaluation;
  const n = lab.model.trainedOn.labelled;
  if (ev && !ev.insufficient && (!lab.history.length || lab.history[lab.history.length - 1].n !== n)) {
    lab.history.push({ n, sens: ev.sensitivity, spec: ev.specificity });
  }
}

function chartSVG(hist) {
  if (hist.length < 1) return `<p class="muted small">${t('ll_empty')}</p>`;
  const W = 320;
  const H = 150;
  const pad = 26;
  const maxN = Math.max(...hist.map((h) => h.n), 10);
  const x = (n) => pad + ((W - pad - 8) * n) / maxN;
  const y = (v) => H - pad - (H - pad - 10) * v;
  const line = (key) => hist.map((h) => `${x(h.n).toFixed(1)},${y(h[key] ?? 0).toFixed(1)}`).join(' ');
  const dots = (key, cls) => hist.map((h) => `<circle class="${cls}" cx="${x(h.n).toFixed(1)}" cy="${y(h[key] ?? 0).toFixed(1)}" r="3"/>`).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t('ll_chart'))}">
    <line class="axis" x1="${pad}" y1="${y(0)}" x2="${W - 8}" y2="${y(0)}"/>
    <line class="grid" x1="${pad}" y1="${y(0.5)}" x2="${W - 8}" y2="${y(0.5)}"/>
    <line class="grid" x1="${pad}" y1="${y(1)}" x2="${W - 8}" y2="${y(1)}"/>
    <text x="2" y="${y(1) + 4}">100%</text><text x="6" y="${y(0.5) + 4}">50%</text><text x="12" y="${y(0) + 4}">0%</text>
    <text x="${pad}" y="${H - 6}">0</text>
    <text x="${(pad + W - 8) / 2}" y="${H - 6}" text-anchor="middle">${esc(t('ll_axis'))}</text>
    <text x="${W - 8}" y="${H - 6}" text-anchor="end">${maxN}</text>
    <polyline class="l-sens" points="${line('sens')}"/>${dots('sens', 'd-sens')}
    <polyline class="l-spec" points="${line('spec')}"/>${dots('spec', 'd-spec')}
  </svg>
  <p class="legend small"><span class="key sens"></span>${t('hist_sens', { v: '' }).replace(/[:：]\s*$/, '')} <span class="key spec"></span>${t('hist_spec', { v: '' }).replace(/[:：]\s*$/, '')}</p>`;
}

const EXTRA_LABELS = { closeGentleAsym: 'm_closeAsym' };
export function thresholdLabelKey(k) {
  const m = MEASURES.find((x) => x[1] === k);
  return m ? m[0] : EXTRA_LABELS[k] || null;
}

export function renderLearn(root) {
  const m = lab.model;
  const all = lab.recs.length;
  const conf = m ? m.trainedOn.labelled : 0;
  const pos = m ? m.trainedOn.pos : 0;
  const unconf = lab.recs.filter((r) => !r.label).length;
  const ev = m && m.evaluation;
  const rows = Object.keys(DEFAULT_THRESHOLDS)
    .map((k) => {
      const th = m ? m.thresholds[k] : DEFAULT_THRESHOLDS[k];
      const L = th.learned;
      const label = thresholdLabelKey(k);
      return `<tr><td>${label ? t(label) : esc(k)}</td><td>${fmt(DEFAULT_THRESHOLDS[k].value, 2)}</td><td><strong>${fmt(th.value, 3)}</strong></td><td>${
        L ? t(`method_${L.method.replace('-', '_')}`) : t('method_none')
      }</td></tr>`;
    })
    .join('');
  root.innerHTML = `
    <h2>${t('ll_title')}</h2>
    <p class="muted small">${t('ll_intro')}</p>
    <div class="row wrap">
      <button class="btn small" data-action="ll-add" data-kind="healthy">${t('ll_add_healthy')}</button>
      <button class="btn small" data-action="ll-add" data-kind="patients">${t('ll_add_patients')}</button>
      <button class="btn small" data-action="ll-add" data-kind="unconfirmed">${t('ll_add_unconfirmed')}</button>
      <button class="btn small ghost" data-action="ll-add" data-kind="reset">${t('ll_reset')}</button>
    </div>
    <div class="card">
      <p>${t('ll_counts', { c: conf, p: pos, h: conf - pos, u: unconf })}</p>
      <p><strong>${m && m.active ? t('ll_active') : t('ll_inactive')}</strong></p>
      ${all ? '' : `<p class="muted small">${t('ll_empty')}</p>`}
    </div>
    <div class="card">
      <h3>${t('ll_acc')}</h3>
      ${
        ev && !ev.insufficient
          ? `<p class="big-num">${t('hist_sens', { v: `${pct(ev.sensitivity)} (${ev.tp}/${ev.tp + ev.fn})` })}</p>
             <p class="big-num">${t('hist_spec', { v: `${pct(ev.specificity)} (${ev.tn}/${ev.tn + ev.fp})` })}</p>`
          : `<p class="muted small">${t('hist_eval_insufficient')}</p>`
      }
      <h4>${t('ll_chart')}</h4>
      ${chartSVG(lab.history)}
    </div>
    <div class="card">
      <h3>${t('ll_thresholds')}</h3>
      <table class="mtable"><thead><tr><th>${t('m_feature')}</th><th>${t('th_start')}</th><th>${t('th_now')}</th><th>${t('th_method')}</th></tr></thead><tbody>${rows}</tbody></table>
    </div>
    <p class="muted small">${t('ll_sim_note')}</p>`;
}

// ---------------------------------------------------------------- Follow-ups (real scans)
export function followPlan(r) {
  if (r.followUp && r.followUp.due) return r.followUp;
  const level = (r.result && r.result.level) || 'low';
  const days = level === 'high' ? 3 : 14;
  return { due: new Date(new Date(r.createdAt).getTime() + days * 86400000).toISOString(), status: 'open' };
}

export function renderFollow(root, ctx) {
  const now = Date.now();
  const items = ctx.store
    .records()
    .filter((r) => r.result && r.result.level && r.result.level !== 'low')
    .map((r) => {
      const plan = followPlan(r);
      const done = plan.status === 'visited' || (r.label && r.label.status && r.label.status !== 'unknown');
      const overdueDays = Math.floor((now - new Date(plan.due).getTime()) / 86400000);
      return { r, plan, done, overdue: !done && overdueDays > 0, overdueDays };
    })
    .sort((a, b) => Number(a.done) - Number(b.done) || new Date(a.plan.due) - new Date(b.plan.due));
  const open = items.filter((i) => !i.done).length;
  const over = items.filter((i) => i.overdue).length;
  root.innerHTML = `
    <h2>${t('fu_title')}</h2>
    <p class="muted small">${t('fu_intro')}</p>
    ${
      items.length
        ? `<p class="lab-summary ${over ? 'bad' : 'ok'}">${t('fu_counts', { open, over, done: items.length - open })}</p>
           <div class="card">${items
             .map(
               ({ r, plan, done, overdue, overdueDays }) => `<div class="rec">
                 <div class="rec-head"><strong>${esc(r.code) || '—'}</strong><span class="muted small">${esc(fmtDate(r.createdAt))}</span></div>
                 <div class="rec-badges">
                   <span class="badge ${r.result.level}">${t(`lvl_${r.result.level}`)}</span>
                   ${
                     done
                       ? `<span class="badge lab-healthy">${r.label ? t(`lab_short_${r.label.status}`) : t('fu_done')}</span>`
                       : `<span class="badge ${overdue ? 'high' : 'lab-none'}">${overdue ? t('fu_overdue', { d: overdueDays }) : t('fu_due', { date: fmtDate(plan.due) })}</span>`
                   }
                 </div>
                 <div class="rec-actions">
                   ${done ? '' : `<button class="btn small" data-action="fu-visited" data-id="${esc(r.id)}">${t('fu_mark')}</button>`}
                   <button class="btn small" data-action="hist-label" data-id="${esc(r.id)}">${t('fu_confirm')}</button>
                 </div>
               </div>`,
             )
             .join('')}</div>
           <p class="muted small">${t('ref_owner')}</p>`
        : `<p class="card muted">${t('fu_empty')}</p>`
    }`;
}

// ---------------------------------------------------------------- About
export function renderAbout(root) {
  const pillars = ['privacy', 'access', 'offline', 'oversight', 'learning', 'safety'];
  root.innerHTML = `
    <h2>${t('ab_title')}</h2>
    <p>${t('ab_what')}</p>
    <div class="card">
      <h3>${t('ab_how')}</h3>
      <ol class="flow">${[1, 2, 3, 4, 5].map((i) => `<li>${t(`ab_step${i}`)}</li>`).join('')}</ol>
    </div>
    <div class="card">
      <h3>${t('ab_pillars')}</h3>
      <table class="mtable stack"><thead><tr><th>${t('ab_col_pillar')}</th><th>${t('ab_col_where')}</th><th>${t('ab_col_why')}</th></tr></thead>
      <tbody>${pillars
        .map(
          (p) => `<tr><td data-l="${esc(t('ab_col_pillar'))}"><strong>${t(`pl_${p}`)}</strong></td><td data-l="${esc(t('ab_col_where'))}">${t(`pl_${p}_w`)}</td><td data-l="${esc(t('ab_col_why'))}">${t(`pl_${p}_y`)}</td></tr>`,
        )
        .join('')}</tbody></table>
    </div>
    <div class="card">
      <h3>${t('ab_limits')}</h3>
      <ul>${[1, 2, 3].map((i) => `<li>${t(`ab_limit${i}`)}</li>`).join('')}</ul>
    </div>
    <p class="note warn small">${t('disclaimer_short')}</p>
    <p class="muted small center">SparshScan v${APP_VERSION}</p>`;
}
