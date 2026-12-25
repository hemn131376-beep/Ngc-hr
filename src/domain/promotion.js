'use strict';
// محرك الترقية: دوال نقية بلا DB ولا UI
const { isValidISO, daysInMonth, addDays } = require('./dates');
const { nameKey } = require('./arabic');
const GRADES_AR = ['ممتاز', 'جيد جداً', 'جيد', 'متوسط'];
const REQUIRED = { specialty: 2, development: 2 };

// إضافة/طرح أشهر مع القص لآخر يوم صحيح
function addMonths(iso, n) {
  if (!isValidISO(iso) || !Number.isInteger(n)) throw new Error('مدخلات غير صالحة');
  const [y, m, d] = iso.split('-').map(Number);
  const t = y * 12 + (m - 1) + n, ny = Math.floor(t / 12), nm = t - ny * 12 + 1;
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, daysInMonth(ny, nm))).padStart(2, '0')}`;
}

// السقف لكل سنة تقويمية على كل كتب السنة (حتى التي قبل الترقية)، ثم يُحتسب المختار المؤرَّخ بعد آخر ترقية فقط.
// cap = null يعني بلا سقف
// today: ما تاريخه بعده لا يُحتسب ولا يشغل السقف
function classifyLetters(letters, lastPromotion, cap, today = null) {
  const future = l => today != null && l.date > today;
  const rank = new Map();
  const byYear = {};
  for (const l of letters) if (!l.voided && !future(l)) (byYear[l.date.slice(0, 4)] ||= []).push(l);
  for (const list of Object.values(byYear))
    [...list].sort((a, b) => b.months - a.months || a.date.localeCompare(b.date) || a.id - b.id).forEach((l, i) => rank.set(l, i));
  return letters.map(l => {
    let why = null;
    if (l.voided) why = 'مُبطَل';
    else if (future(l)) why = 'تاريخه لم يأتِ بعد';
    else if (cap != null && rank.get(l) >= cap) why = 'فوق السقف السنوي';
    else if (!lastPromotion) why = 'لا يوجد تاريخ آخر ترقية';
    else if (l.date <= lastPromotion) why = 'قبل آخر ترقية';
    return { ...l, counted: !why, why };
  });
}

function courseStatus(courses, lastPromotion, today = null) {
  const have = { specialty: 0, development: 0 };
  const seen = new Set(); // الدورة المسجلة مرتين (النوع والاسم والتاريخ نفسها) تُحتسب مرة
  for (const c of courses) if (!c.cancelled && lastPromotion && c.date > lastPromotion && (today == null || c.date <= today)) {
    const key = c.name ? `${c.type}|${nameKey(c.name)}|${c.date}` : null;
    if (key && seen.has(key)) continue;
    seen.add(key); have[c.type]++;
  }
  const names = { specialty: 'دورة اختصاص', development: 'دورة تطويرية' };
  const missing = [];
  for (const k of Object.keys(REQUIRED)) { const n = REQUIRED[k] - have[k]; if (n > 0) missing.push(n === 1 ? names[k] : `${n} ${k === 'specialty' ? 'دورات اختصاص' : 'دورات تطويرية'}`); }
  return { have, missing };
}

// durations: [{grade, track_id|null, months}] ؛ مدة المسار تتقدم على العامة
function durationFor(durations, grade, trackId) {
  const d = durations.find(x => x.grade === grade && x.track_id != null && x.track_id === trackId && x.months != null)
    || durations.find(x => x.grade === grade && x.track_id == null && x.months != null);
  return d ? d.months : null;
}

function evaluatePromotion({ employee: e, letters = [], courses = [], durations = [], cap = 3, waiver = null, today }) {
  const out = { state: 'excluded', reason: null, warnings: [], due: null, last: e.last_promotion_date || null, duration: null,
    letters: classifyLetters(letters, e.last_promotion_date, cap, today), courses: courseStatus(courses, e.last_promotion_date, today),
    lettersMonths: 0, manual: Math.max(-600, Math.min(600, e.manual_months_adjust || 0)), /* قيم قديمة خارج الحد */ manualReason: e.manual_adjust_reason || null, waiver };
  out.lettersMonths = out.letters.filter(l => l.counted).reduce((s, l) => s + l.months, 0);
  if (e.status !== 'active') return { ...out, reason: 'ليس على رأس العمل' };
  if (e.employment_type === 'contract' || e.employment_type === 'wages') return { ...out, reason: 'العقود والأجور لا تشملهم الترقية' };
  if (!e.employment_type) out.warnings.push('نوع التوظيف غير محدد: حُسب كالدائم');
  if (e.grade === 1) return { ...out, reason: 'أعلى درجة' };
  const miss = [e.grade == null && 'الدرجة', !out.last && 'تاريخ آخر ترقية'].filter(Boolean);
  if (miss.length) return { ...out, state: 'incomplete', reason: 'بيانات ناقصة: ' + miss.join('، ') };
  out.duration = durationFor(durations, e.grade, e.track_id);
  if (out.duration == null) return { ...out, state: 'no-duration', reason: 'مدة غير محددة' };
  const due = addMonths(out.last, out.duration - out.lettersMonths - out.manual);
  out.due = due < out.last ? out.last : due;
  if (out.courses.missing.length && !waiver) return { ...out, state: 'blocked', reason: 'غير مستحق: ينقص ' + out.courses.missing.join(' و') };
  return { ...out, state: out.due <= today ? 'eligible' : 'waiting' };
}

// ضمن المهلة: المتأخرون والمستحقون خلال N يوماً (ومنهم من تنقصه دورات)
const withinLead = (r, today, lead) => !!r.due && ['eligible', 'waiting', 'blocked'].includes(r.state) && r.due <= addDays(today, lead);
module.exports = { GRADES_AR, addMonths, classifyLetters, courseStatus, durationFor, evaluatePromotion, withinLead };
