'use strict';
// بنود ملف الموظف PDF: مصدر واحد للواجهة والطباعة. [القسم، اسمه، [[البند، اسمه]]]. كل بند مفعّل ما لم يُلغَ
(() => {
const GROUPS = [
  ['personal', 'البيانات الأساسية', [['name', 'الاسم الكامل'], ['responsibility', 'المسؤولية'], ['section', 'الوحدة'], ['title', 'العنوان الوظيفي'], ['employee_no', 'الرقم الوظيفي'], ['staff_no', 'رقم الموظف'], ['qualification', 'الشهادة'], ['ladder', 'السلم / الفئة'], ['grade', 'الدرجة'],
    ['hire_date', 'تاريخ التعيين'], ['last_promotion', 'تاريخ آخر ترقية'], ['last_increment', 'تاريخ آخر علاوة'], ['increment', 'العلاوة السنوية'], ['group', 'المجموعة الحالية'], ['wajba', 'الوجبة الحالية'], ['phone', 'رقم الهاتف']]],
  ['summary', 'الخلاصة', []],
  ['leaves', 'الإجازات', [['leave_annual', 'اعتيادية'], ['leave_sick', 'مرضية'], ['leave_dispatch', 'إفادة'], ['leave_course', 'دورة خارج الشركة'], ['leave_notes', 'ملاحظات الإجازات']]],
  ['evals', 'التقييمات', [['eval_monthly', 'التقييم الشهري'], ['eval_annual', 'التقييم السنوي']]],
  ['courses', 'الدورات', [['course_done', 'الدورات المنجزة'], ['course_open', 'حضورية لم تُعتمد بعد']]],
  ['letters', 'كتب الشكر', []],
  ['promotion', 'الترقية', [['promo_status', 'حالة الاستحقاق'], ['promo_log', 'سجل الترقيات']]],
  ['history', 'سجل المجموعة والوجبة', [['hist_group', 'سجل المجموعة'], ['hist_wajba', 'سجل الوجبة']]],
  ['photo', 'الصورة', []]
];
const ITEM_KEYS = GROUPS.flatMap(g => g[2].map(i => i[0]));
const LABELS = Object.fromEntries(GROUPS.flatMap(([k, t, items]) => [[k, t], ...items]));
const api = { GROUPS, ITEM_KEYS, LABELS };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else globalThis.HRReportItems = api;
})();
