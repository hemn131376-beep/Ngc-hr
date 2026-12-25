'use strict';
const path = require('node:path');
const Zoom = require('../domain/zoom');
const fs = require('node:fs');
const { app, BrowserWindow, ipcMain, dialog, session, shell, nativeImage } = require('electron');
const { createApi } = require('../data/api');
const { todayISO } = require('../domain/dates');
const { processPhoto } = require('./photo');
const { MAX_INPUT } = require('../domain/photo');
const { MAX_SIZE: MAX_ATTACHMENT } = require('../data/attachments');
const { systemMessage } = require('../domain/system-errors');
const { needMB } = require('../domain/print-parts');
const { mergePdf } = require('../domain/pdf-merge');

// فحص ذاتي يشغّله سكربت البناء: --self-test=<ملف النتيجة>. بيانات مؤقتة معزولة، ولا يلمس بيانات البرنامج
const SEED = path.join(__dirname, '..', '..', 'seed');
const SELF_TEST = (process.argv.find(a => a.startsWith('--self-test=')) || '').slice('--self-test='.length);
if (SELF_TEST) app.setPath('userData', path.join(path.dirname(SELF_TEST), 'profile'));

// نسخة واحدة فقط
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) { app.exit(0); }
// سجل أخطاء البرنامج في errors.log داخل مجلد البيانات (يُقص عند 1MB)
function logError(what, e) {
  console.error(what, e);
  try {
    const file = path.join(dataDir(), 'errors.log');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.existsSync(file) && fs.statSync(file).size > 1024 * 1024) fs.renameSync(file, file + '.old');
    fs.appendFileSync(file, `${new Date().toISOString()} ${what}: ${(e && e.stack) || e}\n`);
  } catch { /* لا يجوز أن يُفشل التسجيلُ البرنامج */ }
}
process.on('uncaughtException', e => logError('uncaught', e));
process.on('unhandledRejection', e => logError('unhandled', e));

const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
// الدوال المسموح للواجهة باستدعائها (ما يأخذ مسار ملف يمر حصراً عبر حوارات النظام أدناه)
const ALLOWED = new Set(['getCapacity', 'auditView', 'cancelSectionMove', 'getFeatures', 'setFeature', 'listFeatures', 'checkLastBackup', 'getEvalText', 'saveEvalText', 'getEvalSheet', 'getEvalYears', 'saveEvaluations', 'appInfo', 'pinStatus', 'authStatus', 'restoreLatest', 'setupLogin', 'login', 'recoverLogin', 'listUsers', 'addUser', 'removeUser', 'resetUserPassword', 'updateMe', 'newRecovery', 'getDirectory', 'setSection', 'getOfficials', 'saveOfficials', 'getBundledUpdate', 'unlockBundledUpdate', 'applyBundledUpdate', 'dismissBundledUpdate', 'lock', 'getCatalog', 'saveTrack', 'saveLadder', 'saveLadderRow', 'saveSpecialty',
  'saveCustomFieldDef', 'createTrackFull', 'listEmployees', 'getEmployee', 'saveEmployee', 'changeGroup', 'undoGroupChange', 'undoWajbaChange', 'leaveWarnings', 'swapWarnings', 'setAnnualLeaveDays', 'deleteBackup', 'setFormMonthLive', 'setHidden', 'importCommit', 'backupNow', 'backups',
  'restoreBackup', 'getBackupEncryption', 'openVault', 'setWajbaDates', 'setBackupPassword', 'listAudit', 'importRegroup', 'getExternalBackup',
  'getRosterData', 'getHome', 'getRotation', 'getWaMessage', 'logWaOpen', 'saveHoliday', 'cancelHoliday', 'saveLeave', 'cancelLeave', 'assignWajba', 'setCell', 'saveCode', 'saveText', 'buildForm', 'commitWajbas',
  'getPromotionSettings', 'incrementReport', 'incrementSchedule', 'savePromotionSettings', 'saveDuration', 'previewLetter', 'addLetter', 'editLetter', 'voidLetter', 'listLetters', 'saveCourse', 'cancelCourse', 'saveEvaluation', 'getEmployeeFile', 'promotionReport', 'addWaiver', 'cancelWaiver', 'setVacancy', 'promote', 'undoPromotion',
  'saveTrainingCourse', 'cancelTrainingCourse', 'addParticipants', 'removeParticipant', 'listTrainingCourses', 'completeTrainingCourse', 'getTrainingHome', 'getTrainingMarks', 'getDigits', 'setDigits', 'getWeekendStyle', 'setWeekendStyle', 'getWeekendShading', 'setWeekendShading', 'getPhotosEnabled', 'setPhotosEnabled', 'getEmployeePhoto', 'deleteEmployeePhoto',
  'bulkUpdateEmployees', 'saveLeaveMany', 'cancelLeaves', 'getAlerts', 'getReport', 'saveSwap', 'cancelSwap', 'listSwaps', 'getAttachmentsEnabled', 'setAttachmentsEnabled', 'listAttachments', 'deleteAttachment',
  'getActivitiesEnabled', 'setActivitiesEnabled', 'listActivityReasons', 'saveActivityReason', 'getActivitySheet', 'activityRepeats', 'saveActivityPoints', 'cancelActivity', 'cancelActivityBatch', 'listActivities', 'activitySummary', 'editActivity', 'employeeActivity']);

