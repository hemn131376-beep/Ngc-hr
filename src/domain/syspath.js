'use strict';
// «مجلد النظام»: لا يُقبل النسخ الخارجي داخل Windows وProgram Files وProgramData ولا داخل مجلد بيانات البرنامج
const path = require('node:path');

function isInside(p, parent, win) {
  const lib = win ? path.win32 : path.posix;
  const norm = x => { const r = lib.resolve(x); return win ? r.toLowerCase() : r; };
  const rel = lib.relative(norm(parent), norm(p));
  return rel === '' || (!rel.startsWith('..') && !lib.isAbsolute(rel));
}

function forbiddenBackupDir(dir, { dataDir, env = process.env, platform = process.platform }) {
  const win = platform === 'win32';
  const drive = env.SystemDrive || 'C:';
  const system = win
    ? [env.SystemRoot || `${drive}\\Windows`, env.ProgramFiles || `${drive}\\Program Files`, env['ProgramFiles(x86)'] || `${drive}\\Program Files (x86)`, env.ProgramData || `${drive}\\ProgramData`]
    : ['/bin', '/boot', '/dev', '/etc', '/proc', '/sys', '/usr', '/sbin', '/lib'];
  if (system.some(s => isInside(dir, s, win))) return 'لا يمكن الحفظ داخل مجلدات النظام: اختر مجلداً آخر';
  if (isInside(dir, dataDir, win)) return 'اختر مجلداً خارج مجلد بيانات البرنامج';
  return null;
}

module.exports = { forbiddenBackupDir };
