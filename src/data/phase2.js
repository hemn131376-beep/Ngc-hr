'use strict';
const fs = require('node:fs');
const path = require('node:path');
const R = require('../domain/roster');
const { isValidISO, addDays, todayISO, oldMonth } = require('../domain/dates');
const { SECTIONS, wajbaRole, compareStaff } = require('../domain/roles');
const { groupOn } = require('../domain/employee');
const { cleanSpaces, compareArabic, nameKey } = require('../domain/arabic');
const { renderFormHtml } = require('../domain/formhtml');
const { parseDocxTables } = require('./docx-reader');
const { readZipEntries } = require('./zip');
const { buildDocx } = require('./docx-form');
const { DEFAULT_TEXT } = require('./form-defaults');
const { logAudit } = require('./audit');
const { movesOf } = require('./section-moves');
const { splitPages } = require('../domain/print-parts');
const { toHindi } = require('../domain/digits');
const LEAVE_TYPES = ['annual', 'sick', 'dispatch', 'course'];
const TEMPLATE = path.join(__dirname, '..', '..', 'assets', 'form-template.docx');

const { keepEmployee, keepText, printedAt, liveMonths, setMonthLive, monthStart } = require('./printed');
const staffOrder = compareStaff(compareArabic);

function createPhase2({ getDb, UserError, isOn = () => true, checkAdmin = () => null }) {
  const db = new Proxy({}, { get: (_, k) => { const d = getDb(); const v = d[k]; return typeof v === 'function' ? v.bind(d) : v; } });
  const fail = m => { throw new UserError(m); };
  const date = (v, label) => (isValidISO(v) ? v : fail(`${label}: تاريخ غير صالح (مثال: 2026-12-25)`));
  const range = i => { const from = date(i.from_date, 'من'), to = date(i.to_date || i.from_date, 'إلى'); if (to < from) fail('تاريخ النهاية قبل البداية'); return [from, to]; };
  const emp = id => db.get('SELECT * FROM employees WHERE id=?', id) || fail('الموظف غير موجود');
  const wajbaNo = w => ([1, 2, 3, 4].includes(Number(w)) ? Number(w) : fail('رقم الوجبة من 1 إلى 4'));
  const audit = (entity, id, action, before, after, reason) => logAudit(db, { entity, entity_id: id, action, before, after, reason });

  // تغيير يمس شهراً منتهياً يغيّر استمارة سبق طبعها: لا يتم إلا بتأكيد المستخدم
  const PAST = 'تشمل شهراً منتهياً فتتغير استمارته: يحتاج تأكيداً';
  // شهر منتهٍ: تأكيد. ومضى على نهايته أكثر من 15 يوماً: كلمة سر الأدمن أيضاً. يعيد من وافق، لسجل الحركات
  function pastHoliday(from, o) {
    if (from >= monthStart()) return {};
    if (o.confirm_past !== true) fail('العطلة ' + PAST);
    const name = oldMonth(from, todayISO()) ? checkAdmin(o.admin_password) : null;
    return name ? { approved_by: name } : {};
  }
  function saveHoliday(i) {
    const [from, to] = range(i), reason = cleanSpaces(i.reason);
    if (to > addDays(from, 30)) fail('العطلة الواحدة 31 يوماً على الأكثر: تأكد من تاريخ النهاية');
    if (reason.length > 100) fail('السبب أطول من 100 حرف');
    const by = pastHoliday(from, i);
    return db.tx(() => {
      const same = db.get('SELECT * FROM holidays WHERE cancelled=0 AND from_date<=? AND to_date>=?', from, to);
      if (same) fail(`العطلة مسجلة مسبقاً: من ${same.from_date} إلى ${same.to_date}${same.reason ? ` (${same.reason})` : ''}`);
      const part = !i.allow_overlap && db.get('SELECT * FROM holidays WHERE cancelled=0 AND from_date<=? AND to_date>=?', to, from);
      if (part) fail(`تتداخل مع عطلة أخرى من ${part.from_date} إلى ${part.to_date}: تحتاج تأكيداً`);
      const r = db.run('INSERT INTO holidays(from_date,to_date,reason) VALUES (?,?,?)', from, to, reason);
      audit('holiday', r.lastId, 'create', null, { from, to, ...by }, reason); return r.lastId;
    });
  }
  const LONG_LEAVE = 90;
  // تنبيهات قبل الحفظ (لا تمنع): يعرضها المستخدم ويقرر. ids أو employee_id
  function leaveWarnings(i) {
    if (!isValidISO(i.from_date) || !isValidISO(i.to_date || i.from_date) || (i.to_date && i.to_date < i.from_date)) return []; // الخطأ من الحفظ نفسه
    const from = i.from_date, to = i.to_date || from, ids = [...new Set((i.ids || [i.employee_id]).map(Number))], out = [], length = (Date.parse(to) - Date.parse(from)) / 86400000 + 1;
    if (length > LONG_LEAVE) out.push(`مدة الإجازة ${length} يوماً.`);
    if (from > addDays(todayISO(), 366)) out.push(`تبدأ بعد أكثر من سنة (${from}): تأكد من السنة.`);
    if (length > 1000) return out;
    const ctx = dutyContext(), load = dutyLoader(), days = Array.from({ length }, (_, k) => addDays(from, k)), all = db.all('SELECT * FROM employees').filter(e => ids.includes(e.id) || !R.voidRecord(e)).map(e => load(e));
    const chosen = all.filter(e => ids.includes(e.id)), names = l => l.slice(0, 5).join('، ') + (l.length > 5 ? ` و${l.length - 5} آخرون` : ''), who = l => (ids.length > 1 ? ` (${names(l)})` : '');
    const rest = chosen.filter(e => days.every(d => !['X', 'ع'].includes(R.cellFor({ ...e, leaves: [] }, d, ctx)))).map(e => e.full_name);
    if (rest.length) out.push(`كل أيام الإجازة راحة أو عطلة أصلاً${who(rest)}.`);
    if (i.type !== 'course') for (const c of db.all('SELECT * FROM training_courses WHERE cancelled=0 AND from_date<=? AND to_date>=?', to, from)) {
      const joined = new Set(db.all('SELECT employee_id id FROM training_participants WHERE course_id=?', c.id).map(p => p.id)), hit = chosen.filter(e => joined.has(e.id)).map(e => e.full_name);
      if (hit.length) out.push(`تتعارض مع الدورة الحضورية «${c.name}» من ${c.from_date} إلى ${c.to_date}${who(hit)}.`);
    }
    // أول يوم لا يبقى فيه أحد من وجبة ووحدة واحدة
    const checked = new Set();
    const off = (e, d) => ids.includes(e.id) || e.leaves.some(l => l.id !== i.id && l.from_date <= d && d <= l.to_date), seen = new Set();
    for (const d of days.slice(0, 62)) for (const e of chosen) {
      const w = groupOn(e.groups, d) === 'shift' ? R.wajbaOn(e.wajbas, d) : null, unit = R.sectionOn(e, d), key = `${w}|${unit}`;
      if (!w || seen.has(key) || checked.has(d + key)) continue;
      checked.add(d + key);
      if (R.cellFor({ ...e, leaves: [], swaps: {}, overrides: {} }, d, ctx) !== 'X') continue;
      const crew = all.filter(x => R.servingOn(x, d) && groupOn(x.groups, d) === 'shift' && R.wajbaOn(x.wajbas, d) === w && R.sectionOn(x, d) === unit);
      if (crew.length > 1 && crew.every(x => off(x, d))) { seen.add(key); out.push(`لا يبقى أحد من الوجبة ${w}${unit ? ` في ${SECTIONS[unit]}` : ''} يوم ${d}.`); }
    }
    if (i.type === 'annual' && annualLimit()) {
      const over = [];
      for (const e of chosen) for (const y of new Set([from.slice(0, 4), to.slice(0, 4)])) {
        const a = from > `${y}-01-01` ? from : `${y}-01-01`, b = to < `${y}-12-31` ? to : `${y}-12-31`, total = annualUsed(e, y, i.id) + (Date.parse(b) - Date.parse(a)) / 86400000 + 1;
        if (total > annualLimit()) over.push(`${e.full_name}: ${total} يوماً في ${y}`);
      }
      if (over.length) out.push(`يتجاوز الرصيد السنوي (${annualLimit()} يوماً): ${names(over)}.`);
    }
    return out;
  }
  // الرصيد السنوي للإجازة الاعتيادية: يحدده المستخدم. فارغ = بلا رصيد ولا تنبيه
  const annualLimit = () => Number((db.get("SELECT value FROM settings WHERE key='annual_leave_days'") || {}).value) || null;
  const annualUsed = (e, y, except) => (e.leaves || db.all('SELECT * FROM leaves WHERE employee_id=? AND cancelled=0', e.id)).filter(l => l.type === 'annual' && l.id !== except && l.from_date <= `${y}-12-31` && l.to_date >= `${y}-01-01`)
    .reduce((n, l) => n + (Date.parse(l.to_date < `${y}-12-31` ? l.to_date : `${y}-12-31`) - Date.parse(l.from_date > `${y}-01-01` ? l.from_date : `${y}-01-01`)) / 86400000 + 1, 0);
  function setAnnualLeaveDays(v) {
    const n = v === '' || v == null ? null : Number(v);
    if (n !== null && !(Number.isInteger(n) && n >= 1 && n <= 366)) fail('الرصيد السنوي: عدد أيام من 1 إلى 366، أو فارغ');
    return db.tx(() => { const before = annualLimit(); db.run("INSERT INTO settings(key,value) VALUES('annual_leave_days',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", n === null ? '' : String(n)); audit('settings', 'annual_leave_days', 'update', { annual_leave_days: before }, { annual_leave_days: n }); return true; });
  }
  // i.id: تعديل إجازة مسجلة
  function saveLeave(i) {
    const [from, to] = range(i), who = emp(i.employee_id);
    if (!LEAVE_TYPES.includes(i.type)) fail('نوع الإجازة غير صالح');
    if (who.hire_date && from < who.hire_date) fail('الإجازة تبدأ قبل تاريخ التعيين');
    if (who.join_date && from < who.join_date) fail('الإجازة تبدأ قبل تاريخ المباشرة في الشعبة');
    if (who.status_end_date && to > who.status_end_date) fail('الإجازة تتجاوز تاريخ انتهاء خدمة الموظف');
    const length = (Date.parse(to) - Date.parse(from)) / 86400000 + 1;
    if (R.voidRecord(who)) fail(`${who.full_name}: سجل مخفي أو منتهية خدمته`);
    if (length > 1830) fail('الإجازة أطول من 5 سنوات: تأكد من التاريخ');
    if (length > LONG_LEAVE && !i.allow_long) fail(`الإجازة أطول من ${LONG_LEAVE} يوماً (${length}): تحتاج تأكيداً`);
    if (db.get('SELECT 1 x FROM duty_swaps WHERE cancelled=0 AND ((b_id=? AND day_a BETWEEN ? AND ?) OR (a_id=? AND day_b BETWEEN ? AND ?))', i.employee_id, from, to, i.employee_id, from, to)) fail('لدى الموظف دوام بالتبديل ضمن هذه المدة: ألغِ التبديل أولاً');
    if (cleanSpaces(i.note).length > 300) fail('الملاحظة أطول من 300 حرف');
    return db.tx(() => {
      const old = i.id ? db.get('SELECT * FROM leaves WHERE id=? AND employee_id=? AND cancelled=0', i.id, i.employee_id) || fail('الإجازة غير موجودة') : null;
      if (R.overlaps(db.all('SELECT * FROM leaves WHERE employee_id=? AND cancelled=0 AND id<>?', i.employee_id, i.id || 0), from, to)) fail('الإجازة تتداخل مع إجازة أخرى للموظف نفسه');
      if (old) {
        const next = { type: i.type, from_date: from, to_date: to, note: i.note === undefined ? old.note : cleanSpaces(i.note) };
        db.run('UPDATE leaves SET type=?, from_date=?, to_date=?, note=? WHERE id=?', ...Object.values(next), old.id);
        audit('leave', old.id, 'update', old, { employee_id: old.employee_id, ...next }); return old.id;
      }
      const r = db.run('INSERT INTO leaves(employee_id,type,from_date,to_date,note) VALUES (?,?,?,?,?)', i.employee_id, i.type, from, to, cleanSpaces(i.note));
      const { allow_long, ...rest } = i;
      audit('leave', r.lastId, 'create', null, { ...rest, from_date: from, to_date: to }); return r.lastId;
    });
  }
  function cancelHoliday(id, reason, options) {
    const h = db.get('SELECT from_date FROM holidays WHERE id=? AND cancelled=0', id);
    return cancel('holidays', 'holiday')(id, reason, h ? pastHoliday(h.from_date, options || {}) : null);
  }
  const cancel = (table, entity) => (id, reason, by) => db.tx(() => {
    const b = db.get(`SELECT * FROM ${table} WHERE id=? AND cancelled=0`, id) || fail('السجل غير موجود');
    db.run(`UPDATE ${table} SET cancelled=1 WHERE id=?`, id); audit(entity, id, 'cancel', b, by && Object.keys(by).length ? by : null, reason); return true;
  });

  // يحفظ القيمة القديمة سارية حتى تاريخ التغيير. effective فارغ = تصحيح خطأ يشمل الماضي
  function keepAnchor(scope, ref, old, effective) {
    if (effective === '' || effective === null) { db.run('DELETE FROM duty_anchor_history WHERE scope=? AND ref_id=?', scope, ref); return; }
    const from = date(effective === undefined ? todayISO() : effective, 'تاريخ سريان التغيير');
    const rows = db.all('SELECT * FROM duty_anchor_history WHERE scope=? AND ref_id=? ORDER BY until_date', scope, ref);
    const cover = rows.find(x => x.until_date >= from);
    if (cover) {
      db.run('UPDATE duty_anchor_history SET until_date=? WHERE id=?', from, cover.id);
      db.run('DELETE FROM duty_anchor_history WHERE scope=? AND ref_id=? AND until_date>=? AND id<>?', scope, ref, from, cover.id);
    } else db.run('INSERT INTO duty_anchor_history(scope,ref_id,until_date,first_x_date) VALUES (?,?,?,?)', scope, ref, from, old);
  }
  const anchorHistory = (scope, ref) => db.all('SELECT * FROM duty_anchor_history WHERE scope=? AND ref_id=?', scope, ref);
  const dutyContext = () => {
    const wd = db.all('SELECT * FROM wajbas ORDER BY id');
    return { holidays: db.all('SELECT * FROM holidays WHERE cancelled=0'), wajbaDates: Object.fromEntries(wd.map(w => [w.id, w.first_x_date])), wajbaHistory: Object.fromEntries(wd.map(w => [w.id, anchorHistory('wajba', w.id)])) };
  };
  function swapDays(id) {
    const out = {};
    for (const s of db.all('SELECT * FROM duty_swaps WHERE cancelled=0 AND (a_id=? OR b_id=?) ORDER BY id', id, id)) {
      const isA = s.a_id === id;
      out[s.day_a] = isA ? 'س' : 'X';
      if (s.day_b) out[s.day_b] = isA ? 'X' : 'س';
    }
    return out;
  }
  function withDutyData(e) {
    e.groups = db.all('SELECT * FROM employee_groups WHERE employee_id=?', e.id);
    e.wajbas = db.all('SELECT * FROM employee_wajbas WHERE employee_id=?', e.id);
    e.leaves = db.all('SELECT * FROM leaves WHERE employee_id=? AND cancelled=0', e.id);
    e.overrides = Object.fromEntries(db.all('SELECT day,code FROM cell_overrides WHERE employee_id=? AND code IS NOT NULL', e.id).map(o => [o.day, o.code]));
    e.moves = movesOf(db, e.id);
    e.anchorHistory = anchorHistory('employee', e.id);
    e.swaps = swapDays(e.id);
    return e;
  }

  // لكل الموظفين دفعة واحدة: يقرأ كل جدول مرة بدل ستة استعلامات لكل موظف
  function dutyLoader() {
    const by = (sql, key = 'employee_id') => { const m = new Map(); for (const r of db.all(sql)) { const l = m.get(r[key]); if (l) l.push(r); else m.set(r[key], [r]); } return id => m.get(id) || []; };
    const groups = by('SELECT * FROM employee_groups'), wajbas = by('SELECT * FROM employee_wajbas'), leaves = by('SELECT * FROM leaves WHERE cancelled=0'), codes = by('SELECT * FROM cell_overrides WHERE code IS NOT NULL'),
      moves = by('SELECT * FROM section_moves WHERE cancelled=0 ORDER BY day'), anchors = by("SELECT * FROM duty_anchor_history WHERE scope='employee'", 'ref_id'), swaps = new Map();
    for (const s of db.all('SELECT * FROM duty_swaps WHERE cancelled=0 ORDER BY id')) for (const [id, first, second] of [[s.a_id, 'س', 'X'], [s.b_id, 'X', 'س']]) {
      const out = swaps.get(id) || {}; out[s.day_a] = first; if (s.day_b) out[s.day_b] = second; swaps.set(id, out);
    }
    return e => Object.assign(e, { groups: groups(e.id), wajbas: wajbas(e.id), leaves: leaves(e.id), overrides: Object.fromEntries(codes(e.id).map(o => [o.day, o.code])), moves: moves(e.id), anchorHistory: anchors(e.id), swaps: swaps.get(e.id) || {} });
  }

  // هل أساس التبديل (جدول المناوبة وحده) ما زال قائماً؟
  function swapHolds(s, ctx, people) {
    const base = id => { if (!people.has(id)) people.set(id, { ...withDutyData(emp(id)), overrides: {}, leaves: [], swaps: {} }); return people.get(id); };
    const a = base(s.a_id), b = base(s.b_id);
    if (R.voidRecord(a) || R.voidRecord(b)) return false;
    const ok = (worker, rester, day) => [worker, rester].every(e => groupOn(e.groups, day) === 'shift') && R.cellFor(worker, day, ctx) === 'X' && R.cellFor(rester, day, ctx) === 'س';
    return ok(a, b, s.day_a) && (!s.day_b || ok(b, a, s.day_b));
  }
  // يرفض أي تغيير في الوجبة/المجموعة/أول دوام يُبطل تبديلاً قائماً (يُفحص مرة واحدة للعملية الخارجية)
  // ids: من يمسّهم التغيير، فلا تُفحص إلا تبديلاتهم. بلا ids (دوران الوجبات) = كل التبديلات
  let guarding = false;
  function guardSwaps(fn, ids) {
    return db.tx(() => {
      if (guarding) return fn();
      guarding = true;
      try {
        const scope = ids && new Set(ids.map(Number));
        const holding = () => { const swaps = scope && !scope.size ? [] : listSwaps().filter(s => !scope || scope.has(s.a_id) || scope.has(s.b_id)); if (!swaps.length) return []; const ctx = dutyContext(), people = new Map(); return swaps.filter(s => swapHolds(s, ctx, people)); };
        const before = holding(), result = fn(), still = new Set(holding().map(s => s.id));
        const broken = before.filter(s => !still.has(s.id));
        if (broken.length) fail('هذا التغيير يُبطل تبديل مناوبة قائماً، ألغِ التبديل أولاً: ' + broken.map(s => `${s.a_name} ↔ ${s.b_name} (${s.day_a})`).join('، '));
        return result;
      } finally { guarding = false; }
    });
  }

  function saveSwap(i) {
    const a = emp(i.a_id), b = emp(i.b_id);
    if (a.id === b.id) fail('اختر موظفين مختلفين');
    const dayA = date(i.day_a, 'يوم دوام الأول'), dayB = i.day_b ? date(i.day_b, 'يوم رد الدوام') : null;
    if (dayA === dayB) fail('يوم الرد يجب أن يختلف عن يوم التبديل');
    for (const e of [a, b]) for (const d of [dayA, dayB]) if (d && !R.servingOn(e, d)) fail(`${e.full_name}: ليس موظفاً نشطاً بتاريخ ${d}`);
    return db.tx(() => {
      const ctx = dutyContext(), x = withDutyData(a), y = withDutyData(b);
      const check = (worker, rester, day) => {
        for (const e of [worker, rester]) {
          if (groupOn(e.groups, day) !== 'shift') fail(`${e.full_name}: ليس من المناوبين بتاريخ ${day}`);
          if (e.leaves.some(l => l.from_date <= day && day <= l.to_date)) fail(`${e.full_name}: في إجازة بتاريخ ${day}`);
        }
        if (R.cellFor(worker, day, ctx) !== 'X') fail(`${worker.full_name}: ليس له دوام بتاريخ ${day}`);
        if (R.cellFor(rester, day, ctx) !== 'س') fail(`${rester.full_name}: ليس في استراحة بتاريخ ${day}`);
      };
      check(x, y, dayA);
      if (dayB) check(y, x, dayB);
      const values = { a_id: a.id, b_id: b.id, day_a: dayA, day_b: dayB, note: cleanSpaces(i.note) || null };
      const r = db.run('INSERT INTO duty_swaps(a_id,b_id,day_a,day_b,note) VALUES (?,?,?,?,?)', ...Object.values(values));
      audit('swap', r.lastId, 'create', null, values); return r.lastId;
    });
  }
  // تنبيهات قبل حفظ التبديل (لا تمنع): يومان متتاليان، ووحدتان مختلفتان
  function swapWarnings(i) {
    const a = db.get('SELECT * FROM employees WHERE id=?', i.a_id), b = db.get('SELECT * FROM employees WHERE id=?', i.b_id), out = [];
    if (!a || !b || a.id === b.id || !isValidISO(i.day_a) || (i.day_b && !isValidISO(i.day_b))) return out;
    const ctx = dutyContext(); withDutyData(a); withDutyData(b);
    if (R.sectionOn(a, i.day_a) !== R.sectionOn(b, i.day_a)) out.push('الموظفان من وحدتين مختلفتين.');
    a.swaps = { ...a.swaps, [i.day_a]: 'س', ...(i.day_b ? { [i.day_b]: 'X' } : {}) }; b.swaps = { ...b.swaps, [i.day_a]: 'X', ...(i.day_b ? { [i.day_b]: 'س' } : {}) };
    for (const [e, d] of [[b, i.day_a], ...(i.day_b ? [[a, i.day_b]] : [])]) for (const n of [-1, 1]) if (R.cellFor(e, addDays(d, n), ctx) === 'X') { const two = [d, addDays(d, n)].sort(); out.push(`${e.full_name} يداوم يومين متتاليين (48 ساعة): ${two[0]} و${two[1]}.`); }
    return out;
  }
  // تبديل بُني عليه تبديل أحدث لليوم نفسه (أ أعطى ب، وب أعطى ج): إلغاء الأول يترك يوماً بمداومَين أو بلا أحد
  function cancelSwap(id, reason) {
    const s = db.get('SELECT * FROM duty_swaps WHERE id=? AND cancelled=0', id), days = s ? [s.day_a, s.day_b].filter(Boolean) : [];
    const next = s && listSwaps().find(x => x.id > s.id && [x.a_id, x.b_id].some(p => p === s.a_id || p === s.b_id) && [x.day_a, x.day_b].some(d => days.includes(d)));
    if (next) fail(`بُني عليه تبديل أحدث: ${next.a_name} ↔ ${next.b_name} (${next.day_a}). ألغِ الأحدث أولاً`);
    return cancel('duty_swaps', 'swap')(id, reason);
  }
  const listSwaps = () => db.all('SELECT s.*, a.full_name a_name, b.full_name b_name FROM duty_swaps s JOIN employees a ON a.id=s.a_id JOIN employees b ON b.id=s.b_id WHERE s.cancelled=0 ORDER BY s.day_a DESC, s.id DESC');

  // كل 4 أيام دورة، ولكل وجبة يوم منها. وجبتان في اليوم نفسه تتركان يوماً بلا أي وجبة
  function checkRotation() {
    const seen = new Map();
    for (const w of db.all('SELECT * FROM wajbas WHERE first_x_date IS NOT NULL ORDER BY id')) {
      const slot = ((Date.parse(w.first_x_date) / 86400000) % 4 + 4) % 4;
      if (seen.has(slot)) fail(`الوجبتان ${seen.get(slot)} و${w.id} تداومان في اليوم نفسه، فيبقى يوم بلا وجبة. غيّر تاريخ إحداهما (التواريخ الأربعة أيام متتالية)`);
      seen.set(slot, w.id);
    }
  }
  // داخلية: وجبة واحدة بلا فحص الدوران. الواجهة تستعمل setWajbaDates
  function setWajbaDate(wajba, first, effective) {
    const w = wajbaNo(wajba); date(first, 'تاريخ أول دوام');
    return guardSwaps(() => {
      const b = db.get('SELECT first_x_date FROM wajbas WHERE id=?', w);
      if (effective === '' || (b.first_x_date && b.first_x_date !== first)) keepAnchor('wajba', w, b.first_x_date, effective);
      db.run('UPDATE wajbas SET first_x_date=? WHERE id=?', first, w);
      audit('wajba', w, 'update', b, { first_x_date: first }); return true;
    });
  }
  // عدة وجبات دفعة واحدة: الكل أو لا شيء. dates: { رقم الوجبة: تاريخ }
  const setWajbaDates = (dates, effective) => guardSwaps(() => { for (const [w, first] of Object.entries(dates || {})) setWajbaDate(w, first, effective); checkRotation(); return true; });
  function assignWajba(employee_id, wajba, from_date) {
    const w = wajbaNo(wajba); emp(employee_id);
    return guardSwaps(() => {
      const open = db.get('SELECT * FROM employee_wajbas WHERE employee_id=? AND to_date IS NULL', employee_id);
      let from = null;
      if (open) {
        if (open.wajba === w) fail('الموظف في هذه الوجبة أصلاً');
        from = date(from_date, 'تاريخ السريان');
        if (open.from_date && from <= open.from_date) fail('تاريخ السريان يجب أن يلي بداية الوجبة الحالية');
        db.run('UPDATE employee_wajbas SET to_date=? WHERE id=?', addDays(from, -1), open.id);
      } else if (from_date) from = date(from_date, 'تاريخ السريان');
      db.run('INSERT INTO employee_wajbas(employee_id,wajba,from_date) VALUES (?,?,?)', employee_id, w, from);
      audit('employee', employee_id, 'wajba-change', open ? { wajba: open.wajba } : null, { wajba: w, from });
      // لا يبقى مسؤولاً لوجبة غادرها
      const role = db.get('SELECT responsibility r FROM employees WHERE id=?', employee_id).r, lead = wajbaRole(role);
      if (lead && lead.wajba !== w && (!from || from <= todayISO())) { keepEmployee(getDb(), employee_id); db.run('UPDATE employees SET responsibility=NULL WHERE id=?', employee_id); audit('employee', employee_id, 'update', { responsibility: role }, { responsibility: null }); }
      return true;
    }, [employee_id]);
  }
  // يلغي آخر نقل بين الوجبات كأنه لم يحدث (قادماً كان أو سارياً). بلا نقل سابق: يعود بلا وجبة
  function undoWajbaChange(employee_id) {
    emp(employee_id);
    return guardSwaps(() => {
      const [last, prev] = db.all('SELECT * FROM employee_wajbas WHERE employee_id=? ORDER BY id DESC LIMIT 2', employee_id);
      if (!last) fail('لا توجد وجبة لإلغائها');
      db.run('DELETE FROM employee_wajbas WHERE id=?', last.id);
      if (prev) db.run('UPDATE employee_wajbas SET to_date=NULL WHERE id=?', prev.id);
      audit('employee', employee_id, 'wajba-undo', { wajba: last.wajba, from: last.from_date }, { wajba: prev ? prev.wajba : null });
      return true;
    }, [employee_id]);
  }
  function setCell(employee_id, d, code, reason) {
    const e = emp(employee_id); date(d, 'اليوم');
    if (code && swapDays(employee_id)[d]) fail(`${e.full_name}: له تبديل مناوبة في ${d}. ألغِ التبديل أولاً`);
    if (cleanSpaces(reason).length > 200) fail('السبب أطول من 200 حرف');
    if (code && !db.get('SELECT 1 x FROM duty_codes WHERE code=? AND active=1', code)) fail('رمز غير معرّف');
    return db.tx(() => {
      const b = db.get('SELECT * FROM cell_overrides WHERE employee_id=? AND day=?', employee_id, d);
      if (b) db.run('UPDATE cell_overrides SET code=? WHERE id=?', code || null, b.id);
      else if (code) db.run('INSERT INTO cell_overrides(employee_id,day,code) VALUES (?,?,?)', employee_id, d, code);
      audit('cell', `${employee_id}:${d}`, 'update', b ? { code: b.code } : null, { code: code || null }, reason); return true;
    });
  }
  function saveCode(i) {
    const code = cleanSpaces(i.code), label = cleanSpaces(i.label);
    if (!code || code.length > 3 || code === R.OUT) fail('الرمز من 1 إلى 3 خانات');
    if (!label) fail('وصف الرمز مطلوب');
    if (label.length > 60) fail('الوصف أطول من 60 حرفاً');
    if (/^[؟?\-–—_.]+$/.test(code)) fail('هذا الرمز محجوز في البرنامج');
    const like = db.all('SELECT code FROM duty_codes').find(x => x.code !== code && x.code.toLowerCase() === code.toLowerCase());
    if (like) fail(`يشبه الرمز «${like.code}» ويلتبس معه في الاستمارة: اختر رمزاً آخر`);
    return db.tx(() => {
      const b = db.get('SELECT * FROM duty_codes WHERE code=?', code);
      // الرموز الأساسية يتغير وصفها فقط
      if (b) db.run('UPDATE duty_codes SET label=?, active=? WHERE id=?', label, b.builtin || i.active !== false ? 1 : 0, b.id);
      else db.run('INSERT INTO duty_codes(code,label) VALUES (?,?)', code, label);
      audit('duty_code', code, b ? 'update' : 'create', b || null, { code, label }); return true;
    });
  }
  const getText = () => Object.fromEntries(Object.entries(DEFAULT_TEXT).map(([k, v]) => [k, (db.get('SELECT value FROM settings WHERE key=?', 'form_' + k) || {}).value || v]));
  function saveText(values) {
    for (const [k, v] of Object.entries(values)) if (cleanSpaces(v).length > (k.startsWith('sig_') ? 60 : 150)) fail(`النص أطول من ${k.startsWith('sig_') ? 60 : 150} حرفاً`);
    return db.tx(() => {
      const before = getText();
      if (Object.keys(DEFAULT_TEXT).some(k => k in values && (cleanSpaces(values[k]) || DEFAULT_TEXT[k]) !== before[k])) keepText(getDb(), before);
      for (const k of Object.keys(DEFAULT_TEXT)) if (k in values) db.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', 'form_' + k, cleanSpaces(values[k]));
      audit('settings', 'form', 'update', before, getText()); return true;
    });
  }
  const getRosterData = () => ({
    codes: db.all('SELECT * FROM duty_codes ORDER BY id'), holidays: db.all('SELECT * FROM holidays WHERE cancelled=0 ORDER BY from_date'),
    leaves: db.all('SELECT l.*, e.full_name FROM leaves l JOIN employees e ON e.id=l.employee_id WHERE l.cancelled=0 AND (e.status=\'active\' OR l.from_date<=e.status_end_date) ORDER BY l.from_date'),
    wajbas: db.all('SELECT * FROM wajbas ORDER BY id'), members: db.all('SELECT * FROM employee_wajbas WHERE to_date IS NULL OR to_date>=? ORDER BY id', todayISO()), text: getText(), annualDays: annualLimit()
  });

  // section: وحدة واحدة، wajba: وجبة واحدة (للمناوبين). الفارغ = الكل
  function buildForm({ group, from, to, section = '', wajba = '' }) {
    if (!['morning', 'shift'].includes(group)) fail('مجموعة غير صالحة');
    if (section && !SECTIONS[section]) fail('وحدة غير صالحة');
    const only = group === 'shift' && wajba ? Number(wajba) : null;
    if (only !== null && ![1, 2, 3, 4].includes(only)) fail('وجبة غير صالحة');
    let days; try { days = R.periodDays(from, to); } catch (e) { fail(e.message); }
    // شهر واحد كامل: من 1 إلى آخر يوم فيه
    const month = R.monthPeriod(...from.split('-').map(Number));
    if (from !== month.from || to !== month.to) fail('الاستمارة لشهر واحد: من أول يوم فيه إلى آخره');
    const ctx = dutyContext();
    const rows = [], excluded = [], missing = [], noUnit = [];
    const load = dutyLoader(), promoted = new Map();
    for (const p of db.all('SELECT * FROM promotions')) promoted.set(p.employee_id, [...(promoted.get(p.employee_id) || []), p]);
    // شهر منتهٍ: الأسماء والعناوين والتواقيع كما كانت فيه، ما لم يختر المستخدم البيانات الحالية
    const ym = to.slice(0, 7), past = printedAt(getDb(), to), live = liveMonths(getDb()).includes(ym); let changed = 0;
    for (const current of db.all('SELECT * FROM employees WHERE is_hidden=0 OR hidden_from IS NOT NULL')) {
      const old = past.employee.get(current.id), e = old && !live ? { ...current, full_name: old.full_name, responsibility: old.responsibility } : current;
      load(e);
      // المنقول/المتقاعد/المستقيل يظهر في كل فترة خدم فيها، و«—» بعد آخر يوم. بلا تاريخ نهاية: يُستبعد مع تنبيه
      const noEnd = e.status !== 'active' && !e.status_end_date;
      if (R.formGroup(e, days) !== group) continue;
      if (section && !e.section) noUnit.push(e.full_name);
      const wajbaIn = list => (group === 'shift' ? [...list].reverse().map(d => R.wajbaOn(e.wajbas, d)).find(Boolean) ?? null : null);
      // المنقول بين الوحدتين خلال الشهر يظهر في الوحدتين (استمارة الصباحيين بلا وحدات: مرة واحدة)
      const serving = days.filter(d => !R.outOn(e, d) && groupOn(e.groups, d)), units = [...new Set(serving.map(d => R.sectionOn(e, d)))];
      const split = units.length > 1 && (group === 'shift' || section);
      if (old && (old.full_name !== current.full_name || old.responsibility !== current.responsibility || R.titleAsOf(current, promoted.get(e.id) || [], to, old) !== R.titleAsOf(current, promoted.get(e.id) || [], to))) changed++;
      for (const unit of split ? units : [units.length === 1 ? units[0] : e.section]) {
        if (section && unit !== section) continue;
        const here = d => !split || R.sectionOn(e, d) === unit, mine = serving.filter(here);
        if (only && !(split ? mine : days).some(d => R.wajbaOn(e.wajbas, d) === only)) continue;
        if (noEnd) { excluded.push(e.full_name); break; }
        const cells = days.map(d => (here(d) || R.outOn(e, d) ? R.cellFor(e, d, ctx) : R.OUT)), at = list => list.filter(i => here(days[i]));
        if (cells.includes(null) && !missing.includes(e.full_name)) missing.push(e.full_name);
        const lead = wajbaRole(e.responsibility);
        rows.push({
          id: e.id, name: e.full_name, grp: group, section: unit, responsibility: lead && (lead.section !== unit || (wajbaIn(split ? mine : days) && lead.wajba !== wajbaIn(split ? mine : days))) ? null : e.responsibility, list_order: e.list_order, wajba: wajbaIn(split ? mine : days),
          title: R.titleAsOf(current, promoted.get(e.id) || [], to, live ? null : old), start: R.startOf(e), cells: cells.map(c => c ?? '؟'),
          merges: [...R.newMerge(e, days), ...(split ? R.moveMerges(e, days, unit) : []), ...R.leaveMerges(e, days, cells).map(m => ({ ...m, label: R.mergeLabel(m.type, m.n) }))].sort((x, y) => x.i - y.i),
          swapped: at(days.flatMap((d, i) => (e.swaps[d] ? [i] : []))), manual: at(days.flatMap((d, i) => (e.overrides[d] ? [i] : []))),
          totals: { duty: cells.filter(c => c === 'X').length, leave: days.filter((d, i) => cells[i] !== '—' && !e.overrides[d] && e.leaves.some(l => l.from_date <= d && d <= l.to_date)).length }
        });
      }
    }
    rows.sort(staffOrder);
    return { group, from, to, days, rows, excluded, missing, noUnit, title: R.formTitle(group, from, to) + [section && ` — ${SECTIONS[section]}`, only && ` — الوجبة ${only}`].filter(Boolean).join(''), text: past.text && !live ? { ...getText(), ...past.text } : getText(),
      past: changed || past.text ? { month: ym, live, changed, text: !!past.text } : null };
  }
  // عرض شهر منتهٍ بالبيانات الحالية (تصحيح خطأ إملائي مثلاً)، أو إرجاعه كما كان
  function setFormMonthLive(ym, on) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym || '') || typeof on !== 'boolean') fail('شهر غير صالح');
    return db.tx(() => { const before = liveMonths(getDb()).includes(ym); setMonthLive(getDb(), ym, on); audit('settings', 'months_live', 'update', { month: ym, live_data: before }, { month: ym, live_data: on }); return true; });
  }
  // مسؤول وجبة حلّ تاريخ نقله إلى وجبة أو وحدة أخرى: تسقط مسؤوليته ذلك اليوم لا قبله
  function settleRoles() {
    const today = todayISO();
    return db.tx(() => {
      for (const e of db.all("SELECT id, section, responsibility FROM employees WHERE responsibility LIKE '%\\_w%' ESCAPE '\\'")) {
        const lead = wajbaRole(e.responsibility); if (!lead) continue;
        const w = db.get('SELECT * FROM employee_wajbas WHERE employee_id=? AND from_date<=? AND (to_date IS NULL OR to_date>=?) ORDER BY id DESC', e.id, today, today), moved = movesOf(db, e.id).filter(m => m.day <= today).pop();
        if (!(w && w.wajba !== lead.wajba) && !(moved && moved.to_section !== lead.section)) continue;
        keepEmployee(getDb(), e.id); db.run('UPDATE employees SET responsibility=NULL WHERE id=?', e.id);
        audit('employee', e.id, 'update', { responsibility: e.responsibility }, { responsibility: null }, 'حلّ تاريخ نقله');
      }
      return true;
    });
  }
  const hasWajba = r => !r.cells.includes('؟') || r.cells.some(c => c !== '؟' && c !== '—');
  function ready(q) {
    const m = buildForm(q);
    if (m.missing.length) { // skip_missing: وافق المستخدم على إصدارها بدونهم
      if (q.skip_missing !== true) fail(`لا يمكن التوليد، موظفون بلا وجبة (${m.missing.length}): ${m.missing.slice(0, 10).join('، ')}${m.missing.length > 10 ? ` و${m.missing.length - 10} آخرون` : ''}`);
      // بلا وجبة طوال الشهر: يُترك. وجبته تبدأ خلاله: يبقى، وأيامه الناقصة «—»
      m.rows = m.rows.filter(hasWajba).map(r => ({ ...r, cells: r.cells.map(c => (c === '؟' ? '—' : c)) }));
    }
    if (!m.rows.length) fail('لا يوجد موظفون لهذه الاستمارة');
    return m;
  }
  const rotationResolver = () => {
    const ctx = dutyContext();
    return d => [1, 2, 3, 4].find(w => { const first = R.anchorOn(ctx.wajbaHistory[w], ctx.wajbaDates[w], d); return first && R.isXDay(first, d); }) || null;
  };
  // العرض الشهري والسنوي: وجبة كل يوم من from إلى to (سنة واحدة على الأكثر)
  function getRotation(from, to) {
    if (!isValidISO(from) || !isValidISO(to) || from > to || to > addDays(from, 365)) throw new UserError('فترة غير صالحة');
    const wajbaOf = rotationResolver(), out = [];
    for (let d = from; d <= to; d = addDays(d, 1)) out.push({ date: d, wajba: wajbaOf(d) });
    return out;
  }
  // الرئيسية: من يداوم اليوم ومن هو خارج الدوام بسبب إجازة (قراءة فقط)
  function getHome(today) {
    const t = isValidISO(today) ? today : todayISO();
    const wajbaOf = rotationResolver();
    const ctx = dutyContext();
    const onDuty = [], away = [];
    const load = dutyLoader();
    for (const e of db.all('SELECT * FROM employees')) {
      if (!R.servingOn(e, t)) continue;
      load(e);
      const c = R.cellFor(e, t, ctx);
      const row = { id: e.id, name: e.full_name, title: R.shortTitle(e), group: groupOn(e.groups, t), wajba: R.wajbaOn(e.wajbas, t), grp: groupOn(e.groups, t), section: R.sectionOn(e, t), responsibility: e.responsibility, list_order: e.list_order };
      if (c === 'X') onDuty.push(row); else if (c === 'ع') away.push(row);
    }
    return { today: t, wajba: wajbaOf(t), strip: Array.from({ length: 14 }, (_, i) => addDays(t, i - 1)).map(d => ({ date: d, wajba: wajbaOf(d) })), next: [1, 2, 3].map(n => ({ date: addDays(t, n), wajba: wajbaOf(addDays(t, n)) })), onDuty: onDuty.sort(staffOrder), away: away.sort(staffOrder) };
  }
  // group='both': الصباحيون ثم المناوبون. الموحّد لوحدة واحدة: المجموعة التي لا موظفين فيها تُترك
  const formModels = q => {
    if (q.group !== 'both') return [ready(q)];
    const parts = ['morning', 'shift'].filter(group => !q.section || buildForm({ ...q, group }).rows.some(r => q.skip_missing !== true || hasWajba(r)));
    if (!parts.length) fail('لا يوجد موظفون لهذه الاستمارة');
    return parts.map(group => ready({ ...q, group }));
  };
  const exportFormDocx = (q, file) => { fs.writeFileSync(file, buildDocx(fs.readFileSync(TEMPLATE), formModels(q), { hindi: getDigits() === 'hindi' })); return file; };
  // تُحوَّل النصوص فقط، لا الوسوم ولا CSS
  const formHtml = q => { const html = renderFormHtml(formModels(q), { weekendStyle: getWeekendStyle(), weekendShading: getWeekendShading(), totals: isOn('totals') }); return getDigits() === 'hindi' ? html.replace(/(<style[\s\S]*?<\/style>|<[^>]*>)|([^<]+)/g, (m, tag, text) => tag || toHindi(text)) : html; };
  const formHtmlParts = q => splitPages(formHtml(q));
  const getWeekendStyle = () => ((db.get("SELECT value FROM settings WHERE key='weekend_leave_style'") || {}).value === 'shaded' ? 'shaded' : 'clear');
  function setWeekendStyle(mode) {
    if (!['clear', 'shaded'].includes(mode)) fail('خيار تظليل العطلة غير صالح');
    return db.tx(() => {
      const before = getWeekendStyle();
      db.run("INSERT INTO settings(key,value) VALUES('weekend_leave_style',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", mode);
      audit('settings', 'weekend_leave_style', 'update', { weekend_leave_style: before }, { weekend_leave_style: mode }); return true;
    });
  }
  const getWeekendShading = () => (db.get("SELECT value FROM settings WHERE key='weekend_shading'") || {}).value !== 'off';
  function setWeekendShading(on) {
    if (typeof on !== 'boolean') fail('خيار تظليل العطلة غير صالح');
    return db.tx(() => {
      const before = getWeekendShading();
      db.run("INSERT INTO settings(key,value) VALUES('weekend_shading',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", on ? 'on' : 'off');
      audit('settings', 'weekend_shading', 'update', { weekend_shading: before }, { weekend_shading: on }); return true;
    });
  }
  const getDigits = () => ((db.get("SELECT value FROM settings WHERE key='digits'") || {}).value === 'hindi' ? 'hindi' : 'latin');
  function setDigits(mode) {
    if (!['latin', 'hindi'].includes(mode)) fail('خيار الأرقام غير صالح');
    return db.tx(() => {
      const before = getDigits();
      db.run("INSERT INTO settings(key,value) VALUES('digits',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", mode);
      audit('settings', 'digits', 'update', { digits: before }, { digits: mode }); return true;
    });
  }

  // اقتراح الوجبات من ملف Word (لا يحفظ شيئاً)
  function proposeWajbasFile(file) {
    const buf = fs.readFileSync(file);
    const text = readZipEntries(buf).read('word/document.xml').toString('utf8').replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '');
    const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(text) || fail('لم يُعثر على تاريخ بداية الفترة في الملف');
    const start = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    const shift = db.all("SELECT e.id,e.name_norm,e.full_name FROM employees e JOIN employee_groups g ON g.employee_id=e.id AND g.to_date IS NULL WHERE g.grp='shift'");
    const out = [];
    for (const t of parseDocxTables(buf)) for (const r of t.slice(1)) {
      const e = shift.find(x => x.name_norm === nameKey(r[1] || ''));
      if (e && !out.some(o => o.employee_id === e.id)) out.push({ employee_id: e.id, name: e.full_name, ...R.inferWajba(r.slice(3), start) });
    }
    return { start, rows: out };
  }
  function commitWajbas({ start, rows }) {
    date(start, 'بداية الفترة');
    return guardSwaps(() => {
      for (let w = 1; w <= 4; w++) setWajbaDate(w, addDays(start, w - 1), start);
      checkRotation();
      let n = 0;
      for (const r of rows) {
        if (!r.wajba) continue;
        const open = db.get('SELECT wajba FROM employee_wajbas WHERE employee_id=? AND to_date IS NULL', r.employee_id);
        if (open) continue; // لا يغيّر توزيعاً محفوظاً
        assignWajba(r.employee_id, r.wajba); n++;
      }
      return { assigned: n };
    });
  }
  return { getDigits, setDigits, getWeekendStyle, setWeekendStyle, getWeekendShading, setWeekendShading, saveHoliday, cancelHoliday, saveLeave, cancelLeave: cancel('leaves', 'leave'), undoWajbaChange, setFormMonthLive, leaveWarnings, swapWarnings, setAnnualLeaveDays, settleRoles, saveSwap, cancelSwap, listSwaps, keepAnchor, guardSwaps, setWajbaDates, setWajbaDate, assignWajba, setCell, saveCode, saveText, getRosterData, getHome, getRotation, buildForm, exportFormDocx, formHtml, formHtmlParts, proposeWajbasFile, commitWajbas };
}
module.exports = { createPhase2 };
