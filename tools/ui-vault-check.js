'use strict';
// فحص الدخول في المتصفح: الحساب الأول، إعادة الفتح بكلمة السر فقط، تغيير المستخدم، الاسترداد، القفل، المشاهد
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { start, SHIM } = require('./ui-harness');
const PW = 'سر١٢٣٤٥٦٧', OUT = process.argv[2] || path.join(os.tmpdir(), 'ui-shots');
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-login-')), browser = await chromium.launch(), errors = [];
  const open = async h => { const p = await browser.newPage({ viewport: { width: 1360, height: 900 } }); p.setDefaultTimeout(8000); p.on('pageerror', e => errors.push(e.message)); await p.addInitScript(SHIM); await p.goto(h.url); return p; };
  const shot = (p, n) => p.screenshot({ path: path.join(OUT, `login-${n}.png`) });
  let h = await start(0, dir, { login: false }), p = await open(h);
  await p.waitForSelector('#setName'); await shot(p, 'setup'); assert.equal(await p.locator('nav').count(), 0);
  await p.fill('#setName', 'علي'); await p.fill('#setPw', PW); await p.fill('#setPw2', PW + 'x'); await p.click('#setGo'); await p.waitForSelector('.toast.err');
  await p.fill('#setPw2', PW); await p.click('#setGo');
  const code = await p.textContent('#recoveryCode'); assert.match(code, /^([A-Z2-9]{4}-){4}[A-Z2-9]{4}$/); await shot(p, 'recovery');
  assert.ok(await p.isDisabled('#recDone')); await p.check('#recSaved'); await p.click('#recDone'); await p.waitForSelector('#newEmp');
  await p.click('nav button[data-view=settings]'); await p.waitForSelector('#usersCard');
  await p.fill('#uName', 'سارة'); await p.selectOption('#uRole', 'viewer'); await p.fill('#uPw', 'sara-1234'); await p.fill('#uPw2', 'sara-1234'); await p.click('#uAdd'); await p.waitForSelector('#usersCard td:has-text("سارة")');
  await p.locator('#usersCard').scrollIntoViewIfNeeded(); await shot(p, 'users');
  // تغيير اسمي
  await p.fill('#meName', 'علي حسن'); await p.click('#meSave'); await p.waitForSelector('.toast.err'); await p.fill('#meCur', PW); await p.click('#meSave'); await p.waitForSelector('.lock-name:has-text("علي حسن")');
  await p.close(); h.close(); assert.ok(!fs.existsSync(path.join(dir, 'hr.db')));
  // بعد إعادة التشغيل: الاسم محفوظ وكلمة السر فقط
  h = await start(0, dir, { login: false }); p = await open(h);
  assert.equal(await p.textContent('#loginUser'), 'علي حسن'); assert.equal(await p.locator('#loginName').count(), 0); await shot(p, 'login');
  await p.fill('#loginPw', 'wrong-one'); await p.click('#loginGo'); await p.waitForSelector('.toast.err'); assert.equal(await p.inputValue('#loginPw'), '');
  await p.click('#changeUser'); await shot(p, 'change'); await p.fill('#loginName', 'سارة'); await p.fill('#loginPw', 'sara-1234'); await p.keyboard.press('Enter'); await p.waitForSelector('.viewer-note');
  assert.equal(await p.locator('nav button[data-view=settings]').count(), 0);
  // خروج ودخول مستخدم آخر دون إغلاق البرنامج
  await p.click('#meBtn'); await p.click('#meOut'); assert.equal(await p.textContent('#loginUser'), 'سارة'); await p.click('#changeUser'); await p.fill('#loginName', 'علي حسن'); await p.fill('#loginPw', PW); await p.click('#loginGo'); await p.waitForSelector('nav button[data-view=settings]');
  await p.click('nav button[data-view=settings]'); await p.click('#checkBackup'); await p.waitForSelector('text=النسخة سليمة');
  // قفل عدم الاستعمال: ما كُتب يبقى للمستخدم نفسه
  await p.fill('#uName', 'نص لم يُحفظ'); await p.evaluate(() => { lastActive = 0; return autoLock(); }); await p.waitForSelector('.idle-lock #loginPw'); await p.fill('#loginPw', PW); await p.click('#loginGo'); await p.waitForSelector('.idle-lock', { state: 'detached' });
  assert.equal(await p.inputValue('#uName'), 'نص لم يُحفظ');
  await p.evaluate(() => { lastActive = 0; return autoLock(); }); await p.click('#changeUser'); await p.fill('#loginName', 'سارة'); await p.fill('#loginPw', 'sara-1234'); await p.click('#loginGo'); await p.waitForSelector('.viewer-note'); assert.equal(await p.locator('#uName').count(), 0);
  // الاسترداد
  await p.click('#meBtn'); await p.click('#meOut'); await p.click('#forgot'); await p.fill('#recName', 'علي حسن'); await p.fill('#recCode', code.toLowerCase()); await p.fill('#recPw', 'new-pass-9'); await p.fill('#recPw2', 'new-pass-9'); await p.click('#recGo'); await p.waitForSelector('nav button[data-view=settings]');
  await p.click('nav button[data-view=settings]'); await p.click('#openAudit'); await p.waitForSelector('td:has-text("استرداد كلمة سر")'); await shot(p, 'audit');
  assert.deepEqual(errors, []);
  await browser.close(); h.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log('UI-LOGIN OK');
})().catch(e => { console.error(e); process.exit(1); });
