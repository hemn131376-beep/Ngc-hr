'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { openDb } = require('./driver');
const { encryptFile, decryptFile, fileSalt } = require('./crypt');

// المحتفَظ به لكل نوع؛ null = دائم (النسخ اليدوية لا تُحذف تلقائياً)
const KEEP_BY_KIND = { manual: null, monthly: null, daily: 30, exit: 30, 'pre-migrate': 10, 'pre-restore': 10 };
const KEEP = 10;
// بتوقيت الجهاز
const stamp = (d = new Date()) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15) + String(d.getMilliseconds()).padStart(3, '0');

// مفتاح النسخ، وإلا مفتاح ملف البيانات كي لا تكشف النسخ ما يخفيه
const backupKey = db => db.get("SELECT value FROM settings WHERE key IN ('backup_key','db_key') AND value IS NOT NULL ORDER BY key LIMIT 1")?.value ?? null;

// قائمة المستخدمين ترافق النسخ المشفّرة بمفتاح ملف البيانات (لا النسخ ذات كلمة السر الخاصة)
function backupUsers(db) {
  if (db.get("SELECT 1 x FROM settings WHERE key='backup_key' AND value IS NOT NULL")) return null;
  try { return JSON.parse(db.get("SELECT value FROM settings WHERE key='login_users'")?.value ?? 'null'); } catch { return null; }
}

// هل النسخة من هذه الحاسبة؟ المجلد الخارجي قد تشترك فيه حاسبات: لا تُشفَّر نسخ غيرها ولا تُحذف. عند الشك: ليست لنا
function ownBackups(db) {
  const salts = db.all("SELECT value FROM settings WHERE key IN ('db_key','backup_key')").map(r => String(r.value).split('$')[0]);
  const first = d => JSON.stringify(d.get('SELECT ts, entity, entity_id, action, after FROM audit_log ORDER BY id LIMIT 1') || null), mine = first(db);
  return file => {
    try {
      if (file.endsWith('.enc')) return salts.includes(fileSalt(file));
      const d = openDb(file); try { return mine !== 'null' && first(d) === mine; } finally { d.close(); }
    } catch { return false; }
  };
}

// kind: manual | monthly | exit | pre-migrate | pre-restore
// عند تفعيل التشفير لا يُكتب النص المكشوف في مجلد الوجهة إطلاقاً (مؤقت بجوار القاعدة ثم يُحذف)
function createBackup(db, dir, kind, { plain = false, own = null } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  let file = path.join(dir, `hr-${kind}-${stamp()}.db`);
  const stored = plain ? null : backupKey(db);
  if (stored) {
    const tmp = `${db.file}.backup-tmp`;
    file += '.enc';
    try {
      db.vacuumInto(tmp);
      encryptFile(tmp, `${file}.tmp`, { stored, users: backupUsers(db) });
      renameRetry(`${file}.tmp`, file);
    } finally { fs.rmSync(tmp, { force: true }); fs.rmSync(`${file}.tmp`, { force: true }); }
  } else {
    // نسخة لم تكتمل (قرص ممتلئ) لا تبقى باسم نسخة صالحة
    try { db.vacuumInto(file); } catch (e) { fs.rmSync(file, { force: true }); fs.rmSync(`${file}-journal`, { force: true }); throw e; }
  }
  prune(dir, kind, own);
  return file;
}

function prune(dir, kind, own) {
  const keep = kind in KEEP_BY_KIND ? KEEP_BY_KIND[kind] : KEEP;
  if (keep == null) return;
  const files = fs.readdirSync(dir).filter(f => f.startsWith(`hr-${kind}-`) && /\.db(\.enc)?$/.test(f) && (!own || own(path.join(dir, f)))).sort();
  for (const f of files.slice(0, Math.max(0, files.length - keep))) fs.unlinkSync(path.join(dir, f));
}

