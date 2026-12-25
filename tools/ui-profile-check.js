'use strict';
// فحص ملف الموظف: كل تبويب وكل عملية فيه، ولوحة المفاتيح، وعدم ضياع الإدخال خلفه
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { start, SHIM } = require('./ui-harness');
const { todayISO, addDays } = require('../src/domain/dates');
const OUT = process.argv[2] || path.join(os.tmpdir(), 'ui-shots'), look = process.argv[3] || 'mac-blue-light', W = Number(process.argv[4] || 1360);
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const h = await start(), a = h.api, T = todayISO(), errors = [];
  a.importCommit(a.importPreviewFile(path.join(__dirname, '../tests/fixtures/employees.docx')).token, {});
  const id = a.listEmployees({})[0].id, name = a.getEmployee(id).full_name;
  a.saveEmployee({ id, grade: 5, rank: 3, employee_no: '1000', qualification: 'بكالوريوس', phone: '07701234567', hire_date: '2015-03-01', last_promotion_date: '2021-02-01', employment_type: 'permanent' }, 'بيانات');
  a.saveDuration({ grade: 5, months: 48 }); a.setPhotosEnabled(true); a.setAttachmentsEnabled(true);
  a.addLetter({ number: '77', date: '2023-05-01', issuer: 'الوزارة', months: 3, target: { mode: 'selected', ids: [id] } });
  a.saveActivityPoints({ date: T, reason_id: a.saveActivityReason({ name: 'إصلاح كاميرا' }), items: [{ employee_id: id, points: 5 }] });
  for (const [i, g] of ['ممتاز', 'جيد', 'ممتاز'].entries()) a.saveEvaluation({ employee_id: id, kind: 'monthly', period: `${T.slice(0, 4) - 1}-0${i + 1}`, grade: g });
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: W, height: 860 } });
  p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push(m.text()); });
  await p.addInitScript(t => { const [m, accent, mode] = t.split('-'); if (m === 'mac') window.__look = { style: 'mac', accent, mode }; }, look); await p.addInitScript(SHIM);
  await p.goto(h.url);
  const shot = async n => { await p.waitForTimeout(250); await p.screenshot({ path: path.join(OUT, `pf-${look}${W}-${n}.png`) }); };
  const tab = async (k, sel) => { await p.click(`[data-pf=${k}]`); await p.waitForFunction(x => document.querySelector(`[data-pf=${x}]`).getAttribute('aria-selected') === 'true', k); await p.waitForSelector('.pf-panel ' + sel); };
  const openFold = f => p.click(`#${f} > summary`), open = async () => { await p.click('nav button[data-view=employees]'); await p.click(`tbody tr.click:has-text("${name}")`); await p.waitForSelector('.pf dl'); };
  await open(); assert.equal(await p.locator('.pf-tabs button').count(), 8); await p.waitForTimeout(3500); await shot('1-data');
  // الترقية: ينقصه دورات ← استثناء ← ترقية ← إلغاء، والتبويب يبقى مفتوحاً
  await tab('promo', '.verdict'); await shot('2-promo'); await openFold('pfWaive'); await p.fill('#pfWaive input', 'أمر إداري'); await p.click('#pfWaive .btn'); await p.waitForSelector('.verdict:has-text("مستحق")');
  await openFold('pfPromote'); await p.fill('#pfPromote label:has-text("تاريخ الترقية") input', T); await p.fill('#pfPromote label:has-text("المرتبة") input', '1'); if (!await p.inputValue('#pfPromote label:has-text("العنوان") input')) await p.fill('#pfPromote label:has-text("العنوان") input', 'رئيس'); await p.click('#pfPromote .btn'); await p.locator('#confirmOk').click();
  await p.waitForSelector('.who-line:has-text("الدرجة 4")'); assert.equal(a.getEmployee(id).grade, 4); assert.equal(await p.getAttribute('[data-pf=promo]', 'aria-selected'), 'true');
  await openFold('pfUndo'); await p.fill('#pfUndo input', 'خطأ'); await p.click('#pfUndo .btn'); await p.locator('#confirmOk').click(); await p.waitForSelector('.who-line:has-text("الدرجة 5")');
  // الدورات: إضافة ثم تعديل
  await tab('courses', '#pfCourse'); await openFold('pfCourse'); const ci = p.locator('#pfCourse input[type=text]'); await ci.nth(0).fill('سلامة'); await ci.nth(1).fill('2024-01-05'); await ci.nth(2).fill('9'); await ci.nth(3).fill('معهد'); await p.click('#pfCourse .btn');
  await p.waitForSelector('.pf-panel td:has-text("سلامة")'); await p.click('.pf-panel td .btn:text("تعديل")'); await p.locator('#pfCourse input').first().fill('السلامة المهنية'); await p.click('#pfCourse .btn'); await p.waitForSelector('.pf-panel td:has-text("السلامة المهنية")'); assert.equal(a.getEmployeeFile(id).courses.length, 1); await shot('3-courses');
  await tab('evals', '#pfEval'); await openFold('pfEval'); await p.click('#pfEval .btn'); await p.waitForFunction(() => document.querySelectorAll('.evyear').length === 2); await shot('4-evals');
  await tab('leaves', '#pfLeave'); await openFold('pfLeave'); await p.fill('#pfLeave label:has-text("من") input', T); await p.fill('#pfLeave label:has-text("إلى") input', addDays(T, 2)); await p.click('#pfLeave .btn'); await p.waitForTimeout(500); if (await p.locator('#confirmOk').count()) await p.locator('#confirmOk').last().click(); await p.waitForSelector('.pf-panel td .chip'); await shot('5-leaves');
  await p.click('.pf-panel td .btn:text("إلغاء")'); await p.locator('.modal .btn.danger').last().click(); await p.waitForFunction(() => !document.querySelector('.pf-panel td .chip'));
  await tab('activities', '.act-panel h3'); await shot('6-activities');
  await tab('files', '#attAdd'); await p.click('#attAdd'); await p.waitForSelector('.pf-panel td:has-text("أمر إداري")'); await tab('log', '#empLog'); await shot('7-log');
  // لوحة المفاتيح: يسار = التالي، ويلتف من الأخير إلى الأول
  await p.focus('[data-pf=log]'); await p.keyboard.press('ArrowLeft'); await p.waitForSelector('.pf-panel dl'); assert.equal(await p.evaluate(() => document.activeElement.dataset.pf), 'data');
  // تعديل البيانات ثم العودة إلى الملف
  await p.click('#editEmp'); await p.fill('label:has-text("الشهادة") input', 'ماجستير'); await p.click('#saveEmp'); await p.waitForSelector('.pf dd:has-text("ماجستير")');
  await openFold('pfMove'); await p.fill('#pfMove label:has-text("تاريخ") input', T); await p.click('#pfMove .btn'); await p.waitForFunction(() => document.querySelectorAll('.pf-sec tbody tr').length === 2);
  assert.equal(await p.evaluate(() => { const m = document.querySelector('.modal'); return m.scrollWidth - m.clientWidth; }), 0);
  await p.keyboard.press('Escape'); await p.locator('.modal-x').click().catch(() => {}); await p.waitForFunction(() => !document.querySelector('.modal'));
  // إدخال غير محفوظ في شاشة أخرى لا يضيع عند الحفظ داخل الملف
  await p.click('nav button[data-view=complete]'); await p.uncheck('#bulkMissing'); await p.locator('input[data-key=qualification]').nth(4).fill('مسودة'); await p.fill('#quick', name); await p.click('.quick-list button'); await p.waitForSelector('.pf dl');
  await tab('courses', 'td .btn'); await p.click('.pf-panel td .btn:text("إلغاء")'); await p.locator('.modal .btn.danger').last().click(); await p.waitForFunction(() => !document.querySelector('.pf-panel td .btn')); await p.click('.modal .actions button:has-text("إغلاق")');
  assert.equal(await p.locator('input[data-key=qualification]').nth(4).inputValue(), 'مسودة');
  // «كيف حُسب» يفتح تبويب الترقية مباشرة، والمعطّل لا يظهر
  p.on('dialog', d => d.accept()); await p.click('nav button[data-view=promo]'); await p.locator('td .btn:text("كيف حُسب")').first().click(); await p.waitForSelector('.verdict'); await p.click('.modal .actions button:has-text("إغلاق")');
  a.setAttachmentsEnabled(false); a.setActivitiesEnabled(false); await p.reload(); await open(); assert.equal(await p.locator('.pf-tabs button').count(), 6);
  assert.deepEqual(errors, []); await b.close(); h.close(); console.log('UI-PROFILE OK', look, W);
})().catch(e => { console.error(e); process.exit(1); });
