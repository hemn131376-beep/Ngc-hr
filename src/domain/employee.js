'use strict';
const { ROLES, SECTIONS, wajbaRole } = require('./roles');
const { isValidISO, addDays, todayISO } = require('./dates');
const { cleanSpaces, nameKey } = require('./arabic');

const MAX_MANUAL_MONTHS = 600;
const EMPLOYMENT = ['permanent', 'contract', 'wages'];
const STATUSES = ['active', 'transferred', 'retired', 'resigned'];
const GROUPS = ['morning', 'shift'];
const LABELS = {
  employment: { permanent: 'دائم', contract: 'عقد', wages: 'أجور' },
  status: { active: 'على رأس العمل', transferred: 'منقول', retired: 'متقاعد', resigned: 'مستقيل' },
  group: { morning: 'صباحي', shift: 'مناوب' },
  ladderStatus: { verified: 'مثبت', suggested: 'مقترح', unconfirmed: 'غير مؤكد' }
};
const DATE_FIELDS = ['hire_date', 'last_promotion_date', 'last_increment_date', 'next_promotion_date', 'status_end_date', 'first_x_date', 'join_date'];

const DATE_LABELS = { hire_date: 'تاريخ التعيين', last_promotion_date: 'تاريخ آخر ترقية', last_increment_date: 'تاريخ آخر علاوة', next_promotion_date: 'تاريخ الترقية القادمة', status_end_date: 'تاريخ نهاية الحالة', first_x_date: 'أول يوم دوام', join_date: 'تاريخ المباشرة' };
const MAX_GRADE = 15, MAX_RANK = 99;
const TEXT_LIMITS = { employee_no: ['الرقم الوظيفي', 30], staff_no: ['رقم الموظف', 30], qualification: ['الشهادة', 100], raw_title: ['العنوان المستورد', 120], manual_adjust_reason: ['سبب تعديل المدة', 300] };
// جوال عراقي: 07 و9 أرقام، أو 964 ثم 10 أرقام
const badMobile = p => (/^0?7/.test(p) ? !/^0?7\d{9}$/.test(p) : /^(\+|00)?9647/.test(p) && !/^(\+|00)?9647\d{9}$/.test(p));

const emptyToNull = v => (v === undefined || v === '' || v === null ? null : v);
const toIntOrNull = (v, label, errors, min) => {
  v = emptyToNull(v);
  if (v === null) return null;
  const n = Number(v);
  if (!Number.isInteger(n) || (min !== undefined && n < min)) { errors.push(`${label}: رقم صحيح غير صالح`); return null; }
  return n;
};

