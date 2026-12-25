# الحالة بعد المراجعة الشاملة (v0.3.0)
- الاختبارات: 58 ناجحاً (50 أصلية + 8 للمراجعة، ملف tests/09-review-fixes.test.js). فحص الواجهة ui-check ناجح.
- لم يُختبر فعلياً: Electron وbetter-sqlite3 على Windows وWord وprintToPDF وnpm run dist.
- التبعيات مثبّتة بإصدارات محددة في package.json (v19)؛ package-lock.json يُنشأ عند أول بناء.

# حالة المشروع — نهاية المرحلة 1

## الجداول والترحيلات
user_version = 1 (`phase1-foundation`): settings, audit_log, tracks, ladders, ladder_rows, specialties, custom_field_defs, employees, employee_groups.
بذور (seed/*.json تُحمَّل مرة واحدة عند أول تشغيل): 3 مسارات، 8 سلالم، 55 اختصاصاً.
حقول المراحل اللاحقة موجودة تخزيناً فقط: `first_x_date` (م2)، `manual_months_adjust` + `manual_adjust_reason` (م3).

## الدوال العامة (src/data/api.js — createApi)
- النواة: appInfo, pinStatus, unlock, setPin, removePin, lock, shutdown
- الكتالوج: getCatalog, saveTrack, saveLadder, saveLadderRow, saveSpecialty, saveCustomFieldDef, createTrackFull
- الموظفون: listEmployees, getEmployee, saveEmployee, changeGroup, setHidden (لا حذف نهائي)
- الاستيراد: importPreviewFile/Buffer, importCommit(token, choices)
- النسخ: backupNow, backups, restoreBackup, restoreFromPath, exportData, exportJsonToFile, listAudit
- domain (دوال نقية): arabic.js, dates.js, titles.js, employee.js, importer.js, pin.js

## الاختبارات والأوامر
`npm test` (26 اختباراً، node:test، كلها ناجحة هنا) · `node tools/ui-check.js` (Playwright/Chromium عبر جسر اختبار، ناجح) · `npm start` · `npm run dist` (لم تُشغَّل).

## القرارات المفتوحة
انظر docs/DECISIONS.md (خصوصاً 6، 7، 8، 9). ملف الخط Cairo.ttf غير مضمَّن (fonts/README.txt). إصدارات electron/better-sqlite3 في package.json لم يُتحقق من توافقها (لا شبكة).

# المرحلة 2 (بانتظار اعتماد عينة الصباحيين)
- الترحيل 2 (`phase2-roster`): duty_codes, holidays, leaves, wajbas, employee_wajbas, cell_overrides.
- domain: roster.js, formhtml.js. data: phase2.js, docx-form.js, zip-write.js, form-defaults.js. UI: ui/phase2.js.
- api: getRosterData, saveHoliday, cancelHoliday, saveLeave, cancelLeave, setWajbaDate, assignWajba, setCell, saveCode, saveText, buildForm, exportFormDocx, formHtml, proposeWajbasFile, commitWajbas.
- `npm test`: 34 ناجحة. `node tools/ui-check.js` ناجح (المرحلة 1).
- لم يُختبر: Electron، better-sqlite3، حوارات الحفظ، printToPDF، npm run dist، Microsoft Word.
- المتبقي بعد الاعتماد: قالب المناوبين (3 تواقيع) وتصديره، وباقي الأشهر.

## تحديث: اكتملت المرحلة 2
استمارة المناوبين (Word/PDF) مفعّلة. العينة الصباحية معتمدة من المستخدم. `npm test`: 34 ناجحة. بقيت غير مختبرة: Electron وprintToPDF وnpm run dist وMicrosoft Word.

# المرحلة 3 (منجزة)
- الترحيل 3 (`phase3-promotion`): grade_durations, letter_batches, letter_recipients, courses, course_waivers, evaluations, promotions, employees.vacancy.
- domain/promotion.js، data/phase3.js، ui/phase3.js.
- api: getPromotionSettings, savePromotionSettings, saveDuration, previewLetter, addLetter, editLetter, voidLetter, listLetters, saveCourse, cancelCourse, saveEvaluation, getEmployeeFile, promotionReport, addWaiver, cancelWaiver, setVacancy, promote.
- `npm test`: 42 ناجحة. فحص واجهة المرحلة 3 جزئي (كتاب جماعي، مدة، دورة، تقييم).
- لم يُختبر: Electron، better-sqlite3، printToPDF، npm run dist، Microsoft Word، واجهة الترفيع والإبطال والاستثناء.
- مفتوح: إلغاء ترفيع خاطئ غير متاح من الواجهة (استعادة نسخة احتياطية فقط).

## تحديث: الترحيل 4 (`promotion-undo`)
undoPromotion + titleAsOf. `npm test`: 44 ناجحة. فُحص الترفيع ثم إلغاؤه من الواجهة آلياً. القرار المفتوح بشأن إلغاء الترفيع مُغلق.

# قسم الدورات (الترحيل 8 `in-house-training`)
data/training.js و ui/courses.js. api: saveTrainingCourse, cancelTrainingCourse, addParticipants, removeParticipant, listTrainingCourses, completeTrainingCourse, getTrainingHome, getTrainingMarks. `npm test`: 70 ناجحة، وui-check ناجح. لم يُختبر على Electron/better-sqlite3/Windows/Word.

# ملف الموظف PDF (القرار 54)
domain/employee-report.js و data/employee-report.js؛ قناة hr:export-employee ودالة htmlToPdf المشتركة في main.js (تستعملها استمارتا الدوام والتقييم أيضاً). بلا ترحيل ولا تبعيات جديدة. `npm test`: 85 ناجحة، وui-check ناجح. فُحص PDF تجريبي عبر Chromium (Playwright). لم يُختبر على Electron/Windows: printToPDF والتذييل وحوار الحفظ.

# صور الموظفين (الترحيل 10، القرار 56)
domain/photo.js و main/photo.js و data/photos.js؛ قناة hr:pick-photo. `npm test`: 93 ناجحة، وui-check ناجح. لم يُختبر على Electron/Windows: معالجة nativeImage الفعلية وحوار الاختيار. الحجم الأقصى: 200 موظف ≈ 20MB في القاعدة، ويتكرر في كل نسخة احتياطية (≈600MB لثلاثين نسخة خروج، عدا النسخ الأخرى).

# تظليل العطلة الأسبوعية (القرار 68)
domain/formhtml.js وgetWeekendStyle/setWeekendStyle. للصباحيين فقط. `npm test`: 104 ناجحة، وui-check ناجح، وفُحص PDF تجريبي بالتدرج الرمادي عبر Chromium (Playwright). لم يُختبر: Electron على Windows، والطباعة الفعلية.

# إجازة بالنقر المزدوج (القرار 70)
ui/phase2.js، وbuildForm يعيد manual لكل صف. `npm test`: 104 ناجحة، وui-check ناجح، وفُحص النقر المزدوج في Chromium. لم يُختبر: Electron على Windows.

# سجل الحركات (القرار 71)
domain/audit-view.js وdata/audit-view.js وقناة hr:export-audit. `npm test`: 107 ناجحة، وui-check ناجح، وفُحصت الشاشة وPDF في Chromium. لم يُختبر: Electron على Windows (حوار الحفظ وprintToPDF).

# اللمسات العشر (القرار 72)
src/ui/touches.js وdata/features.js وترحيل 11. `npm test`: 111 ناجحة، وui-check ناجح، وجُرِّبت كل لمسة مفعّلة ومتوقفة في Chromium بجسر الاختبار. لم يُختبر على Electron/Windows: نافذة معاينة PDF الفعلية وحوارات الحفظ وbetter-sqlite3.

# صقل الواجهة وسهولة الوصول (مهارات arabic-rtl وui-polish وui-review)
CSS وsrc/ui فقط، بلا ترحيل ولا تبعيات ولا تغيير في Word/PDF. أداة جديدة: `node tools/ui-audit.js` (تباين، أهداف النقر، أسماء العناصر، تمرير أفقي، لوحة المفاتيح). `npm test` وui-check ناجحان في Chromium. لم يُختبر: Electron على Windows، قارئ الشاشة، خط Cairo (غير مضمَّن).

# معالجة المراجعة والمسهلات (القرارات 73–79، الترحيل 12)
`npm test`: 123 ناجحة، وui-check وui-audit ناجحان، وجُرِّبت المسارات الجديدة في Chromium بجسر الاختبار. لم يُختبر: Electron وbetter-sqlite3 على Windows، حوارات المرفقات والتقارير وprintToPDF، سكربت البناء بعد تثبيت الإصدارات، Microsoft Word.
# النسخة 33 (0.13.0): الأخطاء العالية الـ11 (القرارات 159–167، الترحيل 22)
`npm test`: 238 ناجحة، وكل tools/ui-*-check ناجحة. لم يُختبر: Electron على Windows، ومنه نافذة تنبيه الإغلاق. الباقي من الفحص: 40 متوسطة و47 منخفضة لم تُعالج، عدا ما شمله الإصلاح.
# النسخة 34 (0.14.0): المتوسطة والمنخفضة، وكلمة سر الأدمن للعطل القديمة، ومراجعة ثانية (القرارات 168–177، الترحيل 23)
`npm test`: 252 ناجحة، وكل tools/ui-*-check ناجحة، و7 آلاف عملية عشوائية بلا خلل بعد الإصلاح. لم يُختبر: Electron على Windows.
# النسخة 2.71 (كانت 35): مراجعة المظهر والنصوص (القرارات 178–179). المطبوعات لم تتغير

## 2.72 — التقريب حتى 500%
الواجهة كلها متجهات (الشعار و«بلا صورة» SVG)، حجم الواجهة 50–500% من المظهر أو Ctrl و+/−/0 والعجلة (`src/domain/zoom.js`، `zoom.json`)، وتخطيط ضيق تحت 900px. المطبوعات لم تتغيّر. القرارات 181–182. لم يُجرَّب على ويندوز.

## 2.73 — تطوير التقييم
شاشة مضغوطة بأزرار تقدير، بلا ملاحظة، ونافذة تصدير PDF/Word من شهر إلى 12 شهراً. القرارات 184–186، tests/42، tools/ui-evals-check.js. لا ترحيل جديد. لم يُجرَّب على ويندوز ولا بخط Cairo الفعلي.

## 2.74 — التقييم: صفحة عرض وصفحة تقييم
القرارات 187–188. لا ترحيل جديد. لم يُجرَّب على ويندوز.

## 2.75 — اختيار تقييم شهري أو سنوي
القرار 190. لا ترحيل جديد. لم يُجرَّب على ويندوز.

## 2.76 — اختيار نوع التقييم قائمة منسدلة
القرار 191. لا ترحيل جديد. لم يُجرَّب على ويندوز.

## 2.77 — عرض وتصدير التقدير السنوي لعدة سنوات
القرار 192. لا ترحيل جديد. لم يُجرَّب على ويندوز.

## 2.78 — تصدير التقييم حسب الوجبات
القرار 193. لا ترحيل جديد. لم يُجرَّب على ويندوز.

## 2.79 — تدقيق جداول التقييم
القرار 194. قورنت خلايا الشاشة وPDF وWord بالقاعدة بلا خطأ. لا ترحيل جديد. لم يُجرَّب على ويندوز.

## 2.80 — شكل موحّد لكل الجداول
القرارات 195–196. لا ترحيل جديد. لم يُجرَّب على ويندوز.

## 2.81 — العلاوات السنوية المتوقعة
القرارات 197–199. الترحيل 24. `src/domain/increments.js`، والبطاقة والحاسبة في `src/ui/phase3.js`. لم يُجرَّب على ويندوز.

## 2.82 — المستخدم أسفل القائمة
القرار 200. لا ترحيل جديد. لم يُجرَّب على ويندوز.
