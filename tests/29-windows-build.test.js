'use strict';
process.env.HR_DB_DRIVER = process.env.HR_DB_DRIVER || 'node:sqlite';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), Module = require('node:module');
const ROOT = path.join(__dirname, '..');

test('ملف البناء: CRLF وASCII، وكل goto له وجهة', () => {
  const bat = fs.readFileSync(path.join(ROOT, 'build-and-install.bat'), 'latin1');
  assert.ok(!/[^\x00-\x7f]/.test(bat)); assert.ok(!/[^\r]\n/.test(bat));
  for (const [, l] of bat.matchAll(/(?:goto|call :)\s*([a-z]+)/g)) assert.match(bat, new RegExp(`^:${l}\\r$`, 'm'));
});

test('إصدارات مثبّتة بلا حزم Git ولا سكربتات تثبيت', () => {
  const p = require('../package.json');
  for (const v of Object.values({ ...p.dependencies, ...p.devDependencies })) assert.match(v, /^\d+\.\d+\.\d+$/);
  assert.equal(p.scripts.postinstall, undefined);
  assert.match(p.build.nsis.artifactName, /^HR-Manager-Setup-[\x20-\x7e]+$/); assert.equal(p.build.win.target.length, 1);
});

test('renameRetry يعيد المحاولة عند قفل مؤقت ولا يبتلع الخطأ الدائم', () => {
  const { renameRetry } = require('../src/data/backup'), real = fs.renameSync; let n = 0;
  try {
    fs.renameSync = () => { if (++n < 3) throw Object.assign(new Error('x'), { code: 'EPERM' }); };
    renameRetry('a', 'b'); assert.equal(n, 3);
    fs.renameSync = () => { throw Object.assign(new Error('x'), { code: 'ENOENT' }); };
    assert.throws(() => renameRetry('a', 'b'), { code: 'ENOENT' });
  } finally { fs.renameSync = real; }
});

// electron بديل: يفحص مسار --self-test وأنه لا يلمس بيانات المستخدم
test('الفحص الذاتي بعد البناء: نجاح وفشل، ببيانات معزولة', async () => {
  const run = async pdf => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-self-')), out = path.join(dir, 'result.json');
    let done; const exited = new Promise(r => { done = r; }), handlers = {};
    class Win {
      constructor() { this.webContents = { setWindowOpenHandler() {}, on() {}, isLoading: () => false, printToPDF: async () => pdf,
        executeJavaScript: async js => (js.includes('appInfo') ? (r => ({ ...r, data: { ...r.data, driver: 'better-sqlite3' } }))(handlers['hr:call'](null, 'appInfo', [])) : 10) }; }
      removeMenu() {} on() {} async loadFile() {} destroy() {} isDestroyed() { return false; }
    }
    const paths = { temp: dir, userData: '/nonexistent-user-data' };
    const electron = { BrowserWindow: Win, dialog: { showErrorBox() {} }, shell: {}, nativeImage: { createFromPath: () => ({ isEmpty: () => false }) },
      session: { defaultSession: { webRequest: { onHeadersReceived() {} }, setPermissionRequestHandler() {} } }, ipcMain: { handle: (k, f) => { handlers[k] = f; } },
      app: { requestSingleInstanceLock: () => true, setPath: (k, v) => { paths[k] = v; }, getPath: k => paths[k], whenReady: async () => {}, on() {}, quit() {}, exit: done } };
    const load = Module._load, file = require.resolve('../src/main/main.js'), before = ['uncaughtException', 'unhandledRejection'].map(e => process.listeners(e));
    process.argv.push('--self-test=' + out);
    try { Module._load = function (n, ...a) { return n === 'electron' ? electron : load.call(this, n, ...a); }; delete require.cache[file]; require(file); }
    finally { Module._load = load; process.argv.pop(); }
    const code = await exited;
    ['uncaughtException', 'unhandledRejection'].forEach((e, i) => process.listeners(e).filter(l => !before[i].includes(l)).forEach(l => process.removeListener(e, l)));
    assert.equal(paths.userData, path.join(dir, 'profile')); assert.ok(fs.existsSync(path.join(dir, 'data', 'hr.db')));
    const r = JSON.parse(fs.readFileSync(out, 'utf8')); fs.rmSync(dir, { recursive: true, force: true });
    return [code, r];
  };
  const [c1, r1] = await run(Buffer.concat([Buffer.from('%PDF'), Buffer.alloc(6000)]));
  assert.equal(c1, 0, r1.error); assert.equal(r1.ok, true);
  const [c2, r2] = await run(Buffer.from('bad'));
  assert.equal(c2, 1); assert.match(r2.error, /PDF/);
});