let api = null, win = null;
const wrap = fn => { try { return { ok: true, data: fn() }; } catch (e) { if (!e || e.name !== 'UserError') logError('call', e); return { ok: false, error: systemMessage(e) || (e && e.message ? e.message : String(e)), user: e && e.name === 'UserError' }; } };

// يسجّل التصدير في سجل الحركات بعد نجاح كتابة الملف
function logged(result, kind, query) {
  if (!result.ok) return result;
  const log = wrap(() => api.logExport(kind, query));
  return log.ok ? result : { ok: false, error: 'حُفظ الملف لكن تعذّر تسجيله في سجل الحركات: ' + log.error };
}

function dataDir() {
  if (SELF_TEST) return path.join(path.dirname(SELF_TEST), 'data');
  // نسخة portable: البيانات بجوار الملف التنفيذي؛ غير ذلك: مجلد بيانات المستخدم
  return process.env.PORTABLE_EXECUTABLE_DIR ? path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'hr-data') : path.join(app.getPath('userData'), 'data');
}

// مضاد الفيروسات في Windows قد يمسك الملف لحظة: نعيد المحاولة، ولا يُفشل الحذفُ العملية
const removeTemp = dir => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch (e) { logError('temp cleanup', e); } };

// ملفات PDF مؤقتة بقيت بعد انقطاع الكهرباء (نسخة واحدة تعمل، فلا يستعملها أحد)
function cleanOldTemp() {
  const temp = app.getPath('temp');
  try { for (const f of fs.readdirSync(temp)) if (/^hr-(print|preview)-/.test(f)) removeTemp(path.join(temp, f)); } catch (e) { logError('temp cleanup', e); }
}
const monthly = () => { if (api) { const r = wrap(() => api.runMonthlyBackup()); if (!r.ok) logError('monthly backup', r.error); } };

// HTML ← PDF عبر نافذة مخفية بلا JavaScript؛ الملف المؤقت في مجلد فريد يُحذف دائماً
async function htmlToPdf(html, options) {
  const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'hr-print-'));
  let w = null;
  try {
    const tmp = path.join(dir, 'print.html');
    fs.writeFileSync(tmp, html, 'utf8');
    w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false, partition: 'print' } });
    // نفاد الذاكرة يُسقط عملية الطباعة وحدها: خطأ واضح بدل انتظار لا ينتهي
    const gone = new Promise((_, bad) => w.webContents.on('render-process-gone', (_e, d) => bad(Object.assign(new Error('print process gone: ' + (d && d.reason)), { code: 'ENOMEM' }))));
    gone.catch(() => {});
    const print = async () => { await w.loadFile(tmp); return w.webContents.printToPDF({ preferCSSPageSize: true, pageSize: 'A4', printBackground: true, ...options }); };
    return await Promise.race([print(), gone]);
  } catch (e) {
    // فشل طباعة ملف كبير سببه الذاكرة
    if (!e.code && html.length > 2e5) e.code = 'ENOMEM';
    throw e;
  } finally { if (w) w.destroy(); removeTemp(dir); }
}

