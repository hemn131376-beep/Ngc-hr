'use strict';
// التقييم لفترة خدم فيها الموظف. period: YYYY أو YYYY-MM
function checkServed(e, period, fail) {
  const start = e.join_date || e.hire_date, cut = d => d.slice(0, period.length);
  if (period.slice(0, 4) < '2000') fail('السنة قديمة جداً');
  if (start && period < cut(start)) fail(`${e.full_name}: الفترة قبل مباشرته`);
  if (e.status !== 'active' && !(e.status_end_date && period <= cut(e.status_end_date))) fail(`${e.full_name}: الفترة بعد انتهاء خدمته`);
}
// هل كان قد باشر في السنة؟ (للمطبوع والشاشة)
const startedBy = (e, year) => { const s = e.join_date || e.hire_date; return !s || s.slice(0, 4) <= String(year); };
module.exports = { checkServed, startedBy };
