'use strict';
// قسم النشاطات: نقاط 1–5 مع سبب، دفعة واحدة. ظاهر افتراضياً، ويمكن إخفاؤه من الإعدادات دون حذف نقاطه
const { isValidISO, todayISO, formatDateAr } = require('../domain/dates');
const { cleanSpaces, nameKey, compareArabic } = require('../domain/arabic');
const { logAudit, nowTs } = require('./audit');
const { GROUP, WAJBA, SERVING, STARTED } = require('./current');
const PAGE = 100;
// الوحدة الحالية للموظف: صباحي، أو رقم وجبته، أو none لمناوب بلا وجبة
const UNITS = [['1', 'الوجبة 1'], ['2', 'الوجبة 2'], ['3', 'الوجبة 3'], ['4', 'الوجبة 4'], ['morning', 'الصباحي'], ['none', 'بلا وجبة']];
// في الخدمة اليوم: التقاعد أو الإخفاء بتاريخ قادم لا يسري قبل موعده 
const servingSql = () => `${SERVING()} AND ${STARTED()}`;
const unitSql = () => `CASE ${GROUP()} WHEN 'morning' THEN 'morning' ELSE COALESCE(CAST(${WAJBA()} AS TEXT),'none') END`;
// الترتيب المعتمد في كل القسم: الأعلى مجموعاً، ثم الأعلى معدلاً، ثم الاسم. المتساوون في المجموع لهم المركز نفسه
function ranked(list) {
  list.sort((a, b) => b.total - a.total || (b.average || 0) - (a.average || 0) || compareArabic(a.name, b.name));
  list.forEach((r, i) => { r.rank = !r.total ? null : i && list[i - 1].total === r.total ? list[i - 1].rank : i + 1; });
  return list;
}

