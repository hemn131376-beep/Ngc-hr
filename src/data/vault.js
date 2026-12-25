'use strict';
// تشفير القاعدة عند الإغلاق (اختياري): hr.db.enc على القرص، ويُفك إلى hr.db أثناء التشغيل فقط.
// بعد انقطاع مفاجئ يبقى hr.db (وهو الأحدث)، فيُستعمل بعد التحقق من كلمة السر ثم يُشفَّر عند الإغلاق.
const fs = require('node:fs');
const { decryptFile, encryptFile, fileUsers } = require('./crypt');
const { validateBackupFile, renameRetry } = require('./backup');

function createVault(dbPath) {
  const file = dbPath + '.enc';
  const exists = () => fs.existsSync(file);
  const removePlain = () => { for (const x of ['', '-journal', '-wal', '-shm']) fs.rmSync(dbPath + x, { force: true }); };

  // يكتب الملف المشفّر ذرياً، ولا يحلّ محل القديم قبل التأكد أنه يُفك إلى البيانات نفسها
  function write(source, stored, users) {
    const tmp = file + '.tmp';
    try {
      const mark = encryptFile(source, tmp, { stored, users });
      if (decryptFile(tmp, null, { stored }) !== mark) throw new Error('فشل التحقق من الملف المشفّر');
      renameRetry(tmp, file);
    } finally { fs.rmSync(tmp, { force: true }); }
  }
  // يعيد اسم الملف المعزول إن كان المتبقي بعد الانقطاع تالفاً، وإلا null
  // key: { password } أو { stored }
  function unseal(key) {
    const tmp = dbPath + '.open-tmp';
    let damaged = null;
    if (fs.existsSync(dbPath)) {
      decryptFile(file, null, key); // كلمة السر أولاً
      try { validateBackupFile(dbPath); return null; }
      catch { damaged = `${dbPath}.damaged-${Date.now()}`; renameRetry(dbPath, damaged); removePlain(); }
    }
    decryptFile(file, tmp, key);
    renameRetry(tmp, dbPath);
    return damaged;
  }
  const seal = (stored, users) => { write(dbPath, stored, users); removePlain(); };
  // 'users' | 'old' (كلمة سر واحدة) | 'bad' (رأس الملف تالف)
  function state() {
    if (users()) return 'users';
    const fd = fs.openSync(file, 'r'), b = Buffer.alloc(6); try { fs.readSync(fd, b, 0, 6, 0); } finally { fs.closeSync(fd); }
    return b.toString() === 'HRENC1' ? 'old' : 'bad';
  }
  const users = () => (exists() ? fileUsers(file) : null);
  const remove = () => fs.rmSync(file, { force: true });
  return { exists, users, state, file, write, unseal, seal, remove };
}
module.exports = { createVault };