// المطبوع الكبير: ينبّه إن كان يفوق الذاكرة المتاحة، ثم يطبع جزءاً بعد جزء ويدمجها. null = تراجع المستخدم
async function printDocument(parts, options) {
  const need = needMB(parts), warning = api.capacity.printWarning(need);
  if (warning) {
    const r = await dialog.showMessageBox(win, { type: 'warning', title: 'قدرة الحاسبة', message: 'هذا الملف قد يفوق قدرة هذه الحاسبة', detail: warning, buttons: ['متابعة', 'إلغاء'], defaultId: 1, cancelId: 1, noLink: true });
    if (r.response !== 0) return null;
    api.capacity.acceptPrint(need);
  }
  const start = Date.now(), files = [], n = parts.length;
  for (let i = 0; i < n; i++) files.push(await htmlToPdf(parts[i], n > 1 && options.footerTemplate ? { ...options, footerTemplate: options.footerTemplate.replace('صفحة <', `الجزء ${i + 1} من ${n} — صفحة <`) } : options));
  const pdf = mergePdf(files);
  if (api) api.capacity.noteTime('print', (Date.now() - start) / Math.max(1, n / 4)); // الملف الأكبر يُعطى وقتاً أطول
  return pdf;
}

// معاينة PDF في نافذة مستقلة؛ الملف المؤقت يُحذف عند إغلاقها
let previewWin = null;
const closePreview = () => { if (previewWin && !previewWin.isDestroyed()) previewWin.destroy(); previewWin = null; };
async function openPreview(parts, options) {
  const pdf = await printDocument([].concat(parts), options);
  if (!pdf) return null;
  closePreview();
  const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'hr-preview-'));
  const file = path.join(dir, 'preview.pdf');
  fs.writeFileSync(file, pdf);
  const w = new BrowserWindow({ width: 1000, height: 760, title: 'معاينة PDF', autoHideMenuBar: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, plugins: true, partition: 'print' } });
  w.removeMenu();
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.on('closed', () => removeTemp(dir));
  previewWin = w;
  w.maximize(); // الصفحة بعرض الشاشة كي تظهر النصوص الصغيرة واضحة
  await w.loadURL(require('node:url').pathToFileURL(file).href + '#toolbar=0&view=FitH');
  return true;
}
const pageFooter = '<div style="width:100%;text-align:center;font-size:10px;direction:rtl">صفحة <span class="pageNumber"></span> من <span class="totalPages"></span></div>';

// حجم الواجهة: يُحفظ على هذا الجهاز ويُعاد عند كل تشغيل
const zoomFile = () => path.join(dataDir(), 'zoom.json');
let zoom = 100;
function applyZoom(step) {
  const v = Zoom.next(zoom, step);
  if (v !== zoom) { zoom = v; try { fs.writeFileSync(zoomFile(), JSON.stringify({ zoom })); } catch { /* الحجم فقط: لا يعطّل العمل */ } }
  if (win && !win.isDestroyed()) { win.webContents.setZoomFactor(zoom / 100); win.webContents.send('hr:zoomed', zoom); }
  return zoom;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 980, minHeight: 600, title: 'إدارة الموظفين - شعبة المراقبة الإلكترونية', autoHideMenuBar: true, icon: path.join(__dirname, '../../assets/icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, 'preload.js'), webSecurity: true, spellcheck: false }
  });
  win.removeMenu();
  try { zoom = Zoom.valid(JSON.parse(fs.readFileSync(zoomFile(), 'utf8')).zoom); } catch { zoom = 100; }
  win.webContents.on('did-finish-load', () => applyZoom());
  win.webContents.on('before-input-event', (e, input) => { const step = Zoom.stepOf(input); if (step) { e.preventDefault(); applyZoom(step); } });
  win.webContents.on('zoom-changed', (_e, dir) => applyZoom(dir)); // Ctrl مع عجلة الفأرة
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  // الواجهة تمنع الإغلاق عند وجود ما لم يُحفظ (beforeunload)، وهنا يُسأل المستخدم
  win.webContents.on('will-prevent-unload', e => {
    const r = dialog.showMessageBoxSync(win, { type: 'warning', title: 'إدارة الموظفين', message: 'توجد بيانات كُتبت ولم تُحفظ', detail: 'إن أغلقت البرنامج الآن ضاعت.', buttons: ['البقاء في البرنامج', 'إغلاق دون حفظ'], defaultId: 0, cancelId: 0, noLink: true });
    if (r === 1) e.preventDefault(); // يعني: أغلق رغم المنع
  });
  win.on('closed', closePreview);
  win.on('session-end', finish); // إطفاء Windows أو تسجيل الخروج: لا يُطلق before-quit دائماً
  win.loadFile(path.join(__dirname, '..', 'ui', 'index.html'));
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

