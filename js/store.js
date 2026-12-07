// Local storage of scans (numbers only), the device model and settings.
// Nothing here leaves the device unless the user presses an Export button.

const KEY_RECORDS = 'sparshscan.records.v1';
const KEY_MODEL = 'sparshscan.model.v1';
const KEY_SETTINGS = 'sparshscan.settings.v1';
const KEY_PRIOR = 'sparshscan.prior.v1';

export function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

function defaultStorage() {
  try {
    const t = '__sparsh_test__';
    globalThis.localStorage.setItem(t, '1');
    globalThis.localStorage.removeItem(t);
    return { storage: globalThis.localStorage, persistent: true };
  } catch {
    return { storage: memoryStorage(), persistent: false };
  }
}

export function newRecordId() {
  const rand = Math.random().toString(36).slice(2, 8);
  return `r_${Date.now().toString(36)}_${rand}`;
}

export class Store {
  constructor(storage) {
    if (storage) {
      this.s = storage;
      this.persistent = true;
    } else {
      const d = defaultStorage();
      this.s = d.storage;
      this.persistent = d.persistent; // false = data is lost when the page closes
    }
  }
  _get(key, def) {
    try {
      const v = this.s.getItem(key);
      return v ? JSON.parse(v) : def;
    } catch {
      return def;
    }
  }
  _set(key, val) {
    try {
      this.s.setItem(key, JSON.stringify(val));
      return true;
    } catch {
      return false;
    }
  }
  records() {
    return this._get(KEY_RECORDS, []);
  }
  saveRecords(list) {
    return this._set(KEY_RECORDS, list);
  }
  addRecord(r) {
    const list = this.records();
    list.push(r);
    return this.saveRecords(list);
  }
  getRecord(id) {
    return this.records().find((r) => r.id === id) || null;
  }
  updateRecord(id, patch) {
    const list = this.records();
    const i = list.findIndex((r) => r.id === id);
    if (i < 0) return false;
    list[i] = { ...list[i], ...patch, updatedAt: new Date().toISOString() };
    return this.saveRecords(list);
  }
  deleteRecord(id) {
    return this.saveRecords(this.records().filter((r) => r.id !== id));
  }
  clearRecords() {
    try {
      this.s.removeItem(KEY_RECORDS);
    } catch {
      /* ignore */
    }
  }
  model() {
    return this._get(KEY_MODEL, null);
  }
  setModel(m) {
    return this._set(KEY_MODEL, m);
  }
  clearModel() {
    try {
      this.s.removeItem(KEY_MODEL);
    } catch {
      /* ignore */
    }
  }
  /** A model imported on this device, used instead of the bundled model/model.json as the starting point. */
  priorOverride() {
    return this._get(KEY_PRIOR, null);
  }
  setPriorOverride(m) {
    return this._set(KEY_PRIOR, m);
  }
  clearPriorOverride() {
    try {
      this.s.removeItem(KEY_PRIOR);
    } catch {
      /* ignore */
    }
  }
  settings() {
    return { lang: 'en', voice: true, saveScans: true, ...this._get(KEY_SETTINGS, {}) };
  }
  setSettings(patch) {
    return this._set(KEY_SETTINGS, { ...this.settings(), ...patch });
  }
  exportData() {
    return { format: 'sparshscan-data', version: 1, exportedAt: new Date().toISOString(), records: this.records() };
  }
  importData(obj) {
    if (!obj || obj.format !== 'sparshscan-data' || !Array.isArray(obj.records)) throw new Error('not-sparshscan-data');
    const list = this.records();
    const byId = new Map(list.map((r, i) => [r.id, i]));
    let added = 0;
    let updated = 0;
    for (const r of obj.records) {
      if (!r || typeof r.id !== 'string') continue;
      if (byId.has(r.id)) {
        const i = byId.get(r.id);
        const newer = (r.updatedAt || r.createdAt || '') > (list[i].updatedAt || list[i].createdAt || '');
        if (newer) {
          list[i] = r;
          updated++;
        }
      } else {
        byId.set(r.id, list.length);
        list.push(r);
        added++;
      }
    }
    this.saveRecords(list);
    return { added, updated };
  }
}

const CSV_FEATURES = [
  'closeGentle_R', 'closeGentle_L', 'closeGentleWorst', 'closeGentleAsym', 'sclera_R', 'sclera_L', 'scleraWorst',
  'blinkScoreMin', 'gapMm_R', 'gapMm_L', 'closeTight_R', 'closeTight_L', 'closeTightWorst',
  'smileExc_R', 'smileExc_L', 'smileAsym', 'browExc_R', 'browExc_L', 'browAsym',
  'browOI_R', 'browOI_L', 'browOIMin', 'browInner_R', 'browInner_L', 'browRefOk',
  'blinkRate', 'blinkDepth', 'skinLum', 'lightBalance',
];
const CSV_ANSWERS = [
  'patch', 'patchSensation', 'numbness', 'weakness', 'painlessWounds', 'nerveThick', 'nodules', 'nasal',
  'eyeSymptoms', 'contact', 'eyebrowShaping', 'priorFacialPalsy', 'previouslyTreated',
];

function csvCell(v) {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function recordsToCSV(records) {
  const head = [
    'id', 'createdAt', 'code', 'age', 'sex', 'faceScanned', 'scanMode', 'ruleLevel', 'rulePoints', 'finalLevel', 'probability',
    ...CSV_FEATURES, ...CSV_ANSWERS.map((a) => `q_${a}`),
    'label_status', 'label_source', 'label_lagophthalmos', 'label_facialWeakness', 'label_madarosis',
    'followUp_due', 'followUp_status',
  ];
  const rows = records.map((r) => [
    r.id, r.createdAt, r.code, r.age, r.sex, r.faceScanned, r.scanMode, r.result?.ruleLevel, r.result?.rulePoints, r.result?.level, r.result?.prob,
    ...CSV_FEATURES.map((k) => r.features?.[k]),
    ...CSV_ANSWERS.map((k) => r.answers?.[k]),
    r.label?.status, r.label?.source, r.label?.signs?.lagophthalmos, r.label?.signs?.facialWeakness, r.label?.signs?.madarosis,
    r.followUp?.due, r.followUp?.status,
  ]);
  return [head, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
}
