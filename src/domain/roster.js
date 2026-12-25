'use strict';
// منطق الدوام: دوال نقية بلا DB ولا UI
const { addDays, daysInMonth, isValidISO, MONTHS_AR } = require('./dates');
const { groupOn } = require('./employee');
const { cleanSpaces } = require('./arabic');
const OUT = '—';
const dayNum = iso => Date.parse(iso + 'T00:00:00Z') / 86400000;
const weekday = iso => new Date(iso + 'T00:00:00Z').getUTCDay(); // 5 جمعة، 6 سبت
const inRange = (d, r) => r.from_date <= d && d <= r.to_date;

function periodDays(from, to) {
  if (!isValidISO(from) || !isValidISO(to)) throw new Error('فترة غير صالحة');
  const n = dayNum(to) - dayNum(from) + 1;
  if (n < 28 || n > 31) throw new Error('طول الفترة يجب أن يكون بين 28 و31 يوماً');
  return Array.from({ length: n }, (_, i) => addDays(from, i));
}
function monthPeriod(y, m) {
  const p = n => String(n).padStart(2, '0');
  return { from: `${y}-${p(m)}-01`, to: `${y}-${p(m)}-${p(daysInMonth(y, m))}` };
}
const isXDay = (first, d) => ((dayNum(d) - dayNum(first)) % 4 + 4) % 4 === 0;

const wajbaOn = (hist, d) => (hist.find(h => (h.from_date == null || h.from_date <= d) && (h.to_date == null || d <= h.to_date)) || {}).wajba ?? null;
// تاريخ أول دوام الفعّال: تجاوز الموظف ثم وجبته
// القيمة السارية يوم d: أول قيمة قديمة لم ينتهِ سريانها، وإلا الحالية
const anchorOn = (history, current, d) => { const r = [...(history || [])].sort((a, b) => a.until_date.localeCompare(b.until_date)).find(x => d < x.until_date); return r ? r.first_x_date : current; };
const firstXOn = (emp, d, ctx) => {
  const own = anchorOn(emp.anchorHistory, emp.first_x_date, d);
  if (own) return own;
  const w = wajbaOn(emp.wajbas || [], d);
  return anchorOn((ctx.wajbaHistory || {})[w], (ctx.wajbaDates || {})[w], d) || null;
};
// خارج الخدمة أو مخفي من هذا التاريخ
// أول يوم له في الشعبة: المباشرة أو التعيين أو بداية أول مجموعة، أيها أحدث. null = موجود من قبل
const startOf = e => {
  const g = (e.groups || []).map(x => x.from_date);
  return [e.join_date, e.hire_date, g.length && g.every(Boolean) ? [...g].sort()[0] : null].filter(Boolean).sort().pop() || null;
};
const outOn = (emp, d) => !!((emp.hire_date && d < emp.hire_date) || (emp.join_date && d < emp.join_date) || (emp.status_end_date && d > emp.status_end_date) || (emp.hidden_from && d >= emp.hidden_from));

// سجل لا يُعتمد عليه في أي يوم: مخفي كسجل خاطئ، أو منتهية خدمته بلا تاريخ
const voidRecord = e => !!((e.is_hidden && !e.hidden_from) || (e.status !== 'active' && !e.status_end_date));
// هل الموظف في الخدمة وظاهر يوم d؟ (التقاعد أو الإخفاء بتاريخ قادم لا يسري قبل موعده)
const servingOn = (e, d) => !voidRecord(e) && !outOn(e, d);