// رسالة عربية لأخطاء كتابة الملفات بدلاً من الرسالة التقنية
function fileError(e) {
  if (e && e.name === 'UserError') return e.message;
  if (e && ['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) return 'تعذّر الحفظ: الملف مفتوح في برنامج آخر أو المجلد محمي';
  logError('file', e);
  if (e && e.code === 'ENOSPC') return 'تعذّر الحفظ: القرص ممتلئ. أفرغ مساحة أو اختر قرصاً آخر ثم أعد المحاولة.';
  const sys = systemMessage(e); if (sys) return sys;
  return 'تعذّر حفظ الملف' + (e && e.code ? ` (${e.code})` : '');
}
// قرص ممتلئ في منتصف الكتابة: لا يبقى ملف ناقص، ولا يضيع ملف سابق بالاسم نفسه
function writeOut(file, data) {
  const tmp = `${file}.tmp`;
  try { fs.writeFileSync(tmp, data); fs.renameSync(tmp, file); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
}
const saveFile = fn => { try { return { ok: true, data: fn() }; } catch (e) { return { ok: false, error: fileError(e) }; } };

// أي خطأ عند الإقلاع يظهر في رسالة ثم يُغلق البرنامج (لا تبقى عملية خفية تمنع التشغيل التالي)
function startupFailed(e) {
  logError('startup', e);
  if (SELF_TEST) return finishSelfTest({ ok: false, error: String((e && e.stack) || e) });
  dialog.showErrorBox('تعذّر تشغيل البرنامج', `${systemMessage(e) || (e && e.message ? e.message : e)}\n\nمجلد البيانات:\n${dataDir()}\n\nلا تحذف أي ملف. النسخ الاحتياطية في المجلد backups داخله.`);
  app.exit(1);
}

function finishSelfTest(result) {
  try { finish(); } catch (e) { result = { ok: false, error: 'shutdown: ' + e.message }; }
  fs.writeFileSync(SELF_TEST, JSON.stringify(result));
  app.exit(result.ok ? 0 : 1);
}
// الواجهة، الجسر، قاعدة البيانات، PDF، الصور، الخط: كما ستعمل عند المستخدم
async function selfTest() {
  try {
    const page = win.webContents;
    if (page.isLoading()) await new Promise((ok, bad) => { page.once('did-finish-load', ok); page.once('did-fail-load', (_e, code, text) => bad(new Error(`UI: ${code} ${text}`))); });
    const info = await page.executeJavaScript("window.hr.call('appInfo')");
    if (!info.ok) throw new Error('bridge: ' + info.error);
    if (info.data.driver !== 'better-sqlite3') throw new Error('driver: ' + info.data.driver);
    await new Promise(r => setTimeout(r, 1500));
    if (!(await page.executeJavaScript('document.body.innerText.trim().length'))) throw new Error('UI is empty');
    const id = api.saveEmployee({ full_name: 'فحص البناء', group: 'morning', section: 'cameras' });
    const pdf = await htmlToPdf(api.employeeReportDocument(id, { color: true }).html);
    if (pdf.length < 5000 || pdf.subarray(0, 4).toString() !== '%PDF') throw new Error('PDF');
    if (nativeImage.createFromPath(path.join(__dirname, '../../assets/icon.png')).isEmpty()) throw new Error('icon');
    api.backupNow();
    // البيانات المضمّنة إن وُجدت: تُفتح وتُرحَّل في مجلد مؤقت آخر
    let included = null;
    if (fs.existsSync(path.join(SEED, 'initial'))) {
      const other = createApi({ dataDir: path.join(path.dirname(SELF_TEST), 'data2'), seedDir: SEED, logError });
      included = other.appInfo().sealed ? { encrypted: true } : { employees: Number(other._internal.db.get('SELECT COUNT(*) n FROM employees WHERE is_hidden=0').n) };
      other.shutdown();
    }
    finishSelfTest({ ok: true, included, electron: process.versions.electron, schema: info.data.schemaVersion, pdf: pdf.length, font: fs.existsSync(path.join(__dirname, '../../fonts/cairo-arabic.woff2')) });
  } catch (e) { finishSelfTest({ ok: false, error: String((e && e.stack) || e) }); }
}

if (gotLock) app.whenReady().then(() => {
  session.defaultSession.webRequest.onHeadersReceived((d, cb) => cb({ responseHeaders: { ...d.responseHeaders, 'Content-Security-Policy': [CSP] } }));
  session.defaultSession.setPermissionRequestHandler((_w, _p, cb) => cb(false));
  cleanOldTemp();
  api = createApi({ requireLogin: !SELF_TEST, dataDir: dataDir(), seedDir: SEED, ...(SELF_TEST ? { initialDir: null } : {}), logError });

  ipcMain.handle('hr:call', (_e, name, args) => {
    if (name === 'lock') closePreview();
    if (!ALLOWED.has(name)) return { ok: false, error: 'دالة غير مسموحة' };
    const r = wrap(() => api[name](...(Array.isArray(args) ? args : [])));
    if (r.ok && ['login', 'setupLogin', 'recoverLogin', 'restoreLatest'].includes(name)) setTimeout(monthly, 3000); // القاعدة تُفتح بعد الدخول
    return r;
  });
  // واتساب نصف آلي: يفتح محادثة wa.me فقط (رقم دولي أرقام فقط + نص)، والمستخدم يضغط «إرسال» بنفسه
  ipcMain.handle('hr:open-whatsapp', async (_e, num, text) => {
    if (typeof num !== 'string' || !/^\d{8,15}$/.test(num) || typeof text !== 'string' || text.length > 4000) return { ok: false, error: 'رقم أو نص غير صالح' };
    try { await shell.openExternal(`https://wa.me/${num}?text=${encodeURIComponent(text)}`); return { ok: true, data: true }; } catch { return { ok: false, error: 'تعذّر فتح واتساب' }; }
  });
  ipcMain.handle('hr:pick-import', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'اختر ملف Word', properties: ['openFile'], filters: [{ name: 'Word', extensions: ['docx'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: true, data: null };
    return wrap(() => api.importPreviewFile(r.filePaths[0]));
  });
  ipcMain.handle('hr:pick-restore', async (_e, password) => {
    const r = await dialog.showOpenDialog(win, { title: 'اختر نسخة احتياطية', properties: ['openFile'], filters: [{ name: 'نسخة احتياطية', extensions: ['db', 'enc'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: true, data: null };
    return wrap(() => api.restoreFromPath(r.filePaths[0], typeof password === 'string' ? password : undefined));
  });
  ipcMain.handle('hr:zoom', (_e, step) => applyZoom(['in', 'out', 'reset'].includes(step) ? step : null));
  ipcMain.handle('hr:export-json', async () => {
    const r = await dialog.showSaveDialog(win, { title: 'تصدير JSON', defaultPath: `hr-export-${todayISO()}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return { ok: true, data: null };
    return logged(saveFile(() => api.exportJsonToFile(r.filePath)), 'json');
  });
  ipcMain.handle('hr:pick-wajbas', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'اختر استمارة Word', properties: ['openFile'], filters: [{ name: 'Word', extensions: ['docx'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: true, data: null };
    return wrap(() => api.proposeWajbasFile(r.filePaths[0]));
  });
  ipcMain.handle('hr:export-form', async (_e, kind, query) => {
    if (!query || typeof query !== 'object' || typeof query.group !== 'string' || typeof query.to !== 'string') return { ok: false, error: 'طلب تصدير غير صالح' };
    const ext = kind === 'pdf' ? 'pdf' : 'docx';
    const r = await dialog.showSaveDialog(win, { title: 'حفظ الاستمارة', defaultPath: `form-${query.group}-${String(query.to).slice(0, 7)}.${ext}`, filters: [{ name: ext, extensions: [ext] }] });
    if (r.canceled || !r.filePath) return { ok: true, data: null };
    try {
      if (ext === 'docx') return logged(saveFile(() => api.exportFormDocx(query, r.filePath)), 'form-docx', query);
      const pdf = await printDocument(api.formHtmlParts(query), { landscape: true });
      if (!pdf) return { ok: true, data: null };
      writeOut(r.filePath, pdf);
      return logged({ ok: true, data: r.filePath }, 'form-pdf', query);
    } catch (e) { return { ok: false, error: fileError(e) }; }
  });
  ipcMain.handle('hr:export-eval', async (_e, kind, query) => {
    if (!query || typeof query !== 'object') return { ok: false, error: 'طلب تصدير غير صالح' };
    const ext = kind === 'pdf' ? 'pdf' : 'docx', doc = wrap(() => [api.evalFileName(query), api.evalDocument(query)]); // القفل والمدة قبل الحوار
    if (!doc.ok) return doc;
    const r = await dialog.showSaveDialog(win, { title: 'حفظ استمارة التقييم', defaultPath: `${doc.data[0]}.${ext}`, filters: [{ name: ext, extensions: [ext] }] });
    if (r.canceled || !r.filePath) return { ok: true, data: null };
    try {
      if (ext === 'docx') return logged(saveFile(() => api.exportEvalDocx(query, r.filePath)), 'eval-docx', query);
      const pdf = await printDocument(doc.data[1].parts, { landscape: doc.data[1].landscape });
      if (!pdf) return { ok: true, data: null };
      writeOut(r.filePath, pdf);
      return logged({ ok: true, data: r.filePath }, 'eval-pdf', query);
    } catch (e) { return { ok: false, error: fileError(e) }; }
  });
  ipcMain.handle('hr:pick-photo', async (_e, id) => {
    // يتحقق من القفل والتفعيل والموظف قبل إظهار الحوار
    const allowed = wrap(() => api.getEmployeePhoto(id));
    if (!allowed.ok) return allowed;
    const r = await dialog.showOpenDialog(win, { title: 'اختر صورة الموظف', properties: ['openFile'], filters: [{ name: 'صور', extensions: ['jpg', 'jpeg', 'png'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: true, data: null };
    return wrap(() => {
      let buffer;
      try {
        if (fs.statSync(r.filePaths[0]).size > MAX_INPUT) buffer = null;
        else buffer = fs.readFileSync(r.filePaths[0]);
      } catch { throw Object.assign(new Error('تعذّرت قراءة الملف'), { name: 'UserError' }); }
      if (!buffer) throw Object.assign(new Error('حجم الصورة أكبر من 10MB'), { name: 'UserError' });
      return api.saveEmployeePhoto(id, processPhoto(buffer, nativeImage));
    });
  });
  ipcMain.handle('hr:preview', async (_e, kind, a, b, c) => {
    const doc = wrap(() => { // كل مصدر محروس بالقفل داخل api
      if (kind === 'form') return [api.formHtmlParts(a), { landscape: true }];
      if (kind === 'eval') { const d = api.evalDocument(a || {}); return [d.parts, { landscape: d.landscape }]; }
      if (kind === 'report') return [api.reportHtml(a, b, c), { displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: pageFooter }];
      if (kind === 'audit') return [api.auditHtmlParts(a || {}), { landscape: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: pageFooter }];
      if (kind === 'employee') { const d = api.employeeReportDocument(a, b); return [d.html, { displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: d.footer }]; }
      throw new Error('طلب معاينة غير صالح');
    });
    if (!doc.ok) return doc;
    try { return { ok: true, data: await openPreview(...doc.data) }; }
    catch (e) { closePreview(); return { ok: false, error: fileError(e) }; }
  });
  ipcMain.handle('hr:preview-close', () => { closePreview(); return { ok: true, data: true }; });
  ipcMain.handle('hr:export-audit', async (_e, query) => {
    const doc = wrap(() => api.auditHtmlParts(query && typeof query === 'object' ? query : {})); // يتحقق من القفل قبل الحوار
    if (!doc.ok) return doc;
    const r = await dialog.showSaveDialog(win, { title: 'حفظ سجل الحركات', defaultPath: `audit-${todayISO()}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (r.canceled || !r.filePath) return { ok: true, data: null };
    try {
      const pdf = await printDocument(doc.data, { landscape: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: pageFooter });
      if (!pdf) return { ok: true, data: null };
      writeOut(r.filePath, pdf);
      return logged({ ok: true, data: r.filePath }, 'audit-pdf', query);
    } catch (e) { return { ok: false, error: fileError(e) }; }
  });
  ipcMain.handle('hr:export-employee', async (_e, id, options) => {
    // يتحقق من القفل والمعرّف والخيارات قبل إظهار حوار الحفظ
    const doc = wrap(() => api.employeeReportDocument(id, options));
    if (!doc.ok) return doc;
    const r = await dialog.showSaveDialog(win, { title: 'حفظ ملف الموظف', defaultPath: doc.data.fileName, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (r.canceled || !r.filePath) return { ok: true, data: null };
    try {
      const pdf = await printDocument([doc.data.html], { displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: doc.data.footer });
      if (!pdf) return { ok: true, data: null };
      writeOut(r.filePath, pdf);
    } catch (e) { return { ok: false, error: fileError(e) }; }
    const log = wrap(() => api.logEmployeeExport(id, options));
    return log.ok ? { ok: true, data: r.filePath } : { ok: false, error: 'حُفظ الملف لكن تعذّر تسجيله في سجل التدقيق: ' + log.error };
  });
  ipcMain.handle('hr:export-report', async (_e, kind, month, options) => {
    const doc = wrap(() => api.reportHtml(kind, month, options)); // يتحقق من القفل والمدخلات قبل الحوار
    if (!doc.ok) return doc;
    const r = await dialog.showSaveDialog(win, { title: 'حفظ التقرير', defaultPath: kind === 'directory' ? `employees-${todayISO()}.pdf` : `report-${kind === 'leaves' ? 'leaves-' + month : (kind === 'activities' ? 'activities-' : 'stats-') + todayISO()}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (r.canceled || !r.filePath) return { ok: true, data: null };
    try {
      const pdf = await printDocument([doc.data], { displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: pageFooter });
      if (!pdf) return { ok: true, data: null };
      writeOut(r.filePath, pdf);
      return logged({ ok: true, data: r.filePath }, 'report-pdf', { content: kind, ...(month && typeof month === 'object' ? { from: month.from, to: month.to } : { from: month }) });
    } catch (e) { return { ok: false, error: fileError(e) }; }
  });
  ipcMain.handle('hr:pick-attachment', async (_e, id) => {
    const allowed = wrap(() => api.listAttachments(id)); // القفل والتفعيل والموظف قبل الحوار
    if (!allowed.ok) return allowed;
    const r = await dialog.showOpenDialog(win, { title: 'اختر المرفق', properties: ['openFile'], filters: [{ name: 'PDF وصور وWord', extensions: ['pdf', 'jpg', 'jpeg', 'png', 'docx'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: true, data: null };
    return wrap(() => {
      const user = m => Object.assign(new Error(m), { name: 'UserError' });
      let size, data;
      try { size = fs.statSync(r.filePaths[0]).size; if (size <= MAX_ATTACHMENT) data = fs.readFileSync(r.filePaths[0]); } catch { throw user('تعذّرت قراءة الملف'); }
      if (size > MAX_ATTACHMENT) throw user('حجم الملف أكبر من 5MB');
      return api.addAttachment(id, path.basename(r.filePaths[0]), data);
    });
  });
  ipcMain.handle('hr:save-attachment', async (_e, id) => {
    const doc = wrap(() => api.getAttachmentFile(id));
    if (!doc.ok) return doc;
    const r = await dialog.showSaveDialog(win, { title: 'حفظ نسخة من المرفق', defaultPath: doc.data.fileName, filters: [{ name: doc.data.ext, extensions: [doc.data.ext] }] });
    if (r.canceled || !r.filePath) return { ok: true, data: null };
    return saveFile(() => { fs.writeFileSync(r.filePath, doc.data.data); return r.filePath; });
  });
  ipcMain.handle('hr:pick-backup-dir', async () => {
    const allowed = wrap(() => api.getExternalBackup()); // يتحقق من القفل قبل إظهار الحوار
    if (!allowed.ok) return allowed;
    const r = await dialog.showOpenDialog(win, { title: 'اختر مجلد النسخ الخارجي (خارج مجلدات النظام)', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return { ok: true, data: null };
    return wrap(() => api.setExternalBackupDir(r.filePaths[0]));
  });
  createWindow();
  if (SELF_TEST) return selfTest();
  // النسخ الخارجي: بعد الدخول، ثم كل ساعة إن بقي البرنامج مفتوحاً، وعند الإغلاق
  setInterval(monthly, 3600 * 1000).unref?.();
}).catch(startupFailed);

// نسخة تلقائية عند الإغلاق (آخر 30)
function finish() { if (api) { const a = api; api = null; a.shutdown(); } }
// will-quit لا before-quit: إن اختار المستخدم البقاء عند التنبيه تبقى قاعدة البيانات مفتوحة
app.on('will-quit', finish);
app.on('window-all-closed', () => app.quit());
