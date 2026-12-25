'use strict';
const fs = require('node:fs');
const { chromium } = require('playwright');
const { start, SHIM } = require('./ui-harness');
const path = require('node:path');
const OUT = process.argv[2] || '/tmp/ui-shots';
require('node:fs').mkdirSync(OUT, { recursive: true });
const assert = require('node:assert/strict');
(async () => {
  const h = await start();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1 });
  const errors = global.__errors = []; page.on('pageerror', e => errors.push('pageerror: ' + e.message)); page.on('console', m => { if (m.type() === 'error' && !/Cairo\.ttf|404/.test(m.text())) errors.push('console: ' + m.text()); });
  await page.addInitScript(SHIM);
  await page.goto(h.url);
  await page.waitForSelector('#newEmp');
 
  const dir = await page.evaluate(() => [document.documentElement.dir, getComputedStyle(document.body).direction, document.documentElement.lang]);
  assert.deepEqual(dir, ['rtl', 'rtl', 'ar']);
  // الاستيراد
  await page.click('nav button[data-view=settings]'); await page.click('#openImport');
  await page.click('#pickImport');
  await page.waitForSelector('#commitImport');
  await page.screenshot({ path: path.join(OUT, '1-import-preview.png') });
  const txt = await page.textContent('.stat >> nth=1');
  assert.match(txt, /33/);
  // اختيار مرشح للعنوان الغامض ثم الحفظ
  await page.selectOption('select[aria-label="اختيار العنوان"]', { index: 1 });
  await page.click('#commitImport');
  await page.waitForSelector('table tbody tr.click');
  const n = await page.locator('table tbody tr.click').count();
  assert.equal(n, 33);
  await page.screenshot({ path: path.join(OUT, '2-employees.png') });
  // بحث بالهمزة
  await page.fill('input[aria-label=بحث]', 'اياد');
  await page.waitForFunction(() => document.querySelectorAll('table tbody tr.click').length === 1);
  // ملف الموظف
  await page.click('table tbody tr.click');
  await page.waitForSelector('#editEmp');
  await page.screenshot({ path: path.join(OUT, '3-profile.png') });
  // الصور معطّلة افتراضياً: لا أثر لها
  assert.equal(await page.locator('.photobox').count(), 0);
  await h.api.setPhotosEnabled(true);
  await page.click('.modal .actions button:has-text("إغلاق")');
  await page.click('table tbody tr.click');
  await page.waitForSelector('.emp-photo.logo img');
  await page.screenshot({ path: path.join(OUT, '3c-logo.png') });
  await page.click('#photoPick');
  await page.waitForSelector('img.emp-photo');
  await page.screenshot({ path: path.join(OUT, '3c-photo.png') });
  // تنزيل ملف الموظف PDF (حوار الحفظ يحاكيه الجسر)
  await page.click('#empPdf');
  await page.waitForSelector('#pdfGo');
  await page.screenshot({ path: path.join(OUT, '3b-pdf-options.png') });
  assert.match(await page.inputValue('label:has-text("من تاريخ") input'), /^\d{4}-01-01$/);
  await page.click('#pdfAll');
  assert.equal(await page.inputValue('label:has-text("إلى تاريخ") input'), '');
  await page.click('#pdfThisYear');
  await page.uncheck('input[data-item=phone]');
  await page.click('#pdfGo');
  await page.click('#pvSave');
  await page.waitForSelector('.toast:has-text("حُفظ الملف")');
  await page.click('#editEmp');
  await page.waitForSelector('#saveEmp');
  await page.screenshot({ path: path.join(OUT, '4-form.png') });
  // أدخل تاريخاً وتحقق من العرض العربي بأرقام لاتينية
  await page.fill('label:has-text("تاريخ التعيين") input', '2026-12-20');
  const prev = await page.textContent('label:has-text("تاريخ التعيين") span');
  assert.equal(prev, '20 كانون الأول 2026');
  await page.fill('label:has-text("المرتبة") input', '12');
  await page.fill('label:has-text("سبب الحفظ") textarea', 'اختبار الواجهة');
  await page.click('#saveEmp');
  await page.waitForSelector('.pf'); await page.click('.modal .actions button:has-text("إغلاق")');
  // المسارات
  await page.click('nav button[data-view=tracks]');
  await page.waitForSelector('#newTrack');
  await page.screenshot({ path: path.join(OUT, '5-tracks.png') });
  // الإعدادات
  await page.click('nav button[data-view=settings]');
  await page.click('#backupNow');
  await page.waitForSelector('table tbody tr');
  await page.screenshot({ path: path.join(OUT, '6-settings.png') });
  // موظف جديد: سلسلة المسار→الاختصاص→السلم→الدرجة→العنوان
  await page.click('nav button[data-view=employees]');
  await page.click('#newEmp');
  await page.fill('label:has-text("الاسم الثلاثي") input', 'سامر خالد حسن');
  const sel = (label) => `label.f:text-matches("^${label}") select`;
  await page.selectOption(sel('المسار'), { label: 'بكالوريوس' });
  await page.selectOption(sel('الاختصاص'), { label: 'كيمياوي' });
  const ladder = await page.$eval(sel('السلم / الفئة'), s => s.options[s.selectedIndex].text);
  assert.equal(ladder, 'النمط القياسي');
  await page.selectOption(sel('الدرجة'), '3');
  const t = await page.inputValue('label:has-text("العنوان الوظيفي") input');
  assert.equal(t, 'رئيس كيمياويين');
  await page.screenshot({ path: path.join(OUT, '7-newform.png') });
  await page.click('#saveEmp');
  await page.waitForSelector('.toast');
  const e = h.api.listEmployees({ q: 'سامر' })[0];
  assert.equal(e.title, 'رئيس كيمياويين'); assert.equal(e.grade, 3); assert.equal(e.grp, 'morning');
  const real = h.api.listEmployees({ q: 'اياد' })[0];
  assert.equal(real.hire_date, '2026-12-20'); assert.equal(real.rank, 12);
  assert.ok(h.api.listAudit({ entity: 'employee', entity_id: real.id }).some(a => a.reason === 'اختبار الواجهة'));
  // الدورات الحضورية: إنشاء → الرئيسية → التفاصيل → الاعتماد → علامة الاستمارة
  const day = require('../src/domain/dates').todayISO();
  await page.click('nav button[data-view=courses]');
  await page.click('#newTraining');
  await page.fill('#tcName', 'السلامة المهنية');
  await page.fill('.modal label:text-matches("^من") input', day);
  await page.fill('.modal label:text-matches("^إلى") input', day);
  await page.fill('#tcPlace', 'قاعة التدريب');
  await page.fill('.picker input[type=text]', 'اياد');
  await page.locator('.picklist label:visible input').first().check();
  await page.screenshot({ path: path.join(OUT, '8-course-new.png') });
  await page.click('#tcSave');
  await page.waitForSelector('button[data-course]');
  await page.screenshot({ path: path.join(OUT, '9-courses.png') });
  await page.click('button[data-course]');
  await page.click('#tcCertifyOpen');
  await page.fill('#tcNumber', '45'); await page.fill('#tcIssuer', 'قسم التدريب');
  await page.screenshot({ path: path.join(OUT, '10-course-details.png') });
  await page.click('#tcCertify');
  await page.waitForSelector('.modal .b-ok:text("معتمدة")');
  assert.equal(h.api.getEmployeeFile(real.id).courses.length, 1);
  await page.click('.modal .actions button:text("إغلاق")');
  await page.click('button[data-tab=external]');
  await page.click('button:text("إضافة دورة خارجية")');
  await page.waitForSelector('.modal');
  await page.click('.modal button:text("إلغاء")');
  await page.click('nav button[data-view=home]');
  await page.waitForSelector('h2:text("الدورات الحضورية")');
  await page.locator('h2:text("الدورات الحضورية")').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(OUT, '11-home.png'), fullPage: true });
  await page.click('nav button[data-view=form]');
  await page.selectOption('#fGroup', 'shift'); // الموظف التجريبي من المناوبين
  await page.click('#fShow');
  await page.waitForSelector('td.train');
  assert.match(await page.getAttribute('td.train', 'title'), /السلامة المهنية/);
  await page.screenshot({ path: path.join(OUT, '12-form-mark.png') });
  for (const theme of ['b', 'c']) {
    await page.evaluate(t => document.documentElement.setAttribute('data-theme', t), theme);
    await page.click('nav button[data-view=courses]');
    await page.click('button[data-tab=inhouse]');
    await page.waitForSelector('button[data-course]');
    await page.screenshot({ path: path.join(OUT, `13-theme-${theme}.png`) });
  }
  // الأرقام الهندية: لا يبقى رقم 0-9 في الأقسام، والحفظ يبقى بأرقام 0-9
  await page.click('nav button[data-view=settings]');
  await page.click('button[data-digits=hindi]');
  await page.waitForFunction(() => document.querySelector('button[data-digits=hindi][aria-pressed=true]'));
  for (const v of ['home', 'employees', 'form', 'duty', 'courses', 'promo']) {
    await page.click(`nav button[data-view=${v}]`);
    await page.waitForTimeout(600);
    const left = await page.evaluate(() => (document.getElementById('main').innerText.match(/.{0,15}[0-9].{0,15}/g) || []).slice(0, 3));
    assert.deepEqual(left, [], v);
    await page.screenshot({ path: path.join(OUT, `14-hindi-${v}.png`) });
  }
  await page.click('nav button[data-view=duty]');
  await page.locator('label.f:has-text("من") input').first().fill('2027-03-01');
  assert.equal(await page.locator('label.f:has-text("من") input').first().inputValue(), '٢٠٢٧-٠٣-٠١');
  await page.click('button:text("إضافة") >> nth=0');
  await page.waitForTimeout(600);
  assert.ok(h.api.getRosterData().holidays.some(x => x.from_date === '2027-03-01'));
  // الحقول والتلميحات، ثم الرجوع إلى 123
  for (const v of ['home', 'employees', 'form', 'duty', 'courses', 'promo', 'settings']) {
    await page.click(`nav button[data-view=${v}]`);
    await page.waitForTimeout(600);
    const left = await page.evaluate(() => [...document.querySelectorAll('#main *')].filter(e => !e.closest('[data-latin], pre, code'))
      .flatMap(e => [e.title, e.placeholder, e.getAttribute('aria-label'), e.matches('input[type=text], textarea') ? e.value : '']
        .concat([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data)))
      .filter(x => x && /[0-9]/.test(x) && !/\.(db|enc|json|docx|pdf)|[\\/]data[\\/]/i.test(x)).slice(0, 5));
    console.log('scan', v, JSON.stringify(left));
  }
  await page.click('button[data-digits=latin]');
  await page.waitForTimeout(600);
  await page.click('nav button[data-view=home]');
  await page.waitForTimeout(600);
  assert.ok(!/[٠-٩]/.test(await page.evaluate(() => document.getElementById('main').innerText)), 'latin again');
  await page.click('nav button[data-view=evals]');
  await page.click('#evalOpen'); await page.click('[data-choose=monthly]'); await page.locator('#main .evt tbody select').first().selectOption('ممتاز');
  await page.click('#evalSave');
  await page.waitForTimeout(700);
  assert.ok([0, 1].flatMap(n => h.api.getEvalSheet(new Date().getFullYear() - n).rows).some(r => r.months.some(m => m.grade === 'ممتاز')), 'eval saved');
  const widths = () => page.$$eval('.evt th', t => t.slice(2).map(x => Math.round(x.getBoundingClientRect().width)));
  console.log('W screen', JSON.stringify(await widths()));
  await page.screenshot({ path: path.join(OUT, 'eval-monthly.png') });
  await page.click('button[data-eval=annual]'); await page.waitForTimeout(300); await page.click('#evalBack'); await page.waitForSelector('.evview'); await page.click('#evalPdf'); await page.waitForSelector('#evalGoPdf'); await page.keyboard.press('Escape');
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(OUT, 'eval-annual.png') });
  await page.click('nav button[data-view=settings]');
  await page.uncheck('#sigShow'); await page.check('#sigShow'); await page.check('#sigEvery');
  await page.click('#sigAdd');
  await page.locator('input.sig').last().fill('نص إضافي');
  await page.click('#sigSave');
  await page.waitForTimeout(700);
  assert.equal(h.api.getEvalText().sigs.length, 4, 'sigs saved');
  await page.locator('#sigShow').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(OUT, 'eval-settings.png') });
  h.api.saveEvalText({ ...h.api.getEvalText(), show: true, everyPage: true, sigs: h.api.getEvalText().sigs.slice(0, 3) });
  fs.writeFileSync(path.join(OUT, 'eval.html'), h.api.evalHtml({ year: new Date().getFullYear() }));
  const pr = await page.context().browser().newPage();
  await pr.setViewportSize({ width: 1100, height: 700 });
  await pr.setContent(fs.readFileSync(path.join(OUT, 'eval.html'), 'utf8'));
  console.log('W print', JSON.stringify(await pr.$$eval('th', t => t.slice(3).map(x => Math.round(x.getBoundingClientRect().width)))));
  await pr.screenshot({ path: path.join(OUT, 'eval-print.png') });
  h.api.exportEvalDocx({ year: new Date().getFullYear() }, path.join(OUT, 'eval.docx'));
  assert.deepEqual(errors, []);
  console.log('UI-CHECK OK; screenshots in', OUT);
  await browser.close(); h.close();
})().catch(e => { console.error(e); console.error('PAGE ERRORS:', global.__errors); process.exit(1); });
