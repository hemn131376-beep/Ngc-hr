'use strict';
// بيانات مضمّنة في ملف التثبيت (seed/initial، يضعها البناء عند الطلب): تُنسخ عند أول تشغيل فقط، ولا تحلّ أبداً محل بيانات موجودة
const fs = require('node:fs');
const path = require('node:path');
const { renameRetry } = require('./backup');

function installInitialData(initialDir, dbPath) {
  if (!initialDir || [dbPath, dbPath + '.enc'].some(f => fs.existsSync(f))) return false;
  const ext = ['', '.enc'].find(x => fs.existsSync(path.join(initialDir, 'hr.db' + x)));
  if (ext === undefined) return false;
  const tmp = dbPath + '.open-tmp';
  try { fs.writeFileSync(tmp, fs.readFileSync(path.join(initialDir, 'hr.db' + ext)), { flush: true }); renameRetry(tmp, dbPath + ext); }
  finally { fs.rmSync(tmp, { force: true }); }
  return true;
}
module.exports = { installInitialData };
