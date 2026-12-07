// SparshScan app: screens, flow and wiring.

import { t, setLang, getLang } from './i18n.js';
import { Store, newRecordId, recordsToCSV } from './store.js';
import { defaultModel, isValidModel, retrain, assess, totalLabelled } from './learner.js';
import { visibleQuestions, optionKey, cleanAnswers } from './questions.js';
import { ScanSession } from './scan.js';
import { computeFeatures } from './features.js';
import { isAbnormal } from './scoring.js';
import * as voice from './voice.js';
import { DEFAULT_THRESHOLDS, LEARNING, APP_VERSION, STEPS } from './config.js';

const store = new Store();
let settings = store.settings();
let bundledPrior = defaultModel();
let model = defaultModel();
let session = null;
let cur = null; // the screening in progress
let screen = 'home';

const $ = (s, r = document) => r.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const fmt = (v, d = 2) => (finite(v) ? v.toFixed(d) : '–');
const pct = (v) => (finite(v) ? `${Math.round(v * 100)}%` : '–');
const say = (key, vars) => (settings.voice ? voice.speak(t(key, vars), getLang()) : Promise.resolve());

const SIGNS = ['lagophthalmos', 'facialWeakness', 'madarosis'];
const FEATURE_LABEL = {
  closeGentleWorst: 'm_closeGentle',
  closeGentleAsym: 'm_closeAsym',
  scleraWorst: 'm_sclera',
  blinkScoreMin: 'm_blinkScore',
  closeTightWorst: 'm_closeTight',
  smileAsym: 'm_smileAsym',
  browAsym: 'm_browAsym',
  browOIMin: 'm_browOI',
};

// ---------------------------------------------------------------- model
function currentPrior() {
  const o = store.priorOverride();
  return o && isValidModel(o) ? o : bundledPrior;
}

function relearn() {
  model = retrain(store.records(), currentPrior());
  store.setModel(model);
  return model;
}

async function loadBundledModel() {
  try {
    const r = await fetch('model/model.json', { cache: 'no-store' });
    if (r.ok) {
      const m = await r.json();
      if (isValidModel(m)) return m;
    }
  } catch {
    /* fall back to defaults */
  }
  return defaultModel();
}

function modelStatusHTML() {
  const tr = model.trainedOn || {};
  const lines = [];
  if (!totalLabelled(model)) lines.push(t('model_status_none'));
  else {
    lines.push(t('model_status', { n: tr.labelled || 0, pos: tr.pos || 0, neg: tr.neg || 0 }));
    if (tr.priorLabelled) lines.push(t('model_status_prior', { n: tr.priorLabelled }));
  }
  lines.push(
    model.active
      ? `<strong>${t('model_status_active')}</strong>`
      : t('model_status_waiting', { need: LEARNING.minLabelledForModel, per: LEARNING.minPerClassForModel }),
  );
  return lines.map((l) => `<p>${l}</p>`).join('');
}

// ---------------------------------------------------------------- ui basics
function show(id) {
  if (screen === 'scan' && id !== 'scan') stopSession();
  screen = id;
  document.querySelectorAll('.screen').forEach((s) => {
    s.hidden = s.id !== id;
  });
  window.scrollTo(0, 0);
}

let toastTimer = null;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 3500);
}

function openModal(html) {
  $('#modal-body').innerHTML = html;
  $('#modal').hidden = false;
}
function closeModal() {
  $('#modal').hidden = true;
  $('#modal-body').innerHTML = '';
}

