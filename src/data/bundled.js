'use strict';
// قائمة موظفين أحدث مضمّنة في المثبّت، والحاسوب فيه بيانات: تُدمج بطلب المستخدم فقط. لا تحذف أحداً ولا تمس الإجازات والسجلات
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { openDb } = require('./driver');
const { decryptFile } = require('./crypt');
const { migrate } = require('./migrations');
const { logAudit } = require('./audit');
const { validateEmployee } = require('../domain/employee');
const { todayISO } = require('../domain/dates');
const { SECTIONS, ROLES } = require('../domain/roles');
const LIST = ['employee_no', 'staff_no', 'section', 'responsibility', 'list_order'];
const TITLE = ['raw_title', 'title', 'title_source', 'track_id', 'specialty_id', 'ladder_id', 'grade', 'grade_confirm'];
const LABEL = { employee_no: 'الرقم الوظيفي', staff_no: 'رقم الموظف', section: 'الوحدة', responsibility: 'المسؤولية', raw_title: 'العنوان', wajba: 'الوجبة' };
const ROWS = `SELECT e.*, (SELECT grp FROM employee_groups g WHERE g.employee_id=e.id AND g.to_date IS NULL) grp,
  (SELECT wajba FROM employee_wajbas w WHERE w.employee_id=e.id AND w.to_date IS NULL) wajba FROM employees e WHERE e.is_hidden=0 AND e.status='active'`;

