'use strict';
// التواريخ تُخزَّن نصاً ISO (YYYY-MM-DD) بلا منطقة زمنية. كل الحساب هنا بالأرقام الصحيحة (UTC) لتفادي أي انزياح.
const MONTHS_AR = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function daysInMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); } // m: 1..12

function isValidISO(s) {
  if (typeof s !== 'string') return false;
  const m = ISO_RE.exec(s);
  if (!m) return false;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (y < 1900 || y > 2200 || mo < 1 || mo > 12) return false;
  return d >= 1 && d <= daysInMonth(y, mo);
}

function addDays(iso, n) {
  if (!isValidISO(iso)) throw new Error('تاريخ غير صالح: ' + iso);
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

// يعيد { long: "20 كانون الأول 2026", short: "2026/12/20", both } بأرقام لاتينية
function formatDateAr(iso) {
  if (!isValidISO(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const long = `${d} ${MONTHS_AR[m - 1]} ${y}`;
  const short = `${y}/${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}`;
  return { long, short, both: `${long} (${short})` };
}

function todayISO(now = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

// تسليم الوجبات الساعة 7 صباحاً: قبلها تبقى وجبة أمس هي المداومة
const HANDOVER_HOUR = 7;
const dutyDay = (now = new Date()) => (now.getHours() < HANDOVER_HOUR ? addDays(todayISO(now), -1) : todayISO(now));

// مضى على آخر يوم في شهر iso أكثر من 15 يوماً
const OLD_MONTH_DAYS = 15;
const oldMonth = (iso, today) => { const [y, m] = iso.split('-').map(Number); return today > addDays(`${iso.slice(0, 7)}-${daysInMonth(y, m)}`, OLD_MONTH_DAYS); };

const api = { oldMonth, HANDOVER_HOUR, dutyDay, MONTHS_AR, isValidISO, addDays, formatDateAr, todayISO, daysInMonth };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else globalThis.HRDates = api; // يُحمَّل في الواجهة بوسم script (مصدر واحد للمنطق)
