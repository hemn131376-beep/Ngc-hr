'use strict';
// الشهر المنتهي يبقى كما طُبع: قبل تغيير اسم أو عنوان أو مسؤولية أو نص رأس/توقيع تُحفظ القيمة القديمة لما قبل الشهر الجاري
const { todayISO } = require('../domain/dates');
const FIELDS = ['full_name', 'title', 'raw_title', 'responsibility'];
const monthStart = () => todayISO().slice(0, 8) + '01';

function keep(db, scope, ref, data) {
  const until = monthStart();
  // أول قيمة في الشهر هي التي طُبعت بها الأشهر السابقة
  if (db.get('SELECT 1 x FROM printed_history WHERE scope=? AND ref_id=? AND until_day=?', scope, ref, until)) return;
  const last = scope === 'employee' ? db.get('SELECT MAX(id) n FROM promotions WHERE employee_id=?', ref).n || 0 : 0;
  db.run('INSERT INTO printed_history(scope,ref_id,until_day,data,promo_id) VALUES (?,?,?,?,?)', scope, ref, until, JSON.stringify(data), last);
}
// يُستدعى قبل UPDATE، داخل المعاملة نفسها
const keepEmployee = (db, id) => keep(db, 'employee', id, db.get(`SELECT ${FIELDS.join(',')} FROM employees WHERE id=?`, id));
const keepText = (db, text) => keep(db, 'text', 0, text);

// القيم السارية في شهر آخر يوم فيه to: أول سجل ينتهي سريانه بعده. null = لم يتغير شيء بعده
function printedAt(db, to) {
  const out = { employee: new Map(), text: null };
  for (const r of db.all('SELECT * FROM printed_history WHERE until_day>? ORDER BY until_day DESC', to)) {
    const v = { ...JSON.parse(r.data), promo_id: r.promo_id };
    if (r.scope === 'text') out.text = v; else out.employee.set(r.ref_id, v);
  }
  if (out.text) delete out.text.promo_id;
  return out;
}

// أشهر اختار المستخدم أن تعرض البيانات الحالية
const liveMonths = db => JSON.parse(db.get("SELECT value FROM settings WHERE key='months_live'")?.value || '[]');
function setMonthLive(db, ym, on) {
  const list = new Set(liveMonths(db)); if (on) list.add(ym); else list.delete(ym);
  db.run("INSERT INTO settings(key,value) VALUES('months_live',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify([...list].sort()));
}
module.exports = { keepEmployee, keepText, printedAt, liveMonths, setMonthLive, monthStart };