function createActivities({ getDb, UserError }) {
  const fail = m => { throw new UserError(m); };
  const enabled = () => getDb().get("SELECT value FROM settings WHERE key='activities_enabled'")?.value !== '0';
  const need = () => { if (!enabled()) fail('قسم النشاطات مخفي: أظهره من الإعدادات'); };
  const guarded = fn => (...a) => { need(); return fn(...a); };
  const date = (v, label) => (isValidISO(v) ? v : fail(`${label}: تاريخ غير صالح (مثال: 2026-12-25)`));
  // الحد الفارغ = بلا حد
  const period = ({ from, to } = {}) => {
    const a = from ? date(from, 'من') : '0000', b = to ? date(to, 'إلى') : '9999';
    if (a > b) fail('تاريخ النهاية قبل البداية');
    return [a, b];
  };

  function setActivitiesEnabled(on) {
    if (typeof on !== 'boolean') fail('قيمة غير صالحة');
    const db = getDb(), before = enabled();
    if (before === on) return true;
    return db.tx(() => {
      db.run("INSERT INTO settings(key,value) VALUES('activities_enabled',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", on ? '1' : '0');
      logAudit(db, { entity: 'settings', entity_id: 'activities_enabled', action: 'update', before: { enabled: before }, after: { enabled: on } });
      return true;
    });
  }

  // ---------- الأسباب ----------
  const listActivityReasons = () => getDb().all('SELECT r.id, r.name, r.active, (SELECT COUNT(*) FROM activity_points p WHERE p.reason_id=r.id) used FROM activity_reasons r').sort((a, b) => compareArabic(a.name, b.name));
  function saveActivityReason({ id, name, active } = {}) {
    const db = getDb(), clean = cleanSpaces(name) || fail('السبب مطلوب'), norm = nameKey(clean);
    if (clean.length > 100) fail('السبب أطول من 100 خانة');
    return db.tx(() => {
      const before = id ? db.get('SELECT id, name, active FROM activity_reasons WHERE id=?', id) || fail('السبب غير موجود') : null;
      const same = db.get('SELECT id, name, active FROM activity_reasons WHERE name_norm=?', norm);
      if (same && same.id !== before?.id) fail(`السبب موجود مسبقاً: ${same.name}${same.active ? '' : ' (معطّل، يمكنك تفعيله)'}`);
      const after = { name: clean, active: active === undefined ? before?.active ?? 1 : active ? 1 : 0 };
      if (before && before.name === after.name && before.active === after.active) return before.id;
      const rid = before ? (db.run('UPDATE activity_reasons SET name=?, name_norm=?, active=? WHERE id=?', after.name, norm, after.active, before.id), before.id)
        : db.run('INSERT INTO activity_reasons(name,name_norm,active) VALUES (?,?,?)', after.name, norm, after.active).lastId;
      logAudit(db, { entity: 'activity_reason', entity_id: rid, action: before ? 'update' : 'create', before, after });
      return rid;
    });
  }

  // ---------- إعطاء النقاط ----------
  // الموظفون على رأس العمل مرتبين حسب مجموعهم في شهر التاريخ المختار أو سنته أو كل السجل
  function getActivitySheet(day, span = 'month') {
    const len = { month: 7, year: 4, all: 0 }[span] ?? fail('مدة غير صالحة');
    const key = (day ? date(day, 'التاريخ') : todayISO()).slice(0, len);
    return ranked(getDb().all(`SELECT e.id, e.full_name name, COALESCE(e.title, e.raw_title, '') title, e.track_id, ${unitSql()} unit,
        COALESCE((SELECT SUM(points) FROM activity_points p WHERE p.employee_id=e.id AND p.cancelled=0 AND substr(p.date,1,?)=?),0) total
      FROM employees e
      WHERE ${servingSql()}`, len, key));
  }
  const activityRepeats = ({ date: day, reason_id, ids } = {}) => {
    date(day, 'التاريخ');
    const wanted = new Set((ids || []).map(Number));
    return getDb().all('SELECT DISTINCT e.id, e.full_name name FROM activity_points p JOIN employees e ON e.id=p.employee_id WHERE p.cancelled=0 AND p.date=? AND p.reason_id=?', day, reason_id ?? null)
      .filter(x => wanted.has(x.id)).map(x => x.name).sort(compareArabic);
  };
  // الكل أو لا شيء. يعيد رقم الدفعة كي يمكن التراجع عنها
  function saveActivityPoints({ date: day, reason_id, note, items, allow_repeat } = {}) {
    const d = date(day, 'التاريخ'), db = getDb();
    if (d > todayISO()) fail('لا يمكن إعطاء نقاط بتاريخ قادم');
    if (d < '2000-01-01') fail('التاريخ قديم جداً');
    if (cleanSpaces(note).length > 500) fail('الملاحظة أطول من 500 حرف');
    if (!Array.isArray(items) || !items.length) fail('لم تُعطَ نقاط لأي موظف');
    if (!reason_id) fail('اختر السبب');
    const reason = db.get('SELECT * FROM activity_reasons WHERE id=?', reason_id) || fail('السبب غير موجود');
    if (!reason.active) fail('هذا السبب معطّل');
    if (new Set(items.map(x => x.employee_id)).size !== items.length) fail('يوجد موظف مكرر في الدفعة');
    const text = cleanSpaces(note) || null, ts = nowTs();
    return db.tx(() => {
      const batch = (db.get('SELECT MAX(batch_id) m FROM activity_points').m || 0) + 1, saved = [];
      for (const { employee_id, points } of items) {
        const e = db.get('SELECT * FROM employees WHERE id=?', employee_id) || fail('الموظف غير موجود');
        if (!Number.isInteger(points) || points < 1 || points > 5) fail(`${e.full_name}: النقاط من 1 إلى 5`);
        if (e.is_hidden && !(e.hidden_from > todayISO())) fail(`${e.full_name}: موظف مخفي`);
        if (e.hire_date && d < e.hire_date) fail(`${e.full_name}: التاريخ قبل تعيينه`);
        if (e.join_date && d < e.join_date) fail(`${e.full_name}: التاريخ قبل مباشرته في الشعبة`);
        if (e.status !== 'active' && !(e.status_end_date && d <= e.status_end_date)) fail(`${e.full_name}: التاريخ بعد انتهاء خدمته`);
        if (!allow_repeat && db.get('SELECT 1 x FROM activity_points WHERE employee_id=? AND date=? AND reason_id=? AND cancelled=0', e.id, d, reason.id)) fail(`${e.full_name}: أُعطي نقاطاً للسبب نفسه في هذا اليوم`);
        db.run('INSERT INTO activity_points(batch_id,employee_id,points,date,reason_id,reason_text,note,created_at) VALUES (?,?,?,?,?,?,?,?)', batch, e.id, points, d, reason.id, reason.name, text, ts);
        saved.push({ employee_id: e.id, points });
      }
      logAudit(db, { entity: 'activity', entity_id: batch, action: 'create', after: { date: d, reason_text: reason.name, note: text, items: saved } });
      return { batch, count: saved.length };
    });
  }
  function cancelRows(rows, reason) {
    const db = getDb(), why = cleanSpaces(reason) || fail('سبب الإلغاء مطلوب');
    if (!rows.length) fail('النقاط غير موجودة أو ملغاة');
    return db.tx(() => {
      for (const r of rows) db.run('UPDATE activity_points SET cancelled=1, cancel_reason=? WHERE id=?', why, r.id);
      logAudit(db, { entity: 'activity', entity_id: rows[0].batch_id, action: 'cancel', before: { date: rows[0].date, reason_text: rows[0].reason_text, items: rows.map(r => ({ employee_id: r.employee_id, points: r.points })) }, reason: why });
      return true;
    });
  }
  const cancelActivity = (id, reason) => cancelRows(getDb().all('SELECT * FROM activity_points WHERE id=? AND cancelled=0', id), reason);
  const cancelActivityBatch = (batch, reason) => cancelRows(getDb().all('SELECT * FROM activity_points WHERE batch_id=? AND cancelled=0', batch), reason);

  // تصحيح النقاط أو الملاحظة مع بقاء القيمة القديمة في سجل الحركات
  function editActivity(id, { points, note } = {}) {
    const db = getDb(), r = db.get('SELECT * FROM activity_points WHERE id=? AND cancelled=0', id) || fail('النقاط غير موجودة أو ملغاة');
    if (!Number.isInteger(points) || points < 1 || points > 5) fail('النقاط من 1 إلى 5');
    const text = note === undefined ? r.note : cleanSpaces(note) || null;
    if (points === r.points && text === r.note) return true;
    const row = (p, n) => ({ date: r.date, reason_text: r.reason_text, note: n, items: [{ employee_id: r.employee_id, points: p }] });
    return db.tx(() => {
      db.run('UPDATE activity_points SET points=?, note=? WHERE id=?', points, text, id);
      logAudit(db, { entity: 'activity', entity_id: r.batch_id, action: 'update', before: row(r.points, r.note), after: row(points, text) });
      return true;
    });
  }

  // ---------- السجل والملخص ----------
  function listActivities(f = {}) {
    const [a, b] = period(f), w = ['p.date BETWEEN ? AND ?'], args = [a, b];
    if (f.employee_id) { w.push('p.employee_id=?'); args.push(Number(f.employee_id)); }
    if (f.reason_id) { w.push('p.reason_id=?'); args.push(Number(f.reason_id)); }
    if (!f.cancelled) w.push('p.cancelled=0'); // الملغاة عند الطلب فقط
    const from = `FROM activity_points p JOIN employees e ON e.id=p.employee_id WHERE ${w.join(' AND ')}`, db = getDb();
    const { n, s } = db.get(`SELECT COUNT(*) n, COALESCE(SUM(CASE WHEN p.cancelled=0 THEN p.points END),0) s ${from}`, ...args);
    const pages = Math.max(1, Math.ceil(n / PAGE)), page = Math.min(pages, Math.max(1, Number(f.page) || 1));
    return { total: n, sum: s, page, pages, rows: db.all(`SELECT p.*, e.full_name name, (SELECT COUNT(*) FROM activity_points x WHERE x.batch_id=p.batch_id AND x.cancelled=0) batch_count, (SELECT SUM(points) FROM activity_points x WHERE x.batch_id=p.batch_id AND x.cancelled=0) batch_sum ${from} ORDER BY p.date DESC, p.batch_id DESC, p.points DESC, p.id LIMIT ${PAGE} OFFSET ?`, ...args, (page - 1) * PAGE) };
  }
  // unit = وجبة أو الصباحي، sort = name للأبجدي. all = مع من لم يحصل على نقاط (على رأس العمل وغير مخفي)
  function activitySummary(f = {}) {
    const [a, b] = period(f), unit = f.unit || null;
    if (unit && !UNITS.some(u => u[0] === unit)) fail('عرض غير صالح');
    if (f.sort && !['points', 'name'].includes(f.sort)) fail('ترتيب غير صالح');
    // المركز يُحسب داخل العرض المختار، ثم يُرتَّب أبجدياً إن طُلب
    const list = ranked(getDb().all(`SELECT e.id, e.full_name name, ${unitSql()} unit, COALESCE(SUM(p.points),0) total, COUNT(p.id) times, MAX(p.date) last
      FROM employees e LEFT JOIN activity_points p ON p.employee_id=e.id AND p.cancelled=0 AND p.date BETWEEN ? AND ?
      WHERE p.id IS NOT NULL OR (? AND ${servingSql()}) GROUP BY e.id`, a, b, f.all ? 1 : 0)
      .map(r => ({ ...r, average: r.times ? Math.round(r.total / r.times * 10) / 10 : 0 })).filter(r => !unit || r.unit === unit));
    return f.sort === 'name' ? list.sort((x, y) => compareArabic(x.name, y.name)) : list;
  }
  // نقاط موظف واحد: المجموع ومركزه وتوزيعها على الأسباب
  function employeeActivity(id, f = {}) {
    const [a, b] = period(f), db = getDb(), e = db.get('SELECT id, full_name name FROM employees WHERE id=?', id) || fail('الموظف غير موجود');
    const all = activitySummary(f), mine = all.find(r => r.id === e.id);
    return { ...e, total: mine?.total || 0, times: mine?.times || 0, average: mine?.average || 0, rank: mine?.rank || null, of: all.length,
      reasons: db.all('SELECT COALESCE(r.name, p.reason_text) name, SUM(p.points) total, COUNT(*) times FROM activity_points p LEFT JOIN activity_reasons r ON r.id=p.reason_id WHERE p.employee_id=? AND p.cancelled=0 AND p.date BETWEEN ? AND ? GROUP BY COALESCE(r.name, p.reason_text)', id, a, b).sort((x, y) => y.total - x.total || compareArabic(x.name, y.name)),
      rows: db.all('SELECT * FROM activity_points WHERE employee_id=? AND cancelled=0 AND date BETWEEN ? AND ? ORDER BY date DESC, id DESC LIMIT 200', id, a, b) };
  }
  // grouped = جدول لكل وجبة وللصباحي، بترتيب ومراكز مستقلة
  function activityReport(f = {}) {
    const day = v => formatDateAr(v).long, label = u => UNITS.find(x => x[0] === u)?.[1];
    const span = [f.from && `من ${day(f.from)}`, f.to && `إلى ${day(f.to)}`].filter(Boolean).join(' ') || 'كل السجل';
    const order = f.sort === 'name' ? 'حسب الترتيب الأبجدي' : 'من الأعلى نقاطاً', sum = (rows, k) => rows.reduce((n, r) => n + r[k], 0);
    const section = (heading, rows) => ({ heading, heads: ['المركز', 'الاسم', 'الوجبة', 'مجموع النقاط', 'عدد الأعمال', 'المعدل'],
      rows: [...rows.map(r => [r.rank ?? '—', r.name, label(r.unit), r.total, r.times, r.times ? r.average : '—']), ...(rows.length ? [['', 'المجموع', '', sum(rows, 'total'), sum(rows, 'times'), '']] : [])] });
    const sections = f.grouped ? UNITS.map(([unit, name]) => [name, activitySummary({ ...f, unit })]).filter(x => x[1].length).map(([name, rows]) => section(`${name}، ${order}`, rows))
      : [section(f.unit ? `${label(f.unit)}، ${order}` : order, activitySummary(f))];
    return { title: `ترتيب الموظفين حسب نقاط النشاطات: ${span}`, sections: sections.length ? sections : [section(order, [])] };
  }

  return { getActivitiesEnabled: enabled, setActivitiesEnabled,
    ...Object.fromEntries(Object.entries({ listActivityReasons, saveActivityReason, getActivitySheet, activityRepeats, saveActivityPoints, cancelActivity, cancelActivityBatch, editActivity, listActivities, activitySummary, employeeActivity, activityReport }).map(([k, fn]) => [k, guarded(fn)])) };
}
module.exports = { createActivities };
