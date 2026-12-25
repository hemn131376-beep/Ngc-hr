'use strict';
// العلاوات السنوية المتوقعة (دالة نقية). الأساس: قانون رواتب موظفي الدولة والقطاع العام رقم 22 لسنة 2008
//   المادة 5: علاوة عند إكمال كل سنة خدمة. المادة 6 والجدول الملحق: مدة الترقية 4 سنوات للدرجات 10–6 و5 سنوات للدرجات 5–2. المادة 7: الترقية نافذ من تاريخ الاستحقاق
// (المستخدم) كل علاوة «مرحلة» داخل الدرجة: 4 مراحل أو 5 بعدد سنوات المدة، والمرحلة الأخيرة تقع في يوم الترقية نفسه، ثم تبدأ المراحل من 1 في الدرجة الجديدة
const { isValidISO } = require('./dates');
const { addMonths } = require('./promotion');
const LEGAL_MONTHS = Object.freeze({ 10: 48, 9: 48, 8: 48, 7: 48, 6: 48, 5: 60, 4: 60, 3: 60, 2: 60 });

// monthsFor(grade): مدة الدرجة بالأشهر أو null
// يعيد { rows:[{type:'increment'|'promotion', date, grade, toGrade, stage, past, recorded}], next, nextPromotion, stage, stages, late, basis, notes } أو { error }
function incrementSchedule({ hire = null, grade = null, lastPromotion = null, lastIncrement = null, nextPromotion = null, monthsFor = g => LEGAL_MONTHS[g] ?? null, today, until = 'promotion' }) {
  for (const d of [hire, lastPromotion, lastIncrement, nextPromotion]) if (d && !isValidISO(d)) return { error: 'تاريخ غير صالح (مثال: 2026-12-25)' };
  if (hire && lastPromotion && lastPromotion < hire) return { error: 'آخر ترقية قبل تاريخ التعيين' };
  if (nextPromotion && nextPromotion <= (lastPromotion || hire || '')) return { error: 'الترقية القادمة يجب أن يلي التعيين وآخر ترقية' };
  const months = grade ? monthsFor(grade) : null, notes = [];
  // بداية المدة الحالية: آخر ترقية، أو المستنتج من الترقية القادمة، أو التعيين
  let start = lastPromotion, basis = 'آخر ترقية';
  if (!start && nextPromotion && months) {
    start = addMonths(nextPromotion, -months); basis = 'الترقية القادمة ومدة الدرجة';
    if (hire && start < hire) { start = hire; basis = 'تاريخ التعيين'; }
  }
  if (!start && hire) { start = hire; basis = 'تاريخ التعيين'; }
  if (!start) return { error: nextPromotion ? 'أدخل الدرجة أو تاريخ التعيين' : 'أدخل تاريخ التعيين أو آخر ترقية' };
  // بلا آخر ترقية ولا ترقية قادم: التعيين وحده يكفي للعلاوة، ولموعد الترقية إن كانت المدة الأولى لم تنتهِ
  let due = nextPromotion || (months && grade > 1 ? addMonths(start, months) : null);
  if (!lastPromotion && !nextPromotion && due && due < today) { due = null; notes.push('مضت المدة الأولى منذ التعيين ولا يوجد تاريخ آخر ترقية: موعد الترقية القادمة غير معروف.'); }
  if (!due && grade !== 1 && !notes.length) notes.push(grade ? 'مدة هذه الدرجة غير محددة: موعد الترقية غير معروف.' : 'الدرجة غير معروفة: موعد الترقية غير معروف.');
  if (lastIncrement && lastIncrement < start) lastIncrement = null; // من مدة سابقة
  const rows = [], past = d => d < today;
  const span = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / (365.25 * 86400000));
  let g = grade, n = 0, stages = null, cur = 0;
  const total = () => { const m = g && monthsFor(g); return m ? Math.round(m / 12) : due ? span(start, due) : null; };
  if (lastIncrement) { n = Math.max(1, span(start, lastIncrement)); rows.push({ type: 'increment', date: lastIncrement, grade: g, stage: n, past: true, recorded: true }); }
  for (let period = 0; period < 12; period++) {
    const from = period === 0 && lastIncrement ? lastIncrement : start, open = !due, all = total();
    for (let k = 1; k <= 60; k++) {
      const d = addMonths(from, 12 * k);
      if (due && d >= due) break;
      rows.push({ type: 'increment', date: d, grade: g, stage: ++n, past: past(d) });
      if (open && !past(d) && rows.filter(r => !r.past).length >= 5) break;
    }
    // الدرجة الحالية: آخر مرحلة مضت من عدد مراحلها
    if (stages === null) { stages = all; cur = rows.filter(r => r.past).pop()?.stage || 0; }
    if (!due) break;
    // المرحلة الأخيرة مع الترقية. إن تأخرت الترقية عن مدتها فالمراحل اكتملت قبلها
    rows.push({ type: 'promotion', date: due, grade: g, toGrade: g ? g - 1 : null, stage: all && n >= all ? null : ++n, past: past(due) });
    if (due < today) { notes.push(`الترقية المستحقة في ${due} غير مسجَّلة. حُسب ما بعدها على أنها نافذة من تاريخ استحقاقها.`); stages = null; }
    if (due >= today && until !== 'top') break;
    start = due; g = g ? g - 1 : null; n = 0;
    const m = g && g > 1 ? monthsFor(g) : null;
    due = m ? addMonths(start, m) : null;
    if (!g) break;
  }
  const next = rows.find(r => r.stage && !r.past) || null, promo = rows.find(r => r.type === 'promotion' && !r.past) || null;
  // علاوة مسجَّلة ومضت بعدها سنة بلا تسجيل التالية
  const late = lastIncrement ? rows.find(r => r.stage && r.past && !r.recorded) || null : null;
  return { rows, next, nextPromotion: promo, stage: cur, stages, late, basis, notes: [...new Set(notes)] };
}
module.exports = { LEGAL_MONTHS, incrementSchedule };
