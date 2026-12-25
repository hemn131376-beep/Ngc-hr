'use strict';
const { ROLES, SECTIONS: UNITS } = require('./roles');
// تحويل سطر audit_log الخام إلى وصف عربي مفهوم. دوال نقية: لا DB ولا UI.
const SECTIONS = {
  employee: 'الموظفون', leave: 'الإجازات', holiday: 'العطل الرسمية', cell: 'استمارة الدوام', evaluation: 'التقييم', course: 'الدورات',
  training_course: 'الدورات الحضورية', letter: 'كتب الشكر', settings: 'الإعدادات', backup: 'النسخ الاحتياطي', wajba: 'الوجبات',
  duty_code: 'رموز الأيام', swap: 'تبديل المناوبة', activity: 'النشاطات', activity_reason: 'النشاطات', attachment: 'المرفقات', track: 'المسارات والسلالم', ladder: 'المسارات والسلالم', ladder_row: 'المسارات والسلالم', specialty: 'المسارات والسلالم',
  login: 'الدخول والمستخدمون', custom_field: 'الحقول المخصصة', grade_duration: 'الترقية', import: 'الاستيراد', export: 'التصدير', seed: 'تهيئة البرنامج'
};
const ACTIONS = {
  create: 'إضافة', update: 'تعديل', delete: 'حذف', cancel: 'إلغاء', void: 'إبطال', hide: 'إخفاء', unhide: 'إظهار', 'group-change': 'نقل مجموعة', 'group-undo': 'إلغاء نقل مجموعة', 'wajba-undo': 'إلغاء تغيير الوجبة',
  'wajba-change': 'تغيير الوجبة', 'section-move': 'نقل بين الوحدتين', 'section-move-undo': 'إلغاء نقل بين الوحدتين', import: 'استيراد', export: 'تصدير', promote: 'ترقية', 'promotion-undo': 'إلغاء ترقية', whatsapp: 'فتح واتساب',
  'course-waiver': 'استثناء من الدورات', 'course-waiver-cancel': 'إلغاء الاستثناء', vacancy: 'معلومة الشاغر', 'photo-add': 'إضافة صورة',
  'photo-change': 'تغيير صورة', 'photo-delete': 'حذف صورة', 'pin-set': 'تفعيل رمز PIN', 'pin-change': 'تغيير رمز PIN', 'pin-remove': 'إزالة رمز PIN',
  backup: 'نسخة احتياطية', 'backup-encrypted': 'نسخة احتياطية مشفّرة', 'backup-monthly': 'نسخة شهرية', 'backup-daily': 'نسخة يومية', restore: 'استعادة نسخة', seed: 'تهيئة أولية',
  login: 'دخول', lock: 'قفل أو خروج', 'login-failed': 'محاولة دخول فاشلة', 'backup-delete': 'حذف نسخة احتياطية', 'user-add': 'إضافة مستخدم', 'user-remove': 'حذف مستخدم', 'user-update': 'تعديل الحساب', 'password-change': 'تغيير كلمة سر', 'password-recovered': 'استرداد كلمة سر', 'recovery-new': 'رمز استرداد جديد', 'encrypt-backups': 'تشفير النسخ القديمة',
  'add-participants': 'إضافة مشاركين', 'remove-participant': 'إزالة مشارك', complete: 'اعتماد دورة'
};
const FIELDS = {
  added_names: 'مستلمون أُضيفوا', removed_names: 'مستلمون أُزيلوا',
  annual_leave_days: 'الرصيد السنوي', approved_by: 'بموافقة الأدمن', month: 'الشهر', live_data: 'بالبيانات الحالية',
  full_name: 'الاسم', employee_no: 'الرقم الوظيفي', qualification: 'الشهادة', track_id: 'المسار', specialty_id: 'الاختصاص', ladder_id: 'السلم',
  title: 'العنوان', raw_title: 'العنوان المستورد', grade: 'الدرجة', grade_confirm: 'تأكيد الدرجة', rank: 'المرتبة', join_date: 'تاريخ المباشرة في الشعبة', hire_date: 'تاريخ التعيين',
  last_promotion_date: 'تاريخ آخر ترقية', last_increment_date: 'تاريخ آخر علاوة', next_promotion_date: 'تاريخ الترقية القادمة', increment_enabled: 'العلاوة السنوية', employment_type: 'نوع التوظيف',
  status: 'الحالة', status_end_date: 'تاريخ نهاية الحالة', first_x_date: 'أول يوم دوام', manual_months_adjust: 'تعديل الأشهر', manual_adjust_reason: 'سبب تعديل الأشهر',
  role: 'الصلاحية', phone: 'الهاتف', hidden_from: 'مخفي من', day_a: 'يوم التبديل', day_b: 'يوم الرد', title_att: 'المرفق', group: 'المجموعة', group_from: 'تاريخ سريان المجموعة', from: 'من', to: 'إلى', from_date: 'من', to_date: 'إلى', type: 'النوع', note: 'الملاحظة',
  reason: 'السبب', name: 'الاسم', date: 'التاريخ', number: 'رقم الكتاب', issuer: 'الجهة', months: 'الأشهر', period: 'الفترة', kind: 'نوع التقييم', code: 'الرمز',
  label: 'الوصف', active: 'مفعّل', sort: 'الترتيب', entry_grade: 'درجة التعيين', institute: 'المعهد', singular: 'المفرد', plural: 'الجمع', wajba: 'الوجبة',
  cap: 'سقف أشهر كتب الشكر', lead: 'أيام التنبيه المسبق', enabled: 'التفعيل', digits: 'الأرقام', weekend_leave_style: 'شكل الإجازة في العطلة',
  weekend_shading: 'تظليل الجمعة والسبت', dir: 'المجلد', created: 'المضافون', skipped: 'المتجاهلون', place: 'المكان', vacancy: 'الشاغر', cycle: 'دورة الترقية',
  company: 'الشركة', unit: 'الوحدة', sigs: 'التواقيع', show: 'إظهار التواقيع', everyPage: 'التواقيع في كل ورقة', sig_admin: 'مسؤول الوحدة الإدارية',
  sig_section: 'مسؤول الشعبة', section: 'الوحدة', responsibility: 'المسؤولية', staff_no: 'رقم الموظف', list_order: 'التسلسل في القائمة', sig_dept: 'مدير القسم', template: 'القالب', bytes: 'الحجم (بايت)', width: 'العرض', height: 'الارتفاع', year: 'السنة', content: 'المحتوى',
  group_name: 'المجموعة', tracks: 'المسارات', ladders: 'السلالم', specialties: 'الاختصاصات', custom: 'الحقول المخصصة', review_notes: 'ملاحظات المراجعة'
};
const VALUES = {
  vacancy: { yes: 'يوجد', no: 'لا يوجد' },
  type: { annual: 'اعتيادية', sick: 'مرضية', dispatch: 'إفادة', course: 'دورة خارج الشركة', specialty: 'اختصاص', development: 'تطويرية' },
  responsibility: ROLES, group: { morning: 'صباحي', shift: 'مناوب', both: 'صباحي ومناوب' }, section: UNITS,
  status: { active: 'على رأس العمل', transferred: 'منقول', retired: 'متقاعد', resigned: 'مستقيل', verified: 'مؤكد', suggested: 'مقترح', unconfirmed: 'غير مؤكد' },
  kind: { monthly: 'شهري', annual: 'سنوي' }, content: { both: 'شهري وسنوي', monthly: 'شهري', annual: 'سنوي', leaves: 'ملخص الإجازات', stats: 'إحصاء الموظفين', activities: 'نقاط النشاطات' },
  grade_confirm: { confirmed: 'مؤكدة', needs_confirm: 'تحتاج تأكيد' }, employment_type: { permanent: 'دائم', contract: 'عقد', wages: 'أجور' },
  digits: { latin: 'إنكليزية', hindi: 'هندية' }, weekend_leave_style: { clear: 'إجازة واضحة', shaded: 'تظليل داخلها' },
  role: { editor: 'تعديل', viewer: 'مشاهدة فقط' },
  weekend_shading: { true: 'مفعّل', false: 'معطّل' }
};
const EXPORTS = { 'form-pdf': 'استمارة الدوام PDF', 'form-docx': 'استمارة الدوام Word', 'eval-pdf': 'استمارة التقييم PDF', 'eval-docx': 'استمارة التقييم Word', json: 'ملف JSON كامل', 'audit-pdf': 'سجل الحركات PDF', 'report-pdf': 'تقرير PDF' };
const { LABELS: ITEM_LABELS } = require('./report-items');
const { FEATURE_LABELS } = require('./feature-labels');
const KEYS = { backup_key: 'تشفير النسخ التلقائية', db_key: 'تشفير ملف البيانات', activities_enabled: 'قسم النشاطات' };
const HIDDEN = new Set(['id', 'name_norm', 'created_at', 'updated_at', 'title_source', 'is_hidden', 'cancelled', 'voided', 'void_reason', 'employee_id', 'course_id', 'completed_course_id', 'recipients', 'added', 'employees', 'sections', 'sha', 'data', 'ladderIds', 'a_id', 'b_id', 'sha256', 'ext']);

