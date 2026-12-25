# CLAUDE.md — سياق المشروع (ضعه في جذر hr-app/)

برنامج «إدارة الموظفين» لشركة غاز الشمال. Electron 45 + SQLite + واجهة عربية RTL (Vanilla JS). الهدف Windows (NSIS + portable).

## الأوامر
- `npm test` — node:test، تعمل على `node:sqlite` (Node 22+)
- `node tools/ui-check.js` — فحص الواجهة بـPlaywright عبر جسر اختبار
- `npm start` / `npm run dist` — لم يُختبرا بعد في بيئة حقيقية

## البنية
- `src/domain/` دوال نقية (arabic, dates, employee, promotion, roster, titles, importer, pin, formhtml)
- `src/data/` قاعدة البيانات: `api.js` (الواجهة العامة المحروسة بالقفل)، `migrations.js`، `backup.js`، `phase2.js`، `phase3.js`، قراءة/كتابة docx وzip يدوية
- `src/main/` عملية Electron الرئيسية و`preload.js` (قائمة بيضاء ALLOWED)
- `src/ui/` الواجهة (DOM فقط، **لا innerHTML**)

## قواعد لا تُكسر
1. `docs/DECISIONS.md` ملزم؛ مخالفته = سؤال للمستخدم لا تعديل.
2. تغيير المخطط = ترحيل جديد يضيف فقط، لا تعديل ترحيل قائم.
3. كل كتابة: `db.tx` + `logAudit`. `audit_log` غير قابل للتعديل (triggers).
4. التواريخ نص ISO بلا منطقة زمنية. الأسماء مطبَّعة عبر `normalizeArabic`.
5. رسائل المستخدم بالعربية عبر `UserError`. الكود والجداول بالإنجليزية.
6. لا تعدّل `tests/fixtures/*.docx` ولا `assets/form-template.docx` دون إذن.
7. لا تلمس أي `hr.db` حقيقي؛ التجارب على قواعد مؤقتة فقط.
8. لا تبلّغ «نجح» دون تشغيل فعلي؛ وما لم يُختبر (Electron/Windows/Word) يُذكر صراحةً.
9. الالتزامات: `fix(ID): وصف` — ملاحظة واحدة لكل التزام.