// يعيد الرمز، أو null إن تعذر الحساب (مناوب بلا وجبة)
function cellFor(emp, d, ctx) {
  if (outOn(emp, d)) return OUT;
  const grp = groupOn(emp.groups, d); // كل يوم بقواعد مجموعته في ذلك اليوم
  if (!grp) return OUT;
  const manual = (emp.overrides || {})[d];
  if (manual) return manual;
  const onLeave = (emp.leaves || []).some(l => inRange(d, l));
  if (grp === 'morning') {
    if (weekday(d) === 5 || weekday(d) === 6) return 'س';
    if ((ctx.holidays || []).some(h => inRange(d, h))) return 'ط';
  } else {
    const swap = (emp.swaps || {})[d]; // تبديل مناوبة مسجَّل
    if (swap) return swap === 'X' && onLeave ? 'ع' : swap;
    const first = firstXOn(emp, d, ctx);
    if (!first) return null;
    if (!isXDay(first, d)) return 'س';
  }
  return onLeave ? 'ع' : 'X';
}
// الموظف يظهر مرة واحدة: في استمارة مجموعته بآخر يوم خدمة له ضمن الفترة
function formGroup(emp, days) {
  for (let i = days.length - 1; i >= 0; i--) {
    const d = days[i];
    if (outOn(emp, d)) continue;
    const g = groupOn(emp.groups, d);
    if (g) return g;
  }
  return null;
}
// دمج أيام الإجازة المتتالية (يومان فأكثر) في خلية واحدة. يشمل أيام الراحة والعطل داخل نطاق الإجازة،
// ويتوقف عند «—» (خارج الخدمة) وعند أي تعديل يدوي للخلية. أيقونة اليوم الواحد تبقى كما هي.
function leaveMerges(emp, days, cells) {
  const out = [], ov = emp.overrides || {};
  for (const l of emp.leaves || []) {
    const ok = k => inRange(days[k], l) && cells[k] !== OUT && !ov[days[k]];
    let i = 0;
    while (i < days.length) {
      if (!ok(i)) { i++; continue; }
      let j = i;
      while (j + 1 < days.length && ok(j + 1)) j++;
      if (j > i) out.push({ i, n: j - i + 1, type: l.type });
      i = j + 1;
    }
  }
  return out.sort((a, b) => a.i - b.i);
}
// الأيام التي تسبق انضمام الموظف ضمن الفترة: خلية واحدة «موظف جديد في الشعبة» بشكل الإجازة
function newMerge(emp, days) {
  const start = startOf(emp), n = start ? days.filter(d => d < start).length : 0;
  return n && n < days.length ? [{ i: 0, n, type: 'new', label: n > 3 ? 'موظف جديد في الشعبة' : n > 1 ? 'موظف جديد' : 'جديد' }] : [];
}
// وحدة الموظف يوم d: الحالية ما لم يُنقل بعده. moves مرتبة بالتاريخ
const sectionOn = (e, d) => (e.moves || []).find(m => d < m.day)?.from_section ?? e.section ?? null;
const UNIT_SHORT = { gate: 'البوابات', cameras: 'الكاميرات' };
// أيام الموظف خارج الوحدة section: قبل انتقاله إليها «تم نقله من…»، وبعد خروجه منها «تم نقله إلى…»
function moveMerges(emp, days, section) {
  const away = d => !outOn(emp, d) && !!groupOn(emp.groups, d) && sectionOn(emp, d) !== section, out = [];
  let seen = false;
  for (let i = 0; i < days.length;) {
    if (!away(days[i])) { seen = seen || !outOn(emp, days[i]); i++; continue; }
    let j = i; while (j + 1 < days.length && away(days[j + 1])) j++;
    const n = j - i + 1, dir = seen ? 'إلى' : 'من', unit = UNIT_SHORT[sectionOn(emp, days[seen ? i : j])];
    // الوحدة الجديدة مُسحت من بيانات الموظف: لا يُذكر اسمها
    if (!unit) out.push({ i, n, type: 'move', label: n > 2 ? 'نُقل من الوحدة' : 'نُقل' });
    else out.push({ i, n, type: 'move', label: n > 4 ? `تم نقله ${dir} وحدة ${unit}` : n > 2 ? `تم نقله ${dir} ${unit}` : n > 1 ? `${dir} ${unit}` : 'نُقل' });
    i = j + 1;
  }
  return out;
}
const LEAVE_FULL = { annual: 'إجازة اعتيادية', sick: 'إجازة مرضية', dispatch: 'إفادة', course: 'دورة خارج الشركة' };
const LEAVE_SHORT = { annual: 'اعتيادية', sick: 'مرضية', dispatch: 'إفادة', course: 'دورة' };
const mergeLabel = (type, n) => (n >= 4 ? LEAVE_FULL : LEAVE_SHORT)[type] || '';
const overlaps = (list, from, to) => list.some(r => r.from_date <= to && from <= r.to_date);