function createBundled({ initialDir, dataDir, getDb, UserError, friendly, insertEmployee, getSetting, setSetting, backup, assignWajba }) {
  const file = initialDir && ['hr.db', 'hr.db.enc'].map(f => path.join(initialDir, f)).find(f => fs.existsSync(f));
  const bytes = () => (file ? fs.readFileSync(file) : null);
  const secret = !!file && file.endsWith('.enc');
  let password = null; // كلمة سر القائمة المضمّنة، لهذه الجلسة
  const hashOf = b => crypto.createHash('sha256').update(b).digest('hex');
  const markDone = () => { const b = bytes(); if (b) setSetting('bundled_done', hashOf(b)); return true; };

  function read(b) {
    const tmp = path.join(dataDir, `check-${process.pid}.tmp.db`);
    let src;
    try {
      if (secret) decryptFile(file, tmp, { password }); else fs.writeFileSync(tmp, b);
      src = openDb(tmp); migrate(src);
      return { rows: src.all(ROWS), names: ['tracks', 'specialties', 'ladders'].map(t => new Map(src.all(`SELECT * FROM ${t}`).map(r => [r.id, r.name]))) };
    } finally { try { src?.close(); } catch { /* مغلقة */ } fs.rmSync(tmp, { force: true, maxRetries: 5, retryDelay: 100 }); }
  }
  function plan(b) {
    const db = getDb(), { rows, names } = read(b), mine = db.all(ROWS), byName = new Map();
    for (const e of mine) byName.set(e.name_norm, byName.has(e.name_norm) ? null : e); // الاسم المكرر لا يُدمج آلياً
    // المسار والسلم يُنقلان فقط إن كانا نفسيهما هنا وهناك
    const same = r => ['tracks', 'specialties', 'ladders'].every((t, i) => { const id = r[['track_id', 'specialty_id', 'ladder_id'][i]]; return id == null || db.get(`SELECT name FROM ${t} WHERE id=?`, id)?.name === names[i].get(id); });
    const added = [], changed = [], seen = new Set();
    for (const r of rows) {
      const e = byName.get(r.name_norm);
      if (e === undefined) { added.push({ row: r, catalog: same(r) }); continue; }
      if (e === null) { mine.filter(x => x.name_norm === r.name_norm).forEach(x => seen.add(x.id)); continue; }
      seen.add(e.id);
      const set = {};
      for (const k of LIST) if (r[k] != null && r[k] !== e[k]) set[k] = r[k];
      // العنوان لا يُمس إن سُجّل للموظف ترقية في البرنامج
      if (r.raw_title && r.raw_title !== e.raw_title && !db.get('SELECT 1 x FROM promotions WHERE employee_id=? AND cancelled=0', e.id)) Object.assign(set, same(r) ? Object.fromEntries(TITLE.map(k => [k, r[k]])) : { raw_title: r.raw_title, title: r.title, title_source: 'manual' });
      const wajba = r.wajba && e.grp === 'shift' && r.wajba !== e.wajba ? { to: r.wajba, had: e.wajba } : null;
      if (Object.keys(set).length || wajba) changed.push({ id: e.id, name: e.full_name, set, wajba });
    }
    return { added, changed, missing: mine.filter(e => !seen.has(e.id)).map(e => e.full_name) };
  }
  const text = (k, v) => (k === 'section' ? SECTIONS[v] : k === 'responsibility' ? ROLES[v] : String(v));

  // null: لا شيء جديد، أو سبق تطبيقه أو تجاهله
  function preview() {
    const b = bytes();
    if (!b || getSetting('bundled_done') === hashOf(b)) return null;
    if (secret && !password) return { encrypted: true };
    const p = plan(b);
    if (!p.added.length && !p.changed.length) return null;
    return { added: p.added.map(a => a.row.full_name), missing: p.missing,
      changed: p.changed.map(c => ({ name: c.name, items: [...Object.entries(c.set).filter(([k]) => LABEL[k]).map(([k, v]) => `${LABEL[k]}: ${text(k, v)}`), ...(c.wajba ? [`الوجبة: ${c.wajba.to}`] : []), ...(Object.keys(c.set).every(k => k === 'list_order') && !c.wajba ? ['الترتيب في القائمة'] : [])] })) };
  }
  function apply() {
    const db = getDb(), b = bytes();
    if (!b) throw new UserError('لا توجد قائمة مضمّنة في هذه النسخة');
    const p = plan(b);
    backup();
    try {
      return db.tx(() => {
        // الأرقام والمسؤوليات فريدة: تُفرَّغ أولاً ممن ستتغير لديهم أو تنتقل منهم
        const roles = [...p.changed.map(c => c.set.responsibility), ...p.added.map(a => a.row.responsibility)].filter(Boolean);
        for (const r of roles) for (const e of db.all('SELECT id FROM employees WHERE responsibility=?', r)) {
          db.run('UPDATE employees SET responsibility=NULL WHERE id=?', e.id); logAudit(db, { entity: 'employee', entity_id: e.id, action: 'update', before: { responsibility: r }, after: { responsibility: null } });
        }
        for (const c of p.changed) for (const k of ['employee_no', 'staff_no']) if (k in c.set) db.run(`UPDATE employees SET ${k}=NULL WHERE id=?`, c.id);
        for (const c of p.changed) {
          const keys = Object.keys(c.set);
          if (keys.length) {
            const before = db.get('SELECT * FROM employees WHERE id=?', c.id);
            db.run(`UPDATE employees SET ${keys.map(k => k + '=?').join(',')} WHERE id=?`, ...keys.map(k => c.set[k]), c.id);
            logAudit(db, { entity: 'employee', entity_id: c.id, action: 'update', before: Object.fromEntries(keys.map(k => [k, before[k]])), after: c.set, reason: 'القائمة المحدّثة' });
          }
          if (c.wajba) assignWajba(c.id, c.wajba.to, c.wajba.had ? todayISO() : undefined);
        }
        for (const { row, catalog } of p.added) {
          const extra = catalog ? {} : { track_id: null, specialty_id: null, ladder_id: null, grade: null, title_source: 'manual' };
          const { errors, clean } = validateEmployee({ ...row, custom: {}, review_notes: JSON.parse(row.review_notes || '[]'), ...extra });
          if (errors.length) throw new UserError(`${row.full_name}: ${errors.join('؛ ')}`);
          const id = insertEmployee(clean, row.grp, null, 'import', 'القائمة المحدّثة');
          if (row.grp === 'shift' && row.wajba) assignWajba(id, row.wajba);
        }
        markDone();
        return { added: p.added.length, changed: p.changed.length };
      });
    } catch (e) { throw friendly(e); }
  }
  function unlock(pw) { decryptFile(file, null, { password: pw }); password = pw; return true; }
  return { preview, unlock, apply, dismiss: markDone, markDone };
}
module.exports = { createBundled };
