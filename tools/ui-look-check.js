'use strict';
// فحص المظهر: شاشة الترحيب، الحفظ، التبديل من الإعدادات والرجوع، الليلي والتلقائي، القفل، وتطابق نمط ويندوز
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { start, SHIM } = require('./ui-harness');
const OUT = process.argv[2] || path.join(os.tmpdir(), 'ui-shots');
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const h = await start(), browser = await chromium.launch(), errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } }), p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push(m.text()); });
  await p.addInitScript(() => { window.__freshLook = true; }); await p.addInitScript(SHIM);
  const attrs = () => p.evaluate(() => ['data-ui', 'data-theme', 'data-accent', 'data-mode'].map(a => document.documentElement.getAttribute(a)));
  const shot = async n => { await p.waitForTimeout(250); await p.screenshot({ path: path.join(OUT, `look-${n}.png`) }); };
  await p.goto(h.url); await p.waitForSelector('#lookOk'); assert.deepEqual(await attrs(), ['mac', null, 'blue', 'light']); await shot('welcome');
  await p.click('.look [data-style=win]'); await p.click('.look [data-theme=b]'); assert.deepEqual(await attrs(), ['win', 'b', null, null]); await shot('welcome-win');
  await p.reload(); await p.waitForSelector('#lookOk'); // لم يضغط متابعة: تظهر مرة أخرى
  await p.click('.look [data-accent=teal]'); await p.click('.look [data-mode=dark]'); await shot('welcome-dark'); await p.click('#lookOk'); await p.waitForSelector('#newEmp');
  await p.reload(); await p.waitForSelector('#newEmp'); assert.equal(await p.locator('#lookOk').count(), 0); assert.deepEqual(await attrs(), ['mac', null, 'teal', 'dark']);
  await p.click('nav button[data-view=settings]'); await p.waitForSelector('#lookCard');
  await p.click('.look [data-mode=auto]'); await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForFunction(() => document.documentElement.dataset.mode === 'dark'); await p.emulateMedia({ colorScheme: 'light' }); await p.waitForFunction(() => document.documentElement.dataset.mode === 'light');
  await p.locator('#lookCard').scrollIntoViewIfNeeded(); await shot('settings');
  await p.click('.look [data-style=win]'); assert.equal((await attrs())[0], 'win'); await p.reload(); await p.waitForSelector('#newEmp'); assert.equal((await attrs())[0], 'win');
  h.api.lock(); await p.evaluate(() => localStorage.setItem('hr-ui', '{bad')); await p.reload(); await p.waitForSelector('#lookOk'); await p.click('#lookOk'); await p.waitForSelector('.lock'); await shot('lock');
  // بلا تخزين محلي: لا شاشة ترحيب متكررة، ويعمل بنمط ويندوز
  const q = await (await browser.newContext()).newPage(); q.on('pageerror', e => errors.push(e.message));
  await q.addInitScript(SHIM.slice(SHIM.indexOf('window.hr'))); await q.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new Error('x'); } })); await q.goto(h.url); await q.waitForSelector('.lock'); assert.equal(await q.getAttribute('html', 'data-ui'), 'win');
  assert.deepEqual(errors, []); await browser.close(); h.close(); console.log('UI-LOOK OK');
})().catch(e => { console.error(e); process.exit(1); });