// اختصار العنوان: المستورد كما هو، وإلا رئيس→ر. ومعاون→م.
function shortTitle(emp) {
  if (cleanSpaces(emp.raw_title)) return cleanSpaces(emp.raw_title);
  const w = cleanSpaces(emp.title).split(' ').filter(Boolean);
  let out = '', i = 0;
  while (i < w.length - 1 && (w[i] === 'معاون' || w[i] === 'رئيس')) out += w[i++] === 'معاون' ? 'م.' : 'ر.';
  return (out ? out + ' ' : '') + w.slice(i).join(' ');
}
// العنوان الساري بتاريخ معيّن: إن وُجد ترقية بعده يؤخذ ما كان قبل أقرب ترقية لاحق
// kept: ما حُفظ قبل تعديل يدوي لاحق (printed.js). يغلب إلا على ترقية أسبق منه تسجيلاً
function titleAsOf(emp, promotions, date, kept) {
  if (kept) {
    const done = promotions.filter(p => !p.cancelled), old = done.filter(p => p.date > date && p.id <= kept.promo_id);
    if (old.length) return titleAsOf(emp, old, date);
    // ترقية سُجّل بعد التعديل وتاريخه ضمن الشهر أو قبله
    const late = done.filter(p => p.date <= date && p.id > kept.promo_id).sort((a, b) => b.date.localeCompare(a.date))[0];
    if (late) return shortTitle({ title: late.to_title });
    return shortTitle(kept) || titleAsOf(emp, promotions, date);
  }
  const next = promotions.filter(p => !p.cancelled && p.date > date).sort((a, b) => a.date.localeCompare(b.date))[0];
  if (!next) return shortTitle(emp);
  let before = null;
  try { before = JSON.parse(next.before_state); } catch { /* سجل قديم بلا لقطة */ }
  return shortTitle(before || { title: next.from_title });
}
const dmy = iso => { const [y, m, d] = iso.split('-').map(Number); return `${d}/${m}/${y}`; };
function formTitle(grp, from, to) {
  const [y, m] = to.split('-').map(Number);
  return `استمارة دوام الموظفين ${grp === 'morning' ? 'الصباحيين' : 'المناوبين'} لشهر ${MONTHS_AR[m - 1]} وللفترة من ${dmy(from)} ولغاية ${dmy(to)}`;
}

// استنتاج الوجبة من صف مستورد. cells[i] = رمز اليوم i ابتداءً من start
function inferWajba(cells, start) {
  const count = [0, 0, 0, 0];
  cells.forEach((c, i) => { if (/^x$/i.test(c)) count[i % 4]++; });
  const max = Math.max(...count);
  if (!max || count.filter(c => c === max).length > 1) return { wajba: null, first_x_date: null, needsDecision: true, irregular: [] };
  const r = count.indexOf(max);
  const irregular = [];
  cells.forEach((c, i) => {
    const due = i % 4 === r;
    if (due ? !/^x$/i.test(c) && c !== 'ع' : /^x$/i.test(c)) irregular.push(addDays(start, i));
  });
  return { wajba: r + 1, first_x_date: addDays(start, r), needsDecision: irregular.length > 0, irregular };
}
module.exports = { sectionOn, moveMerges, startOf, newMerge, servingOn, voidRecord, outOn, anchorOn, leaveMerges, mergeLabel, OUT, periodDays, monthPeriod, isXDay, wajbaOn, cellFor, formGroup, overlaps, shortTitle, titleAsOf, formTitle, inferWajba, weekday };