function download(name, text, mime = 'application/json') {
  const blob = new Blob([text], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}

function renderHeader() {
  document.documentElement.lang = getLang();
  $('#hdr-title').textContent = t('app_name');
  $('#hdr-lang').textContent = getLang() === 'hi' ? 'English' : 'हिंदी';
  document.title = `${t('app_name')}`;
}

function rerender() {
  renderHeader();
  const r = { home: renderHome, consent: renderConsent, questions: renderQuestion, result: renderResult, history: renderHistory }[screen];
  if (r) r();
}

// ---------------------------------------------------------------- home
function renderHome() {
  $('#home').innerHTML = `
    <div class="hero">
      <div class="logo" aria-hidden="true">👁️</div>
      <h1>${t('app_name')}</h1>
      <p class="tagline">${t('tagline')}</p>
    </div>
    <p class="note warn">${t('disclaimer_short')}</p>
    <button class="btn primary big" data-action="start">${t('btn_start')}</button>
    <button class="btn big" data-action="history">${t('btn_history')}</button>
    <div class="card settings">
      <label>${t('lang_label')}
        <select id="set-lang">
          <option value="en">English</option>
          <option value="hi">हिंदी</option>
        </select>
      </label>
      <label class="check"><input type="checkbox" id="set-voice" ${settings.voice ? 'checked' : ''}> ${t('voice_label')}</label>
    </div>
    <div class="card small">${modelStatusHTML()}</div>
    <p class="muted small">${t('privacy_note')}</p>
    <p class="muted small center">v${APP_VERSION}</p>`;
  $('#set-lang').value = getLang();
}

// ---------------------------------------------------------------- consent
function renderConsent() {
  const c = cur || {};
  $('#consent').innerHTML = `
    <h2>${t('consent_title')}</h2>
    <p>${t('consent_text')}</p>
    <div class="card">
      <label class="check"><input type="checkbox" id="c-consent" ${c.consent ? 'checked' : ''}> ${t('consent_check')}</label>
      <label class="check"><input type="checkbox" id="c-save" ${c.saveConsent !== false && settings.saveScans ? 'checked' : ''}> ${t('save_check')}</label>
    </div>
    <div class="card form">
      <label>${t('code_label')}<input id="c-code" maxlength="20" autocomplete="off" value="${esc(c.code || '')}"></label>
      <label>${t('age_label')}<input id="c-age" type="number" min="0" max="120" inputmode="numeric" value="${esc(c.age ?? '')}"></label>
      <label>${t('sex_label')}
        <select id="c-sex">
          ${['', 'f', 'm', 'o', 'na'].map((s) => `<option value="${s}" ${c.sex === s ? 'selected' : ''}>${s ? t(`sex_${s}`) : '—'}</option>`).join('')}
        </select>
      </label>
    </div>
    <p id="c-error" class="error" hidden></p>
    <div class="row">
      <button class="btn" data-action="home">${t('btn_back')}</button>
      <button class="btn primary" data-action="consent-continue">${t('btn_continue')}</button>
    </div>`;
}

function readConsent() {
  if (!$('#c-consent').checked) {
    const e = $('#c-error');
    e.textContent = t('consent_required');
    e.hidden = false;
    return false;
  }
  const age = parseInt($('#c-age').value, 10);
  cur = {
    id: newRecordId(),
    consent: true,
    saveConsent: $('#c-save').checked,
    code: $('#c-code').value.trim().slice(0, 20),
    age: Number.isFinite(age) ? age : null,
    sex: $('#c-sex').value || null,
    answers: {},
    qIndex: 0,
    features: null,
    faceScanned: false,
  };
  settings = { ...settings, saveScans: cur.saveConsent };
  store.setSettings({ saveScans: cur.saveConsent });
  return true;
}

// ---------------------------------------------------------------- scan
function renderScan() {
  const mirror = (session ? session.facing : settings.facing || 'user') === 'user';
  $('#scan').innerHTML = `
    <h2>${t('scan_title')}</h2>
    <p class="muted small">${t('scan_intro')}</p>
    <div class="camera-wrap ${mirror ? 'mirror' : ''}" id="camwrap">
      <video id="video" playsinline muted></video>
      <canvas id="overlay"></canvas>
      <div class="guide" aria-hidden="true"></div>
      <div id="countdown" class="countdown" hidden></div>
    </div>
    <div id="quality" class="quality"></div>
    <div id="instruction" class="instruction" hidden></div>
    <div id="scan-status" class="status">${t('loading_model')}</div>
    <div id="progress" class="progress">${STEPS.map(() => '<span class="dot"></span>').join('')}</div>
    <div id="scan-ask" class="ask" hidden></div>
    <label class="camera-select">
      <select id="facing">
        <option value="user">${t('camera_front')}</option>
        <option value="environment">${t('camera_back')}</option>
      </select>
    </label>
    <div class="row">
      <button class="btn primary" data-action="scan-start" id="btn-scan" disabled>${t('btn_start_scan')}</button>
      <button class="btn" data-action="scan-skip" id="btn-skip">${t('btn_skip_scan')}</button>
    </div>`;
  $('#facing').value = mirror ? 'user' : 'environment';
}

function setStatus(text, cls = '') {
  const el = $('#scan-status');
  if (!el) return;
  el.textContent = text;
  el.className = `status ${cls}`;
}

let lastQualityUpdate = 0;
function updateQuality(frame) {
  const now = performance.now();
  if (now - lastQualityUpdate < 250) return;
  lastQualityUpdate = now;
  const el = $('#quality');
  if (!el) return;
  const issues = frame.quality ? frame.quality.issues : ['noFace'];
  const ok = frame.quality && frame.quality.ok;
  el.textContent = ok && !issues.length ? t('q_good') : t(`q_${issues[0] || 'noFace'}`);
  el.className = `quality ${ok ? (issues.length ? 'warn' : 'good') : 'bad'}`;
}

async function startSession() {
  stopSession();
  const facing = settings.facing || 'user';
  session = new ScanSession({ video: $('#video'), canvas: $('#overlay'), facing, onFrame: updateQuality });
  try {
    await session.init();
    setStatus('');
    const b = $('#btn-scan');
    if (b) b.disabled = false;
  } catch (e) {
    const camErr = ['NotAllowedError', 'NotFoundError', 'NotReadableError', 'OverconstrainedError', 'SecurityError'].includes(e && e.name) ||
      (e && e.message === 'no-camera-api');
    setStatus(t(camErr ? 'camera_failed' : 'model_failed'), 'error');
    console.warn('scan init failed', e);
  }
}

function stopSession() {
  if (session) {
    session.stop();
    session = null;
  }
}

function renderProgress(i) {
  document.querySelectorAll('#progress .dot').forEach((d, k) => {
    d.className = `dot ${k < i ? 'done' : k === i ? 'active' : ''}`;
  });
}

async function runScan() {
  if (!session) return;
  voice.unlockAudio();
  const btn = $('#btn-scan');
  btn.textContent = t('btn_stop');
  btn.dataset.action = 'scan-stop';
  $('#btn-skip').disabled = true;
  $('#facing').disabled = true;
  setStatus(t('scan_running'));
  const hooks = {
    progress: (i) => renderProgress(i),
    instruction: (id, phase) => {
      const el = $('#instruction');
      if (!el) return;
      el.hidden = false;
      el.dataset.step = id;
      el.textContent = t(`step_${id}`);
      el.className = `instruction ${phase}`;
    },
    countdown: (n) => {
      const c = $('#countdown');
      if (!c) return;
      c.hidden = n === null;
      c.textContent = n === null ? '' : String(n);
    },
    say: (key) => say(key),
    beep: () => voice.beep(),
    message: async (key) => {
      setStatus(t(key), 'warn');
      await say(key);
      await sleep(900);
      setStatus(t('scan_running'));
    },
    askEyesClosed: () =>
      new Promise((resolve) => {
        const a = $('#scan-ask');
        a.hidden = false;
        a.innerHTML = `<p>${t('ask_eyes_closed')}</p>
          <button class="btn" data-ans="tried">${t('ask_eyes_tried')}</button>
          <button class="btn" data-ans="redo">${t('ask_eyes_redo')}</button>`;
        a.onclick = (e) => {
          const b = e.target.closest('[data-ans]');
          if (!b) return;
          a.hidden = true;
          a.innerHTML = '';
          resolve(b.dataset.ans);
        };
        say('ask_eyes_closed');
      }),
  };
  let results;
  try {
    results = await session.run(hooks);
  } catch (e) {
    if (e && e.message === 'aborted') {
      if (screen === 'scan') {
        renderScan();
        startSession();
      }
      return;
    }
    throw e;
  }
  if (!results.baseline) {
    setStatus(t('baseline_failed'), 'error');
    await say('baseline_failed');
    btn.textContent = t('btn_retry');
    btn.dataset.action = 'scan-start';
    $('#btn-skip').disabled = false;
    $('#facing').disabled = false;
    return;
  }
  cur.steps = results;
  cur.features = computeFeatures(results);
  cur.faceScanned = true;
  setStatus(t('scan_done'), 'good');
  await say('scan_done');
  stopSession();
  cur.qIndex = 0;
  show('questions');
  renderQuestion();
}

// ---------------------------------------------------------------- questions
function renderQuestion() {
  if (!cur) return;
  const qs = visibleQuestions(cur.answers);
  if (cur.qIndex >= qs.length) {
    finish();
    return;
  }
  const q = qs[cur.qIndex];
  const pc = Math.round((cur.qIndex / qs.length) * 100);
  $('#questions').innerHTML = `
    <h2>${t('q_title')}</h2>
    <p class="muted small">${t('q_progress', { i: cur.qIndex + 1, n: qs.length })}</p>
    <div class="bar"><div style="width:${pc}%"></div></div>
    <div class="card question">
      <p class="qtext">${t(`q_${q.id}`)}</p>
      <button class="btn small ghost" data-action="q-speak">${t('btn_speak')}</button>
    </div>
    <div class="options">
      ${q.options
        .map(
          (o) => `<button class="btn option ${cur.answers[q.id] === o ? 'selected' : ''}" data-action="answer" data-q="${q.id}" data-v="${o}">${t(optionKey(q, o))}</button>`,
        )
        .join('')}
    </div>
    <div class="row">
      ${cur.qIndex > 0 ? `<button class="btn" data-action="q-back">${t('btn_back')}</button>` : ''}
    </div>`;
  if (settings.voice) voice.speak(t(`q_${q.id}`), getLang());
}

function finish() {
  const record = {
    id: cur.id,
    createdAt: new Date().toISOString(),
    appVersion: APP_VERSION,
    code: cur.code || '',
    age: cur.age,
    sex: cur.sex,
    faceScanned: !!cur.faceScanned,
    features: cur.features || { measured: {} },
    answers: cur.answers,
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
  cur.saved = false;
  if (settings.saveScans && cur.saveConsent) {
    cur.saved = store.addRecord(record);
    if (!cur.saved) toast(t('storage_full'));
  }
  cur.record = record;
  cur.out = out;
  show('result');
  renderResult();
  say(`level_${out.level}`);
}

// ---------------------------------------------------------------- result
const MEASURE_ROWS = [
  ['m_closeGentle', 'closeGentle_R', 'R', 'closeGentleWorst'],
  ['m_closeGentle', 'closeGentle_L', 'L', 'closeGentleWorst'],
  ['m_closeAsym', 'closeGentleAsym', null, 'closeGentleAsym'],
  ['m_sclera', 'sclera_R', 'R', 'scleraWorst'],
  ['m_sclera', 'sclera_L', 'L', 'scleraWorst'],
  ['m_blinkScore', 'blinkScoreMin', null, 'blinkScoreMin'],
  ['m_gapMm', 'gapMm_R', 'R', null],
  ['m_gapMm', 'gapMm_L', 'L', null],
  ['m_closeTight', 'closeTight_R', 'R', 'closeTightWorst'],
  ['m_closeTight', 'closeTight_L', 'L', 'closeTightWorst'],
  ['m_smileExc', 'smileExc_R', 'R', null],
  ['m_smileExc', 'smileExc_L', 'L', null],
  ['m_smileAsym', 'smileAsym', null, 'smileAsym'],
  ['m_browExc', 'browExc_R', 'R', null],
  ['m_browExc', 'browExc_L', 'L', null],
  ['m_browAsym', 'browAsym', null, 'browAsym'],
  ['m_browOI', 'browOI_R', 'R', 'browOIMin'],
  ['m_browOI', 'browOI_L', 'L', 'browOIMin'],
  ['m_blinkRate', 'blinkRate', null, null],
  ['m_light', 'lightBalance', null, null],
];

function measurementsTable(f, T) {
  const rows = MEASURE_ROWS.map(([label, key, side, thKey]) => {
    const v = f[key];
    const th = thKey ? T[thKey] : null;
    const bad = th ? isAbnormal(v, th) : null;
    const limit = th ? `${th.dir === 'above' ? '≤' : '≥'} ${fmt(th.value, 2)}` : '';
    return `<tr class="${bad ? 'abn' : ''}"><td>${t(label)} ${side ? t(`m_${side}`) : ''}</td><td>${fmt(v, 3)}</td><td>${limit}</td></tr>`;
  }).join('');
  return `<table class="mtable"><thead><tr><th>${t('m_feature')}</th><th>${t('m_value')}</th><th>${t('m_limit')}</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function findingsHTML(findings) {
  const order = { high: 0, medium: 1, info: 2 };
  const list = findings.slice().sort((a, b) => order[a.sev] - order[b.sev]);
  if (!list.length) return `<p>${t('res_no_findings')}</p>`;
  return `<ul class="findings">${list
    .map((f) => `<li class="sev-${f.sev}">${esc(t(f.key, { side: t(`side_${f.vars && f.vars.side ? f.vars.side : 'null'}`) }))}</li>`)
    .join('')}</ul>`;
}

function labelFormHTML(label) {
  const L = label || {};
  const sel = (sign) => {
    const v = L.signs ? L.signs[sign] : null;
    return `<select name="sign-${sign}">
      <option value="" ${v == null ? 'selected' : ''}>${t('opt_notchecked')}</option>
      <option value="yes" ${v === true ? 'selected' : ''}>${t('opt_yes')}</option>
      <option value="no" ${v === false ? 'selected' : ''}>${t('opt_no')}</option>
    </select>`;
  };
  return `<form class="label-form" onsubmit="return false">
    <fieldset><legend>${t('lab_status')}</legend>
      ${['leprosy', 'healthy', 'other', 'unknown']
        .map((s) => `<label class="radio"><input type="radio" name="lab-status" value="${s}" ${L.status === s ? 'checked' : ''}> ${t(`lab_${s}`)}</label>`)
        .join('')}
    </fieldset>
    <fieldset><legend>${t('lab_source')}</legend>
      ${[['doctor', 'src_doctor'], ['health_worker', 'src_hw'], ['self', 'src_self']]
        .map(([v, k]) => `<label class="radio"><input type="radio" name="lab-source" value="${v}" ${L.source === v ? 'checked' : ''}> ${t(k)}</label>`)
        .join('')}
    </fieldset>
    <fieldset><legend>${t('lab_signs')}</legend>
      ${SIGNS.map((s) => `<label class="sign-row"><span>${t(`lab_sign_${s}`)}</span>${sel(s)}</label>`).join('')}
    </fieldset>
  </form>`;
}

function readLabelForm(form) {
  const status = (form.querySelector('input[name="lab-status"]:checked') || {}).value || 'unknown';
  const source = (form.querySelector('input[name="lab-source"]:checked') || {}).value || null;
  const signs = {};
  for (const s of SIGNS) {
    const v = form.querySelector(`select[name="sign-${s}"]`).value;
    signs[s] = v === 'yes' ? true : v === 'no' ? false : null;
  }
  return { status, source, signs, updatedAt: new Date().toISOString() };
}

function renderResult() {
  if (!cur || !cur.record) return;
  const { record } = cur;
  const out = assess(model, record); // re-assess so language changes keep the same logic
  const level = record.result.level;
  const learned =
    model.active && finite(record.result.prob)
      ? t('res_learned', { n: record.result.modelLabelled, p: Math.round(record.result.prob * 100) })
      : t('res_learned_inactive', { n: totalLabelled(model) });
  $('#result').innerHTML = `
    <h2>${t('res_title')}</h2>
    <div class="level ${level}">
      <div class="level-title">${t(`level_${level}`)}</div>
      <p>${t(level === 'low' && out.rules.findings.some((f) => f.sev !== 'info') ? 'level_low_text_signs' : `level_${level}_text`)}</p>
    </div>
    ${out.rules.urgentEye ? `<p class="note danger">${t('urgent_eye')}</p>` : ''}
    <div class="card"><h3>${t('res_findings')}</h3>${findingsHTML(out.rules.findings)}</div>
    <p class="card small">${learned}</p>
    ${record.faceScanned ? `<details class="card"><summary>${t('res_measurements')}</summary>${measurementsTable(record.features, model.thresholds)}</details>` : ''}
    ${
      cur.saved
        ? `<div class="card" id="label-card">
            <h3>${t('res_label_title')}</h3>
            <p class="muted small">${t('res_label_help')}</p>
            ${labelFormHTML((store.getRecord(record.id) || record).label)}
            <button class="btn primary" data-action="save-label" data-id="${record.id}">${t('btn_save')}</button>
          </div>`
        : `<p class="muted small">${t('not_saved')}</p>`
    }
    <div class="row">
      <button class="btn primary" data-action="start">${t('btn_new')}</button>
      <button class="btn" data-action="home">${t('btn_home')}</button>
    </div>
    <p class="muted small">${t('disclaimer_short')}</p>`;
}

function saveLabel(id, form) {
  const label = readLabelForm(form);
  if (!store.updateRecord(id, { label })) {
    toast(t('storage_full'));
    return false;
  }
  relearn();
  toast(t('saved_learned', { n: totalLabelled(model) }));
  return true;
}

// ---------------------------------------------------------------- history
function evalHTML(ev) {
  if (!ev || ev.insufficient) {
    return `<p>${t('hist_eval_insufficient')}</p>`;
  }
  const signRows = SIGNS.map((s) => {
    const v = ev.perSign && ev.perSign[s];
    if (!v || !v.n) return '';
    return `<tr><td>${t(`lab_sign_${s}`)}</td><td>${pct(v.sensitivity)} (${v.tp}/${v.tp + v.fn})</td><td>${pct(v.specificity)} (${v.tn}/${v.tn + v.fp})</td></tr>`;
  }).join('');
  return `
    <p class="big-num">${t('hist_sens', { v: `${pct(ev.sensitivity)} (${ev.tp}/${ev.tp + ev.fn})` })}</p>
    <p class="big-num">${t('hist_spec', { v: `${pct(ev.specificity)} (${ev.tn}/${ev.tn + ev.fp})` })}</p>
    ${signRows ? `<h4>${t('hist_per_sign')}</h4><table class="mtable"><thead><tr><th></th><th>Sens.</th><th>Spec.</th></tr></thead><tbody>${signRows}</tbody></table>` : ''}
    <p class="muted small">${t('hist_eval_note')} (${ev.method})</p>`;
}

function thresholdTable(T) {
  const rows = Object.keys(DEFAULT_THRESHOLDS)
    .map((k) => {
      const th = T[k];
      const L = th.learned;
      const method = L ? t(`method_${L.method.replace('-', '_')}`) : t('method_none');
      return `<tr><td>${t(FEATURE_LABEL[k])}</td><td>${fmt(L ? L.start : DEFAULT_THRESHOLDS[k].value, 2)}</td><td><strong>${fmt(th.value, 3)}</strong></td><td>${method}${L ? ` (${L.nPos}/${L.nNeg})` : ''}</td></tr>`;
    })
    .join('');
  return `<table class="mtable"><thead><tr><th>${t('m_feature')}</th><th>${t('th_start')}</th><th>${t('th_now')}</th><th>${t('th_method')}</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function renderHistory() {
  const recs = store.records().slice().reverse();
  const locale = getLang() === 'hi' ? 'hi-IN' : 'en-IN';
  const list = recs
    .map((r) => {
      const lvl = (r.result && r.result.level) || 'low';
      const date = (() => {
        try {
          return new Date(r.createdAt).toLocaleString(locale);
        } catch {
          return r.createdAt;
        }
      })();
      return `<div class="rec">
        <div class="rec-head"><strong>${esc(r.code) || '—'}</strong><span class="muted small">${esc(date)}</span></div>
        <div class="rec-badges">
          <span class="badge ${lvl}">${t(`lvl_${lvl}`)}</span>
          <span class="badge ${r.label ? `lab-${r.label.status}` : 'lab-none'}">${r.label ? t(`lab_short_${r.label.status}`) : t('hist_unlabelled')}</span>
        </div>
        <div class="rec-actions">
          <button class="btn small" data-action="hist-label" data-id="${esc(r.id)}">${t('hist_label_short')}</button>
          <button class="btn small danger" data-action="hist-delete" data-id="${esc(r.id)}" aria-label="${t('btn_delete')}">${t('btn_delete')}</button>
        </div>
      </div>`;
    })
    .join('');
  $('#history').innerHTML = `
    <h2>${t('hist_title')}</h2>
    <div class="card"><h3>${t('hist_model')}</h3>${modelStatusHTML()}</div>
    <div class="card"><h3>${t('hist_eval')}</h3>${evalHTML(model.evaluation)}</div>
    <details class="card"><summary>${t('hist_thresholds')}</summary>${thresholdTable(model.thresholds)}</details>
    <div class="card"><h3>${t('hist_records', { n: recs.length })}</h3>${recs.length ? list : `<p class="muted">${t('hist_empty')}</p>`}</div>
    <div class="card tools">
      <p class="note warn small">${t('export_warning')}</p>
      <div class="row wrap">
        <button class="btn small" data-action="export-data">${t('btn_export_data')}</button>
        <button class="btn small" data-action="export-csv">${t('btn_export_csv')}</button>
        <button class="btn small" data-action="import-data">${t('btn_import_data')}</button>
      </div>
      <hr>
      <p class="muted small">${t('model_export_note')}</p>
      <div class="row wrap">
        <button class="btn small" data-action="export-model">${t('btn_export_model')}</button>
        <button class="btn small" data-action="import-model">${t('btn_import_model')}</button>
        <button class="btn small" data-action="reset-model">${t('btn_reset_model')}</button>
      </div>
      <hr>
      <button class="btn small danger" data-action="delete-all">${t('btn_delete_all')}</button>
      <input type="file" id="file-data" accept=".json,application/json" hidden>
      <input type="file" id="file-model" accept=".json,application/json" hidden>
    </div>
    <button class="btn" data-action="home">${t('btn_home')}</button>`;
}

// ---------------------------------------------------------------- actions
const actions = {
  home: () => {
    show('home');
    renderHome();
  },
  start: () => {
    cur = null;
    voice.unlockAudio();
    show('consent');
    renderConsent();
  },
  history: () => {
    show('history');
    renderHistory();
  },
  'toggle-lang': () => {
    settings.lang = getLang() === 'hi' ? 'en' : 'hi';
    store.setSettings({ lang: settings.lang });
    setLang(settings.lang);
    rerender();
  },
  'consent-continue': () => {
    if (!readConsent()) return;
    voice.unlockAudio();
    show('scan');
    renderScan();
    startSession();
  },
  'scan-start': () => runScan(),
  'scan-stop': () => {
    if (session) session.aborted = true;
    stopSession();
  },
  'scan-skip': () => {
    stopSession();
    cur.faceScanned = false;
    cur.features = { measured: {} };
    cur.qIndex = 0;
    show('questions');
    renderQuestion();
  },
  answer: (el) => {
    cur.answers[el.dataset.q] = el.dataset.v;
    cur.answers = cleanAnswers(cur.answers);
    cur.qIndex++;
    renderQuestion();
  },
  'q-back': () => {
    cur.qIndex = Math.max(0, cur.qIndex - 1);
    renderQuestion();
  },
  'q-speak': () => {
    const q = visibleQuestions(cur.answers)[cur.qIndex];
    if (q) voice.speak(t(`q_${q.id}`), getLang());
  },
  'save-label': (el) => {
    const form = el.closest('.card, .modal-content').querySelector('form.label-form');
    if (saveLabel(el.dataset.id, form) && el.closest('.modal-content')) {
      closeModal();
      renderHistory();
    }
  },
  'hist-label': (el) => {
    const r = store.getRecord(el.dataset.id);
    if (!r) return;
    openModal(`<h3>${t('hist_add_label')}</h3>
      <p class="muted small">${esc(r.code || '—')} · ${esc(r.createdAt)}</p>
      <p class="muted small">${t('res_label_help')}</p>
      ${labelFormHTML(r.label)}
      <div class="row">
        <button class="btn" data-action="modal-close">${t('btn_cancel')}</button>
        <button class="btn primary" data-action="save-label" data-id="${esc(r.id)}">${t('btn_save')}</button>
      </div>`);
  },
  'modal-close': () => closeModal(),
  'hist-delete': (el) => {
    if (!window.confirm(t('confirm_delete_one'))) return;
    store.deleteRecord(el.dataset.id);
    relearn();
    renderHistory();
  },
  'export-data': () => {
    download(`sparshscan-data-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(store.exportData(), null, 1));
  },
  'export-csv': () => {
    download(`sparshscan-data-${new Date().toISOString().slice(0, 10)}.csv`, recordsToCSV(store.records()), 'text/csv');
  },
  'export-model': () => {
    download('model.json', JSON.stringify(model, null, 2));
  },
  'import-data': () => $('#file-data').click(),
  'import-model': () => $('#file-model').click(),
  'reset-model': () => {
    if (!window.confirm(t('confirm_reset_model'))) return;
    store.clearPriorOverride();
    store.clearModel();
    relearn();
    renderHistory();
  },
  'delete-all': () => {
    if (!window.confirm(t('confirm_delete_all'))) return;
    store.clearRecords();
    relearn();
    renderHistory();
  },
};

async function readFile(input) {
  const f = input.files && input.files[0];
  input.value = '';
  if (!f) return null;
  try {
    return JSON.parse(await f.text());
  } catch {
    return null;
  }
}

function bindGlobal() {
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el || el.disabled) return;
    const fn = actions[el.dataset.action];
    if (fn) {
      e.preventDefault();
      fn(el, e);
    }
  });
  document.addEventListener('change', async (e) => {
    const el = e.target;
    if (el.id === 'set-lang') {
      settings.lang = el.value;
      store.setSettings({ lang: el.value });
      setLang(el.value);
      rerender();
    } else if (el.id === 'set-voice') {
      settings.voice = el.checked;
      store.setSettings({ voice: el.checked });
      voice.setVoiceEnabled(el.checked);
    } else if (el.id === 'facing') {
      settings.facing = el.value;
      store.setSettings({ facing: el.value });
      $('#camwrap').classList.toggle('mirror', el.value === 'user');
      if (session) {
        try {
          await session.switchCamera(el.value);
        } catch {
          setStatus(t('camera_failed'), 'error');
        }
      }
    } else if (el.id === 'file-data') {
      const obj = await readFile(el);
      try {
        const res = store.importData(obj);
        relearn();
        toast(t('import_ok', res));
      } catch {
        toast(t('import_fail'));
      }
      renderHistory();
    } else if (el.id === 'file-model') {
      const m = await readFile(el);
      if (m && isValidModel(m)) {
        store.setPriorOverride(m);
        relearn();
        toast(t('import_model_ok'));
      } else toast(t('import_fail'));
      renderHistory();
    }
  });
  $('#modal').addEventListener('click', (e) => {
    if (e.target.id === 'modal') closeModal();
  });
}

async function init() {
  setLang(settings.lang);
  voice.setVoiceEnabled(settings.voice);
  renderHeader();
  bindGlobal();
  bundledPrior = await loadBundledModel();
  relearn();
  show('home');
  renderHome();
}

init();
