'use strict';
// دليل الموظفين على رأس العمل: الرقم الوظيفي، الوحدة، الوجبة الحالية
const { SECTIONS, COLUMNS, renderDirectoryHtml } = require('../domain/directory');
const { compareStaff, titleGroup, compareTitles, wajbaRole } = require('../domain/roles');
const { compareArabic } = require('../domain/arabic');
const { shortTitle } = require('../domain/roster');
const staffOrder = compareStaff(compareArabic);
const { todayISO } = require('../domain/dates');
const { logAudit } = require('./audit');
const { recordMove, correctMove } = require('./section-moves');
const { keepEmployee } = require('./printed');
const { toHindi } = require('../domain/digits');
const { getAssets } = require('./print-assets');

function createDirectory({ getDb, UserError, listEmployees, getDigits, getEvalText }) {
  function getDirectory(f = {}) {
    const today = todayISO();
    const wajbas = new Map(getDb().all('SELECT employee_id, wajba FROM employee_wajbas WHERE (from_date IS NULL OR from_date<=?) AND (to_date IS NULL OR to_date>=?) ORDER BY id', today, today).map(r => [r.employee_id, r.wajba]));
    const rows = listEmployees({ inService: true, started: true })
      .map(e => ({ id: e.id, name: e.full_name, title: shortTitle(e), full_title: e.title || e.raw_title || '', title_group: titleGroup(e.title || e.raw_title), list_order: e.list_order, employee_no: e.employee_no || '', staff_no: e.staff_no || '', section: e.section || '', responsibility: e.responsibility || '', grp: e.grp, wajba: e.grp === 'shift' ? wajbas.get(e.id) || null : null }))
      .filter(r => (!f.section || (f.section === 'none' ? !r.section : r.section === f.section)) && (!f.wajba || (f.wajba === 'morning' ? r.grp === 'morning' : r.wajba === Number(f.wajba))) && (!f.title_group || r.title_group === f.title_group))
      .sort(staffOrder);
    return f.sort === 'title' ? rows.sort((a, b) => compareTitles(a.full_title, b.full_title)) : rows;
  }
  // from: تاريخ النقل. بدونه = تصحيح أو تحديد أول مرة، ولا يُسجَّل نقل
  function setSection(id, section, from) {
    const value = section || null;
    if (value && !SECTIONS[value]) throw new UserError('وحدة غير صالحة');
    const db = getDb();
    return db.tx(() => {
      const cur = db.get('SELECT section, responsibility FROM employees WHERE id=?', id);
      if (!cur) throw new UserError('الموظف غير موجود');
      if (cur.section !== value) {
        const lead = wajbaRole(cur.responsibility), drop = lead && lead.section !== value && (!from || from <= todayISO()); // لا يبقى مسؤولاً لوجبة في وحدة غادرها
        if (!from) correctMove(db, id, value);
        if (from) recordMove(db, UserError, id, cur.section, value, from);
        if (drop) keepEmployee(db, id);
        db.run(`UPDATE employees SET section=?${drop ? ',responsibility=NULL' : ''} WHERE id=?`, value, id);
        if (!from || drop) logAudit(db, { entity: 'employee', entity_id: id, action: 'update', before: { section: cur.section, ...(drop ? { responsibility: cur.responsibility } : {}) }, after: { section: value, ...(drop ? { responsibility: null } : {}) } });
      }
      return true;
    });
  }
  function directoryHtml(f = {}) {
    const text = getEvalText();
    return renderDirectoryHtml({ assets: getAssets(), rows: getDirectory(f), company: text.company, unit: text.unit, date: todayISO(), color: f.color === true, grouped: f.sort === 'title', cols: f.cols && Object.fromEntries(COLUMNS.filter(k => k in f.cols).map(k => [k, f.cols[k] === true])), digits: getDigits() === 'hindi' ? toHindi : undefined });
  }
  return { getDirectory, setSection, directoryHtml };
}
module.exports = { createDirectory };
