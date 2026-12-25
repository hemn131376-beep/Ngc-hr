'use strict';
// نقل الموظف بين الوحدتين بتاريخ: employees.section هي الوحدة بعد آخر نقل، وهذا السجل يحفظ ما قبله
const { isValidISO } = require('../domain/dates');
const { SECTIONS, wajbaRole } = require('../domain/roles');
const { startOf } = require('../domain/roster');
const { logAudit } = require('./audit');
const { keepEmployee } = require('./printed');

const movesOf = (db, id) => db.all('SELECT * FROM section_moves WHERE employee_id=? AND cancelled=0 ORDER BY day', id);

function recordMove(db, UserError, id, from, to, day) {
  const fail = m => { throw new UserError(m); };
  if (!SECTIONS[from] || !SECTIONS[to]) fail('النقل يكون من وحدة إلى وحدة');
  if (from === to) fail('الموظف في هذه الوحدة أصلاً');
  if (!isValidISO(day)) fail('تاريخ النقل غير صالح');
  const e = db.get('SELECT * FROM employees WHERE id=?', id), start = startOf({ ...e, groups: db.all('SELECT * FROM employee_groups WHERE employee_id=?', id) });
  if (start && day <= start) fail('تاريخ النقل يجب أن يلي مباشرة الموظف في الشعبة');
  if (e.status_end_date && day > e.status_end_date) fail('تاريخ النقل بعد نهاية خدمة الموظف');
  const last = movesOf(db, id).pop();
  if (last && day <= last.day) fail(`تاريخ النقل يجب أن يلي النقل السابق (${last.day})`);
  db.run('INSERT INTO section_moves(employee_id,from_section,to_section,day) VALUES (?,?,?,?)', id, from, to, day);
  logAudit(db, { entity: 'employee', entity_id: id, action: 'section-move', before: { section: from }, after: { section: to, from: day } });
}
// تصحيح الوحدة بلا تاريخ إلى ما كانت عليه قبل آخر نقل = ذلك النقل لم يحدث
function correctMove(db, id, value) {
  const last = movesOf(db, id).pop();
  if (last && value === last.from_section) db.run('UPDATE section_moves SET cancelled=1 WHERE id=?', last.id);
}
// التراجع عن آخر نقل: يعود إلى وحدته السابقة كأن النقل لم يحدث
function cancelMove(db, UserError, moveId) {
  return db.tx(() => {
    const m = db.get('SELECT * FROM section_moves WHERE id=? AND cancelled=0', moveId);
    if (!m) throw new UserError('النقل غير موجود');
    if (movesOf(db, m.employee_id).pop().id !== m.id) throw new UserError('يُلغى آخر نقل أولاً');
    const role = db.get('SELECT responsibility r FROM employees WHERE id=?', m.employee_id).r, lead = wajbaRole(role), drop = lead && lead.section !== m.from_section;
    db.run('UPDATE section_moves SET cancelled=1 WHERE id=?', m.id);
    if (drop) keepEmployee(db, m.employee_id);
    db.run(`UPDATE employees SET section=?${drop ? ',responsibility=NULL' : ''} WHERE id=?`, m.from_section, m.employee_id);
    logAudit(db, { entity: 'employee', entity_id: m.employee_id, action: 'section-move-undo', before: { section: m.to_section, from: m.day, ...(drop ? { responsibility: role } : {}) }, after: { section: m.from_section } });
    return true;
  });
}
module.exports = { correctMove, movesOf, recordMove, cancelMove };
