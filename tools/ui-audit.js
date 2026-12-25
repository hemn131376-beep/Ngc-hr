'use strict';
/* تدقيق آلي للواجهة: تباين، أهداف النقر، أسماء العناصر، تمرير أفقي، لوحة المفاتيح. */
const { chromium } = require('playwright');
const { start, SHIM } = require('./ui-harness');
const path = require('node:path');
const VIEWS = ['home', 'employees', 'complete', 'tracks', 'form', 'duty', 'courses', 'evals', 'activities', 'wajbas', 'swaps', 'reports', 'import', 'promo', 'letters', 'audit', 'settings'];
const scan = () => {
  const rgb = c => { const m = c.match(/[\d.]+/g); if (!m) return [0, 0, 0, 0]; if (c.startsWith('color(srgb')) return [m[0] * 255, m[1] * 255, m[2] * 255, m[3] === undefined ? 1 : +m[3]]; return [+m[0], +m[1], +m[2], m[3] === undefined ? 1 : +m[3]]; };
  const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const bgOf = el => { const s = []; for (let e = el; e; e = e.parentElement) s.push(rgb(getComputedStyle(e).backgroundColor)); return s.reverse().reduce((acc, c) => over(c, acc), [255, 255, 255, 1]); };
  const lum = c => { const [r, g, b] = c.slice(0, 3).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  const out = { contrast: [], target: [], name: [], overflow: 0 };
  const tag = e => `${e.tagName.toLowerCase()}.${String(e.className).replace(/\s+/g, '.')} "${(e.textContent || e.value || '').trim().slice(0, 25)}"`;
  for (const e of document.querySelectorAll('body *')) {
    if (!e.offsetParent && getComputedStyle(e).position !== 'fixed') continue;
    const cs = getComputedStyle(e);
    if ([...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) && !e.closest(':disabled') && e.tagName !== 'OPTION') {
      const bg = bgOf(e), fg = over(rgb(cs.color), bg), a = lum(fg), b = lum(bg), r = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
      const large = parseFloat(cs.fontSize) >= 24 || (parseFloat(cs.fontSize) >= 18.66 && +cs.fontWeight >= 700);
      if (r < (large ? 3 : 4.5)) out.contrast.push(`${r.toFixed(2)} ${tag(e)}`);
    }
    if (e.matches('button, select, input:not([type=hidden]):not(.cal-input)')) {
      const box = (e.type === 'checkbox' && e.closest('label')) || e, q = box.getBoundingClientRect();
      if (q.width && (q.width < 24 || q.height < 24)) out.target.push(`${Math.round(q.width)}x${Math.round(q.height)} ${tag(e)}`);
      const named = e.getAttribute('aria-label') || e.title || e.placeholder || e.closest('label') || (e.tagName === 'BUTTON' && e.textContent.trim());
      if (!named) out.name.push(tag(e));
    }
  }
  out.overflow = document.documentElement.scrollWidth - innerWidth;
  return out;
};
(async () => {
  const h = await start();
  h.api.importCommit(h.api.importPreviewFile(path.join(__dirname, '../tests/fixtures/employees.docx')).token, {});
  h.api.setActivitiesEnabled(true); h.api.saveActivityReason({ name: 'مبادرة' });
  const browser = await chromium.launch();
  const sum = {};
  const add = (k, list) => { sum[k] = sum[k] || new Set(); list.forEach(x => sum[k].add(x)); };
  for (const [theme, width] of [['a', 1360], ['b', 1360], ['c', 1360], ['a', 800], ...['blue', 'teal', 'royal', 'green'].flatMap(c => [[`mac-${c}-light`, 1360], [`mac-${c}-dark`, 1360]]), ['mac-blue-light', 800]]) {
    const page = await browser.newPage({ viewport: { width, height: 860 } });
    await page.addInitScript(t => { const [m, accent, mode] = t.split('-'); if (m === 'mac') window.__look = { style: 'mac', accent, mode }; }, theme);
    await page.addInitScript(SHIM);
    await page.addInitScript(t => localStorage.setItem('hr-theme', t), theme);
    await page.goto(h.url); await page.waitForSelector('#newEmp');
    for (const v of VIEWS) {
      if (v === 'import' || v === 'audit') { await page.click('nav button[data-view=settings]'); await page.click(v === 'audit' ? '#openAudit' : '#openImport'); } else await page.click(`nav button[data-view=${v}]`); await page.waitForTimeout(350);
      const r = await page.evaluate(scan);
      add('contrast ' + theme, r.contrast); add('target', r.target.map(x => v + ' ' + x.replace(/"[^"]*"$/, ''))); add('name', r.name.map(x => v + ' ' + x));
      if (r.overflow > 0) add('overflow', [`${width} ${v} +${r.overflow}px`]);
    }
    if (width === 1360 && theme === 'a') {
      await page.click('nav button[data-view=employees]'); await page.waitForSelector('tbody tr.click');
      const kb = {};
      kb.rowFocusable = await page.evaluate(() => document.querySelector('tbody tr.click').tabIndex >= 0 || !!document.querySelector('tbody tr.click button, tbody tr.click a'));
      await page.focus('#newEmp'); await page.keyboard.press('Enter'); await page.waitForSelector('.modal');
      let inside = true;
      for (let i = 0; i < 45; i++) { await page.keyboard.press('Tab'); inside = inside && await page.evaluate(() => !!document.activeElement.closest('.modal')); }
      kb.focusTrapped = inside;
      await page.keyboard.press('Escape'); kb.escCloses = !(await page.$('.modal'));
      kb.focusRestored = await page.evaluate(() => document.activeElement.id === 'newEmp');
      console.log('keyboard', JSON.stringify(kb));
    }
    await page.close();
  }
  for (const [k, s] of Object.entries(sum)) if (s.size) console.log(`== ${k}: ${s.size}\n  ` + [...s].slice(0, 12).join('\n  '));
  await browser.close(); h.close();
})().catch(e => { console.error(e); process.exit(1); });