const parse = s => { try { return s == null ? null : JSON.parse(s); } catch { return null; } };
const day = v => v.replace(/^(\d{4})-(\d\d)-(\d\d)$/, '$1/$2/$3').replace(/^(\d{4})-(\d\d)$/, '$1/$2');

const localStamp = ts => { const d = new Date(ts), p = n => String(n).padStart(2, '0'); return Number.isNaN(d.getTime()) ? '—' : `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
function value(key, v, ctx) {
  if (v === null || v === undefined || v === '') return '—';
  if (key === 'track_id') return ctx.tracks[v] || String(v);
  if (key === 'ladder_id') return ctx.ladders[v] || String(v);
  if (key === 'specialty_id') return ctx.specialties[v] || String(v);
  if (VALUES[key] && VALUES[key][v] !== undefined) return VALUES[key][v];
  if (['active', 'enabled', 'increment_enabled', 'show', 'everyPage'].includes(key)) return v && v !== '0' ? 'نعم' : 'لا';
  if (key === 'custom') return Object.entries(v).map(([k, x]) => `${ctx.custom[k] || 'حقل'}: ${x}`).join('، ') || '—';
  if (Array.isArray(v)) return v.map(x => (x && typeof x === 'object' ? [x.title, x.name].filter(Boolean).join(' ') : String(x))).join('، ') || '—';
  if (typeof v === 'object') return fields(v, ctx);
  return day(String(v));
}
const keys = o => Object.keys(o || {}).filter(k => !HIDDEN.has(k) && FIELDS[k]);
function fields(o, ctx) { return keys(o).filter(k => value(k, o[k], ctx) !== '—').map(k => `${FIELDS[k]}: ${value(k, o[k], ctx)}`).join('، '); }
function changes(b, a, ctx) {
  return keys(a).filter(k => JSON.stringify(b[k] ?? null) !== JSON.stringify(a[k] ?? null)).map(k => `${FIELDS[k]}: من ${value(k, b[k], ctx)} إلى ${value(k, a[k], ctx)}`).join('، ');
}

function employeeIds(row, b, a) {
  if (row.entity === 'employee') return [Number(row.entity_id)];
  if (row.entity === 'cell' || row.entity === 'evaluation') return [Number(String(row.entity_id).split(':')[0])];
  const ids = [a?.employee_id, b?.employee_id, a?.a_id, a?.b_id, b?.a_id, b?.b_id, ...(a?.recipients || []), ...(b?.recipients || []), ...(a?.added || []), ...(a?.employees || []), ...((a || b)?.items || []).map(x => x.employee_id)];
  return [...new Set(ids.filter(x => x != null).map(Number))];
}

// ctx = { names, tracks, ladders, specialties, custom } خرائط معرّف ← اسم
function describe(row, ctx) {
  const b = parse(row.before), a = parse(row.after), ids = employeeIds(row, b, a);
  const known = ids.map(i => ctx.names[i]).filter(Boolean);
  const employee = known.length > 3 ? `${known.slice(0, 3).join('، ')} و${known.length - 3} آخرين` : known.join('، ');
  let details = '';
  const e = row.entity, act = row.action;
  if (e === 'leave') { const x = a || b || {}; details = `${act === 'create' ? 'إعطاء' : act === 'update' ? 'تعديل' : 'إلغاء'} إجازة ${VALUES.type[x.type] || ''} من ${day(x.from_date || x.from || '')} إلى ${day(x.to_date || x.to || '')}${x.note ? ' — ' + x.note : ''}`; }
  else if (e === 'cell') details = `يوم ${day(String(row.entity_id).split(':')[1] || '')}: من ${b?.code || 'الحساب التلقائي'} إلى ${a?.code || 'الحساب التلقائي'}`;
  else if (e === 'activity') { const x = a || b || {}; details = act === 'update' ? `تصحيح نقاط ${ctx.names[a.items[0].employee_id] || 'موظف'} يوم ${day(a.date)} — ${a.reason_text}: من ${b.items[0].points} إلى ${a.items[0].points}${a.note !== b.note ? `، الملاحظة: ${a.note || '—'}` : ''}` : `${act === 'cancel' ? 'إلغاء نقاط' : 'نقاط'} يوم ${day(x.date || '')} — ${x.reason_text || ''}${x.note ? ' (' + x.note + ')' : ''}: ${(x.items || []).map(i => `${ctx.names[i.employee_id] || 'موظف'} ${i.points}`).join('، ')}`; }
  else if (e === 'export') details = [EXPORTS[row.entity_id] || 'ملف', a ? fields(a, ctx) : ''].filter(Boolean).join(' — ');
  else if (e === 'employee' && act === 'export') details = `ملف الموظف PDF (من ${a?.from ? day(a.from) : 'البداية'} إلى ${a?.to ? day(a.to) : 'الآن'})${a?.without?.length ? '، بدون: ' + a.without.map(k => ITEM_LABELS[k] || ctx.custom[k.slice(7)] || 'حقل').join('، ') : ''}`;
  else if (e === 'settings' && String(row.entity_id).startsWith('feat_')) details = `${FEATURE_LABELS[String(row.entity_id).slice(5)] || 'خيار'}: ${a?.enabled ? 'تفعيل' : 'إيقاف'}`;
  else if (e === 'settings' && KEYS[row.entity_id]) details = `${KEYS[row.entity_id]}: ${!a?.enabled ? 'إيقاف' : b?.enabled ? 'تغيير كلمة السر' : 'تفعيل'}`;
  else if (e === 'login' && act === 'login-failed') details = `المستخدم: ${row.entity_id}، الوقت: ${localStamp(a?.at)}`;
  else if (e === 'login') details = act === 'encrypt-backups' ? `عدد النسخ: ${row.entity_id}` : [`المستخدم: ${row.entity_id}`, act === 'user-update' ? changes(b || {}, a || {}, ctx) : a?.role ? `الصلاحية: ${VALUES.role[a.role]}` : ''].filter(Boolean).join('، ');
  else if (e === 'backup') details = 'ملف النسخة: ' + row.entity_id;
  else if (e === 'settings' && String(row.entity_id).startsWith('pin')) details = '';
  else {
    if (b && a) details = changes(b, a, ctx) || fields(a, ctx);
    else details = fields(a || b || {}, ctx);
    if (e === 'evaluation') details = [`الفترة: ${day(String(row.entity_id).split(':')[1] || '')}`, details].filter(Boolean).join('، ');
    if (e === 'wajba') details = [`الوجبة ${row.entity_id}`, details].filter(Boolean).join('، ');
  }
  return {
    id: row.id, ts: row.ts, entity: e, action: act, employeeIds: ids, employee,
    user: row.actor || '', section: SECTIONS[e] || 'أخرى', actionLabel: ACTIONS[act] || 'حركة أخرى',
    details: [details, row.reason ? `السبب: ${row.reason}` : ''].filter(Boolean).join(' — ')
  };
}
module.exports = { SECTIONS, ACTIONS, describe };