// ينظّف ويتحقق من مدخلات موظف. لا يلمس قاعدة البيانات.
function validateEmployee(input) {
  const errors = [];
  const c = {};
  c.full_name = cleanSpaces(input.full_name);
  if (!c.full_name) errors.push('الاسم مطلوب');
  else if (!/\p{L}/u.test(c.full_name)) errors.push('الاسم غير صالح: اكتبه بالحروف');
  c.name_norm = nameKey(c.full_name);
  c.employee_no = emptyToNull(cleanSpaces(input.employee_no));
  c.responsibility = emptyToNull(input.responsibility);
  if (c.responsibility && !ROLES[c.responsibility]) errors.push('مسؤولية غير صالحة');
  c.section = emptyToNull(input.section);
  if (c.section && !SECTIONS[c.section]) errors.push('وحدة غير صالحة');
  const lead = wajbaRole(c.responsibility);
  if (lead) { if (!c.section) c.section = lead.section; else if ((input.section_today || c.section) !== lead.section && c.section !== lead.section) errors.push(`${ROLES[c.responsibility]}: اختر ${SECTIONS[lead.section]} لهذا الموظف`); }
  c.staff_no = emptyToNull(cleanSpaces(input.staff_no));
  c.list_order = toIntOrNull(input.list_order, 'التسلسل في القائمة', errors, 1);
  c.qualification = emptyToNull(cleanSpaces(input.qualification));
  c.phone = emptyToNull(String(input.phone ?? '').replace(/[\s\-()]/g, ''));
  if (c.phone !== null && !/^\+?\d{7,15}$/.test(c.phone)) errors.push('رقم الهاتف غير صالح (أرقام فقط، 7–15 رقماً)');
  c.track_id = toIntOrNull(input.track_id, 'المسار', errors, 1);
  c.specialty_id = toIntOrNull(input.specialty_id, 'الاختصاص', errors, 1);
  c.ladder_id = toIntOrNull(input.ladder_id, 'السلم', errors, 1);
  c.grade = toIntOrNull(input.grade, 'الدرجة', errors, 1);
  c.rank = toIntOrNull(input.rank, 'المرتبة', errors, 0);
  if (c.grade > MAX_GRADE) errors.push(`الدرجة من 1 إلى ${MAX_GRADE}`);
  if (c.rank > MAX_RANK) errors.push(`المرتبة من 0 إلى ${MAX_RANK}`);
  c.title = emptyToNull(cleanSpaces(input.title));
  c.title_source = emptyToNull(input.title_source);
  if (c.title_source && !['ladder', 'manual', 'import'].includes(c.title_source)) errors.push('مصدر العنوان غير صالح');
  c.raw_title = emptyToNull(cleanSpaces(input.raw_title));
  c.grade_confirm = input.grade_confirm === 'needs_confirm' ? 'needs_confirm' : 'confirmed';
  for (const f of DATE_FIELDS) {
    const v = emptyToNull(input[f]);
    if (v !== null && !isValidISO(v)) errors.push(`${DATE_LABELS[f]}: تاريخ غير صالح (مثال: 2026-12-25)`);
    c[f] = v;
  }
  c.increment_enabled = input.increment_enabled ? 1 : 0;
  c.employment_type = emptyToNull(input.employment_type);
  if (c.employment_type !== null && !EMPLOYMENT.includes(c.employment_type)) errors.push('نوع التوظيف غير صالح');
  c.status = input.status || 'active';
  if (!STATUSES.includes(c.status)) errors.push('الحالة غير صالحة');
  if (c.hire_date && c.status_end_date && c.status_end_date < c.hire_date) errors.push('تاريخ نهاية الحالة قبل تاريخ التعيين');
  if (c.join_date && c.hire_date && c.join_date < c.hire_date) errors.push('تاريخ المباشرة قبل تاريخ التعيين');
  if (c.join_date && c.status_end_date && c.status_end_date < c.join_date) errors.push('تاريخ نهاية الحالة قبل تاريخ المباشرة');
  if (c.status !== 'active' && !c.status_end_date) errors.push('تاريخ نهاية الحالة مطلوب لغير العاملين على رأس العمل');
  if (c.status === 'active' && c.status_end_date) errors.push('تاريخ النهاية لا يُدخل لموظف على رأس العمل');
  c.manual_months_adjust = toIntOrNull(input.manual_months_adjust, 'تعديل المدة بالأشهر', errors);
  c.manual_adjust_reason = emptyToNull(cleanSpaces(input.manual_adjust_reason));
  for (const [k, [label, max]] of Object.entries(TEXT_LIMITS)) if ((c[k] || '').length > max) errors.push(`${label}: أطول من ${max} حرفاً`);
  const today = todayISO();
  for (const k of ['last_promotion_date', 'last_increment_date']) if (isValidISO(c[k])) {
    if (c[k] > today) errors.push(`${DATE_LABELS[k]} في المستقبل`);
    if (c.hire_date && c[k] < c.hire_date) errors.push(`${DATE_LABELS[k]} قبل تاريخ التعيين`);
  }
  if (isValidISO(c.next_promotion_date)) {
    if (c.next_promotion_date <= (c.last_promotion_date || c.hire_date || '')) errors.push('تاريخ الترقية القادمة يجب أن يلي التعيين وآخر ترقية');
    if (c.next_promotion_date > addDays(today, 366 * 21)) errors.push('تاريخ الترقية القادمة غير معقول');
  }
  if (isValidISO(c.hire_date) && (c.hire_date < '1950-01-01' || c.hire_date > addDays(today, 366))) errors.push('تاريخ التعيين غير معقول');
  if (c.manual_months_adjust !== null && !c.manual_adjust_reason) errors.push('تعديل مدة الاستحقاق يتطلب سبباً');
  if (c.manual_months_adjust !== null && Math.abs(c.manual_months_adjust) > MAX_MANUAL_MONTHS) errors.push(`تعديل المدة خارج الحد المسموح (±${MAX_MANUAL_MONTHS} شهراً)`);
  let custom = input.custom ?? {};
  if (typeof custom === 'string') { try { custom = JSON.parse(custom); } catch { errors.push('الحقول المخصصة: JSON غير صالح'); custom = {}; } }
  if (typeof custom !== 'object' || Array.isArray(custom)) { errors.push('الحقول المخصصة غير صالحة'); custom = {}; }
  for (const v of Object.values(custom)) if (String(v ?? '').length > 300) { errors.push('حقل مخصص أطول من 300 حرف'); break; }
  c.custom = custom;
  let notes = input.review_notes ?? [];
  if (typeof notes === 'string') { try { notes = JSON.parse(notes); } catch { notes = []; } }
  c.review_notes = Array.isArray(notes) ? notes.map(String) : [];
  return { errors, clean: c };
}

// الحقول الناقصة (تُحسب ديناميكياً ولا تُخزَّن)
function missingFields(e, { trackUsesSpecialty = true } = {}) {
  const m = [];
  if (!e.employee_no) m.push('الرقم الوظيفي');
  if (!e.qualification) m.push('الشهادة');
  if (!e.track_id) m.push('المسار');
  else if (trackUsesSpecialty && !e.specialty_id) m.push('الاختصاص');
  if (e.grade == null) m.push('الدرجة');
  if (e.rank == null) m.push('المرتبة');
  if (!e.hire_date) m.push('تاريخ التعيين');
  if (!e.employment_type) m.push('نوع التوظيف');
  return m;
}

// سجل المجموعة بتواريخ سريان. history: [{id, grp, from_date|null, to_date|null}]
function currentGroup(history) {
  const open = history.find(h => h.to_date == null);
  return open ? open.grp : null;
}

function groupOn(history, iso) {
  for (const h of history) {
    if ((h.from_date == null || h.from_date <= iso) && (h.to_date == null || iso <= h.to_date)) return h.grp;
  }
  return null;
}

function planGroupChange(history, grp, fromDate) {
  if (!GROUPS.includes(grp)) throw new Error('مجموعة غير صالحة');
  if (!isValidISO(fromDate)) throw new Error('تاريخ السريان غير صالح');
  const open = history.find(h => h.to_date == null);
  if (open && open.grp === grp) throw new Error('الموظف في هذه المجموعة أصلاً');
  if (open) {
    if (open.from_date != null && fromDate <= open.from_date) throw new Error('تاريخ السريان يجب أن يلي بداية المجموعة الحالية');
    return { close: { id: open.id, to_date: addDays(fromDate, -1) }, open: { grp, from_date: fromDate } };
  }
  return { close: null, open: { grp, from_date: fromDate } };
}

module.exports = { MAX_GRADE, DATE_LABELS, badMobile, EMPLOYMENT, STATUSES, GROUPS, LABELS, DATE_FIELDS, validateEmployee, missingFields, currentGroup, groupOn, planGroupChange };
