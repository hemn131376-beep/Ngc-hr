'use strict';
// نسخة شهرية تلقائية في مجلد يختاره المستخدم خارج مجلدات النظام؛ لا تُحذف تلقائياً
const fs = require('node:fs');
const path = require('node:path');
const { createBackup, ownBackups } = require('./backup');
const { logAudit } = require('./audit');
const { forbiddenBackupDir } = require('../domain/syspath');
const { todayISO } = require('../domain/dates');

const NAME = /^hr-monthly-(\d{4})(\d{2})\d{2}-\d{9}\.db(\.enc)?$/;

function createMonthlyBackup({ getDb, UserError, dataDir }) {
  const getDir = () => getDb().get("SELECT value FROM settings WHERE key='ext_backup_dir'")?.value || null;
  const isDir = d => { try { return fs.statSync(d).isDirectory(); } catch { return false; } };
  const files = (d, own) => fs.readdirSync(d).filter(f => NAME.test(f) && own(path.join(d, f)));
  let lastError = null;

  // لا ترمي خطأً: فشلها لا يمنع تشغيل البرنامج أو إغلاقه، ويظهر كتنبيه
  function runMonthlyBackup() {
    const dir = getDir();
    if (!dir) return false;
    try {
      if (!isDir(dir)) throw new Error('المجلد غير متاح');
      // نسخة يومية (آخر 30 يوماً): تُجدَّد خلال اليوم كي تشمل آخر العمل
      const day = todayISO().replace(/-/g, ''), prefix = `hr-daily-${day}`;
      const own = ownBackups(getDb()); // المجلد قد تشترك فيه حاسبة أخرى
      const older = fs.readdirSync(dir).filter(f => f.startsWith(prefix) && own(path.join(dir, f)));
      const fresh = path.basename(createBackup(getDb(), dir, 'daily', { own }));
      for (const f of older) if (f !== fresh) fs.rmSync(path.join(dir, f), { force: true });
      if (!older.length) logAudit(getDb(), { entity: 'backup', entity_id: fresh, action: 'backup-daily' });
      const month = todayISO().slice(0, 7).replace('-', '');
      if (files(dir, own).some(f => f.startsWith(`hr-monthly-${month}`))) { lastError = null; return false; }
      const file = createBackup(getDb(), dir, 'monthly');
      logAudit(getDb(), { entity: 'backup', entity_id: path.basename(file), action: 'backup-monthly' });
      lastError = null;
      return true;
    } catch (e) { lastError = e.message; return false; }
  }

  function setExternalBackupDir(dir) {
    if (typeof dir !== 'string' || !path.isAbsolute(dir) || !isDir(dir)) throw new UserError('المجلد غير صالح');
    const bad = forbiddenBackupDir(fs.realpathSync(dir), { dataDir: fs.realpathSync(dataDir) });
    if (bad) throw new UserError(bad);
    const db = getDb(), before = getDir();
    db.tx(() => {
      db.run("INSERT INTO settings(key,value) VALUES('ext_backup_dir',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", dir);
      logAudit(db, { entity: 'settings', entity_id: 'ext_backup_dir', action: 'update', before: { dir: before }, after: { dir } });
    });
    runMonthlyBackup();
    if (lastError) throw new UserError('حُدِّد المجلد لكن تعذّرت كتابة النسخة فيه: ' + lastError);
    return true;
  }

  function getExternalBackup() {
    const dir = getDir();
    if (!dir) return { dir: null, last: null, problem: 'لم يُحدَّد مجلد النسخ الخارجي' };
    let last = null;
    try { const f = fs.readdirSync(dir).filter(x => /^hr-(daily|monthly)-\d{8}-\d{9}\.db(\.enc)?$/.test(x)).sort((a, b) => a.replace(/^hr-[a-z]+-/, '').localeCompare(b.replace(/^hr-[a-z]+-/, ''))).at(-1); if (f) last = fs.statSync(path.join(dir, f)).mtime.toISOString(); }
    catch { return { dir, last, problem: 'مجلد النسخ الخارجي غير متاح' }; }
    return { dir, last, problem: lastError ? 'تعذّر النسخ الخارجي: ' + lastError : null };
  }

  return { runMonthlyBackup, setExternalBackupDir, getExternalBackup };
}
module.exports = { createMonthlyBackup };
