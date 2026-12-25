'use strict';
// أسماء المسؤولين الموقّعين: مصدر واحد لاستمارة الدوام والتقييم (PDF وWord). الفارغ = الاسم الأصلي
const { DEFAULT_TEXT } = require('./form-defaults');
const { cleanSpaces, nameKey } = require('../domain/arabic');
const { logAudit } = require('./audit');
const { SERVING } = require('./current');
const { keepEmployee, keepText } = require('./printed');
const KEYS = ['sig_dept', 'sig_admin', 'sig_section'];

function createOfficials({ getDb, UserError, getFormText }) {
  const getOfficials = () => Object.fromEntries(KEYS.map(k => [k, { name: getDb().get('SELECT value FROM settings WHERE key=?', 'form_' + k)?.value || DEFAULT_TEXT[k], original: DEFAULT_TEXT[k] }]));
  const names = () => Object.fromEntries(Object.entries(getOfficials()).map(([k, v]) => [k, v.name]));

  // مسؤول الشعبة الجديد إن كان موظفاً عندنا تنتقل إليه «المسؤولية»، وإلا تبقى كما هي ويُبلَّغ المستخدم
  function moveHead(db, name) {
    const current = db.get(`SELECT id, full_name FROM employees WHERE responsibility='head' AND ${SERVING('employees')}`);
    const key = nameKey(name), active = SERVING('employees');
    let found = db.all(`SELECT id, full_name, responsibility FROM employees WHERE ${active} AND name_norm=?`, key);
    if (!found.length) found = db.all(`SELECT id, full_name, responsibility FROM employees WHERE ${active} AND substr(name_norm,1,?)=?`, key.length + 1, key + ' ');
    if (found.length !== 1) return { state: 'none', current: current?.full_name || null };
    const next = found[0];
    if (current?.id === next.id) return { state: 'same' };
    const set = (e, before, value) => { keepEmployee(db, e.id); db.run('UPDATE employees SET responsibility=? WHERE id=?', value, e.id); logAudit(db, { entity: 'employee', entity_id: e.id, action: 'update', before: { responsibility: before }, after: { responsibility: value } }); };
    for (const e of db.all("SELECT id FROM employees WHERE responsibility='head'")) set(e, 'head', null);
    set(next, next.responsibility, 'head');
    return { state: 'moved', name: next.full_name, from: current?.full_name || null };
  }

  function saveOfficials(values = {}) {
    const db = getDb(), before = names(), after = {};
    for (const k of KEYS) {
      after[k] = k in values ? cleanSpaces(values[k]) || DEFAULT_TEXT[k] : before[k];
      if (after[k].length > 60) throw new UserError('الاسم أطول من 60 حرفاً');
    }
    return db.tx(() => {
      if (KEYS.some(k => before[k] !== after[k])) keepText(db, getFormText());
      for (const k of KEYS) db.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', 'form_' + k, after[k]);
      // اسم كُتب سابقاً داخل إعدادات التقييم لأحد الثلاثة كان سيبقى قديماً: يعود لمتابعة هذه الأسماء
      const row = db.get("SELECT value FROM settings WHERE key='eval_form'"), form = row && JSON.parse(row.value);
      if (form && Array.isArray(form.sigs) && form.sigs.some(x => KEYS.includes(x?.key) && x.name)) {
        form.sigs = form.sigs.map(x => (KEYS.includes(x?.key) ? { ...x, name: '' } : x));
        db.run("UPDATE settings SET value=? WHERE key='eval_form'", JSON.stringify(form));
      }
      if (KEYS.some(k => before[k] !== after[k])) logAudit(db, { entity: 'settings', entity_id: 'form', action: 'update', before, after });
      return { officials: getOfficials(), head: before.sig_section === after.sig_section ? { state: 'same' } : moveHead(db, after.sig_section) };
    });
  }
  return { getOfficials, saveOfficials };
}
module.exports = { createOfficials };
