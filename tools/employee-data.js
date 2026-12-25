'use strict';
// يجهّز نسخة من بيانات البرنامج على هذا الجهاز لتوضع داخل ملف التثبيت. يقرأ الأصل فقط ولا يغيّره.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { latestVersion } = require('../src/data/migrations');

// ملف موضوع يدوياً في data-to-include له الأولوية، ثم بيانات البرنامج المثبّت أو المحمول (الأحدث)
function findData(root, env = process.env) {
  const time = f => fs.statSync(f).mtimeMs, newest = l => l.sort((a, b) => time(b) - time(a))[0] || null;
  const manual = path.join(root, 'data-to-include');
  if (fs.existsSync(manual)) {
    const file = newest(fs.readdirSync(manual).filter(f => /\.(db|enc)$/i.test(f)).map(f => path.join(manual, f)));
    if (file) return file;
  }
  const dirs = [root, path.join(root, 'release')].map(d => path.join(d, 'hr-data'));
  if (env.APPDATA) for (const n of ['hr-manager', 'إدارة الموظفين']) dirs.push(path.join(env.APPDATA, n, 'data'));
  const found = [];
  for (const d of dirs) {
    const plain = path.join(d, 'hr.db'), enc = plain + '.enc';
    if (fs.existsSync(plain) && fs.existsSync(enc)) throw new Error('Close the HR program first (its data file is open), then run again.');
    for (const f of [plain, enc]) if (fs.existsSync(f)) found.push(f);
  }
  return newest(found);
}

// بحث أوسع حين لا توجد البيانات في مكانها المعتاد: حسابات المستخدمين الأخرى، النسخة المحمولة، وملفات النسخ الاحتياطي
const SKIP = /^(node_modules|windows|program files.*|programdata|\$.*|system volume information|appdata|recovery|perflogs|\.git)$/i;
const BACKUP = /^hr-(manual|exit|daily|monthly|pre-migrate|pre-restore)-.*\.db(\.enc)?$/i;
function searchData(roots, usersDir) {
  const found = new Set();
  const list = d => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } }; // مجلد بلا صلاحية
  const walk = (dir, depth) => {
    const files = list(dir), backups = [];
    for (const e of files) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth > 0 && !SKIP.test(e.name)) walk(p, depth - 1); }
      else if (e.isFile() && /^hr\.db(\.enc)?$/i.test(e.name)) found.add(p);
      else if (e.isFile() && BACKUP.test(e.name)) backups.push(p);
    }
    if (backups.length) found.add(backups.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0]); // أحدث نسخة في كل مجلد
  };
  if (usersDir) for (const u of list(usersDir)) for (const n of ['hr-manager', 'إدارة الموظفين']) walk(path.join(usersDir, u.name, 'AppData', 'Roaming', n), 2);
  for (const r of roots) walk(r, 6);
  return [...found].map(file => ({ file, mtime: fs.statSync(file).mtime, ...describe(file) })).filter(x => x.encrypted || x.employees > 0).sort((a, b) => b.mtime - a.mtime);
}
function describe(file) {
  if (/\.enc$/i.test(file)) return { encrypted: true };
  let db;
  try { db = new DatabaseSync(file, { readOnly: true }); return { employees: Number(db.prepare('SELECT COUNT(*) n FROM employees WHERE is_hidden=0').get().n) }; }
  catch { return { employees: 0 }; } finally { try { db.close(); } catch { /* لم يُفتح */ } }
}

const isUsersFile = f => { const fd = fs.openSync(f, 'r'), b = Buffer.alloc(6); try { fs.readSync(fd, b, 0, 6, 0); } finally { fs.closeSync(fd); } return b.toString() === 'HRENC2'; };
function prepareData(source, destDir) {
  fs.rmSync(destDir, { recursive: true, force: true }); fs.mkdirSync(destDir, { recursive: true });
  if (/\.enc$/i.test(source)) { // مشفّر بكلمة سر: يبقى مشفّراً وتُطلب عند أول تشغيل
    if (fs.readFileSync(source).subarray(0, 6).toString() !== 'HRENC1' && !isUsersFile(source)) throw new Error('Not a data file of this program: ' + source);
    fs.copyFileSync(source, path.join(destDir, 'hr.db.enc'));
    return { encrypted: true };
  }
  const dest = path.join(destDir, 'hr.db');
  const from = new DatabaseSync(source);
  try { from.exec('PRAGMA busy_timeout=5000'); from.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`); } finally { from.close(); }
  const db = new DatabaseSync(dest);
  try {
    if (Object.values(db.prepare('PRAGMA integrity_check').get())[0] !== 'ok') throw new Error('The data file is damaged: ' + source);
    const version = Number(db.prepare('PRAGMA user_version').get().user_version);
    if (version < 1 || !db.prepare("SELECT 1 FROM sqlite_master WHERE name='employees'").get()) throw new Error('Not a data file of this program: ' + source);
    if (version > latestVersion()) throw new Error('The data file is newer than this program.');
    // خاص بهذا الجهاز: مجلد النسخ الخارجي وعدّاد محاولات الرمز. رمز PIN يبقى كما هو
    db.exec("DELETE FROM settings WHERE key IN ('ext_backup_dir','pin_fail','pin_block_until')");
    const employees = Number(db.prepare('SELECT COUNT(*) n FROM employees WHERE is_hidden=0').get().n);
    if (!employees) throw new Error('No employees were found in: ' + source);
    return { employees, pin: !!db.prepare("SELECT 1 FROM settings WHERE key='pin'").get() };
  } finally { db.close(); }
}
module.exports = { findData, searchData, prepareData };