function listBackups(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => /^hr-.*\.db(\.enc)?$/.test(f)).sort().reverse().map(f => {
    const st = fs.statSync(path.join(dir, f));
    return { name: f, kind: (/^hr-(.+)-\d{8}-\d{9}\.db(?:\.enc)?$/.exec(f) || [])[1] || 'other', size: st.size, encrypted: f.endsWith('.enc'), mtime: st.mtime.toISOString() };
  });
}

// يتحقق أن الملف قاعدة SQLite سليمة من برنامجنا
function validateBackupFile(file) {
  const db = openDb(file);
  try {
    const ic = db.get('PRAGMA integrity_check');
    if (Object.values(ic)[0] !== 'ok') throw new Error('فحص السلامة فشل');
    const fk = db.all('PRAGMA foreign_key_check');
    if (fk.length) throw new Error('فحص الروابط بين الجداول فشل');
    const have = new Set(db.all("SELECT name FROM sqlite_master WHERE type='table'").map(r => r.name));
    const need = ['settings', 'audit_log', 'tracks', 'ladders', 'ladder_rows', 'specialties', 'employees', 'employee_groups'];
    if (db.userVersion() < 1 || need.some(t => !have.has(t))) throw new Error('الملف ليس نسخة احتياطية لهذا البرنامج');
    return { userVersion: db.userVersion() };
  } finally { db.close(); }
}

// Windows: مضاد الفيروسات أو الفهرسة قد يمسك الملف لحظة فيفشل rename مؤقتاً
function renameRetry(from, to) {
  for (let i = 0; ; i++) {
    try { return fs.renameSync(from, to); }
    catch (e) {
      if (i >= 9 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50 * (i + 1));
    }
  }
}

// استبدال ذري: نسخ إلى ملف مؤقت بجوار الهدف ثم rename
function replaceFileAtomic(src, dest) {
  const tmp = dest + '.restore-tmp';
  try { fs.copyFileSync(src, tmp); renameRetry(tmp, dest); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
  for (const ext of ['-wal', '-shm', '-journal']) { try { fs.unlinkSync(dest + ext); } catch { /* none */ } }
}

const PRIVACY_WARNING_ENC = 'تنبيه: النسخ الجديدة مشفَّرة. ملفات التصدير والنسخ التي أُنشئت قبل التفعيل غير مشفَّرة: احفظها في مكان آمن ولا ترسلها عبر الإنترنت.';
const PRIVACY_WARNING = 'تنبيه: النسخ الاحتياطية وملفات التصدير تحوي بيانات شخصية للموظفين وغير مشفَّرة. احفظها في مكان آمن ولا ترسلها عبر الإنترنت.';

// نسخ قديمة غير مشفّرة: تُشفَّر، ولا يُحذف المكشوف قبل التحقق أن المشفّر يُفك إليه. ما لم يتسع له الوقت يكمل في الدخول التالي
function encryptOldBackups(dirs, key, { budget = 20000, match = /^hr-.*\.db$/, own = null } = {}) {
  const end = Date.now() + budget; let done = 0, left = 0;
  for (const dir of dirs) {
    let names = []; try { names = fs.readdirSync(dir).filter(f => match.test(f)); } catch { continue; } // قرص خارجي غير موصول
    for (const name of names) {
      if (Date.now() > end) { left++; continue; }
      const file = path.join(dir, name), tmp = `${file}.enc.tmp`;
      if (own && !own(file)) continue;
      try {
        const st = fs.statSync(file), mark = encryptFile(file, tmp, key);
        if (decryptFile(tmp, null, key) !== mark) throw new Error('verify');
        fs.utimesSync(tmp, st.atime, st.mtime); renameRetry(tmp, `${file}.enc`); fs.rmSync(file); done++;
      } catch { left++; fs.rmSync(tmp, { force: true }); }
    }
  }
  return { done, left };
}
module.exports = { ownBackups, encryptOldBackups, backupUsers, renameRetry, createBackup, listBackups, validateBackupFile, replaceFileAtomic, backupKey, PRIVACY_WARNING, PRIVACY_WARNING_ENC, KEEP };
