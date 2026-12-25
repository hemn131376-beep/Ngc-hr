'use strict';
// المجموعة والوجبة الساريتان اليوم في SQL. النقل بتاريخ قادم لا يظهر قبل موعده؛ ومن لم تبدأ أول مجموعة له بعد تُعرض مجموعته القادمة
const { todayISO } = require('../domain/dates');
// أقدم سجل لم ينتهِ: هو سجل اليوم، أو أول سجل قادم. e = جدول الموظفين في الاستعلام
const first = table => (alias = 'e') => `(SELECT x.id FROM ${table} x WHERE x.employee_id=${alias}.id AND (x.to_date IS NULL OR x.to_date>='${todayISO()}') ORDER BY x.id LIMIT 1)`;
const GROUP_ROW = first('employee_groups'), WAJBA_ROW = first('employee_wajbas');
const GROUP = () => `(SELECT g.grp FROM employee_groups g WHERE g.id=${GROUP_ROW()})`;
const WAJBA = () => `(SELECT w.wajba FROM employee_wajbas w WHERE w.id=${WAJBA_ROW()})`;
// في الخدمة اليوم وظاهر: التقاعد أو الإخفاء بتاريخ قادم لا يسري قبل موعده
const SERVING = (e = 'e') => `((${e}.status='active' OR ${e}.status_end_date>='${todayISO()}') AND (${e}.is_hidden=0 OR ${e}.hidden_from>'${todayISO()}'))`;
// باشر فعلاً: من يبدأ بتاريخ قادم لا يُعدّ قبله
const STARTED = (e = 'e') => `(COALESCE(${e}.join_date,'')<='${todayISO()}' AND COALESCE(${e}.hire_date,'')<='${todayISO()}' AND EXISTS (SELECT 1 FROM employee_groups s WHERE s.employee_id=${e}.id AND COALESCE(s.from_date,'')<='${todayISO()}'))`;
// وحدته اليوم: نقل بتاريخ قادم لا يظهر قبل موعده
const SECTION = (e = 'e') => `COALESCE((SELECT m.from_section FROM section_moves m WHERE m.employee_id=${e}.id AND m.cancelled=0 AND m.day>'${todayISO()}' ORDER BY m.day LIMIT 1),${e}.section)`;
module.exports = { SERVING, STARTED, SECTION,  GROUP_ROW, WAJBA_ROW, GROUP, WAJBA };
