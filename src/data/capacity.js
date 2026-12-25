'use strict';
// هل صار البرنامج يفوق قدرة هذه الحاسبة؟ من قياس فعلي: زمن العمليات، ومساحة القرص، والذاكرة. لا يعتمد على عدد الموظفين
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SLOW_MS = 5000, MB = 1024 * 1024;
const NAMES = { getHome: 'فتح الرئيسية', buildForm: 'عرض استمارة الدوام', formHtml: 'تجهيز استمارة الدوام', exportFormDocx: 'حفظ استمارة Word', listEmployees: 'عرض الموظفين', getDirectory: 'فتح دليل الموظفين', saveEmployee: 'حفظ موظف', assignWajba: 'تغيير الوجبة', setWajbaDates: 'تغيير دوران الوجبات', backupNow: 'النسخ الاحتياطي', restoreBackup: 'الاستعادة', setDbPassword: 'تشفير البيانات', getAlerts: 'حساب التنبيهات', promotionReport: 'حساب الترقيات', auditView: 'فتح سجل الحركات', print: 'إنشاء PDF' };
const SYSTEM = { total: () => os.totalmem(), free: () => os.freemem(), disk: dir => { const s = fs.statfsSync(dir); return s.bavail * s.bsize; } };
const size = f => { try { return fs.statSync(f).size; } catch { return 0; } };
const show = mb => (mb >= 1024 ? `${(mb / 1024).toFixed(1)}GB` : `${Math.round(mb)}MB`);

function createCapacity({ dbPath, backupDir, getDb, system = SYSTEM, startProblem = null }) {
  const slow = new Map(); // أبطأ زمن لكل عملية في هذه الجلسة
  let accepted = 0;
  const noteTime = (name, ms) => { if (ms >= SLOW_MS && NAMES[name] && ms > (slow.get(name) || 0)) slow.set(name, ms); };

  function getCapacity() {
    const dbMB = (size(dbPath) + size(dbPath + '.enc')) / MB, ram = system.total() / MB, ramFree = system.free() / MB;
    let disk = null; try { disk = system.disk(path.dirname(dbPath)) / MB; } catch { /* قرص شبكة لا يدعم القياس */ }
    let backupsMB = 0; try { for (const f of fs.readdirSync(backupDir)) backupsMB += size(path.join(backupDir, f)) / MB; } catch { /* لا نسخ بعد */ }
    const messages = [];
    const need = Math.max(200, dbMB * 3); // نسخة احتياطية + ملف مؤقت + هامش
    if (disk != null && disk < need) messages.push({ level: 'over', text: `المساحة الفارغة على القرص ${show(disk)} فقط، والبرنامج يحتاج ${show(need)} على الأقل للحفظ والنسخ الاحتياطي. أفرغ مساحة الآن.${backupsMB > 50 ? ` النسخ القديمة وحدها ${show(backupsMB)}.` : ''}` });
    const worst = [...slow].sort((a, b) => b[1] - a[1]);
    if (worst.length) messages.push({ level: 'over', text: `البرنامج أصبح يفوق قدرة هذه الحاسبة: ${worst.slice(0, 3).map(([k, ms]) => `«${NAMES[k]}» استغرق ${Math.round(ms / 1000)} ثانية`).join('، ')}. اعرض وحدة أو وجبة واحدة بدل الكل، وأغلق البرامج الأخرى، أو انقل البرنامج إلى حاسبة أقوى.` });
    if (ramFree < 300) messages.push({ level: 'warn', text: `الذاكرة المتاحة ${show(ramFree)} من ${show(ram)}. أغلق البرامج الأخرى قبل إنشاء ملفات كبيرة.` });
    if (startProblem) messages.push({ level: 'over', text: startProblem });
    return { employees: Number(getDb().get('SELECT COUNT(*) n FROM employees WHERE is_hidden=0').n), dbMB: Math.round(dbMB * 10) / 10, backupsMB: Math.round(backupsMB), diskFreeMB: disk == null ? null : Math.round(disk), ramMB: Math.round(ram), ramFreeMB: Math.round(ramFree), messages };
  }
  // قبل طباعة كبيرة: null = تكفي الذاكرة، وإلا نص السؤال. الموافقة تسري على ما هو بحجمها أو أصغر
  function printWarning(needMB) {
    const free = system.free() / MB;
    if (needMB <= Math.max(free, accepted)) return null;
    return `هذا الملف يحتاج نحو ${show(needMB)} من الذاكرة، والمتاح الآن ${show(free)}. قد يفوق قدرة هذه الحاسبة فيتأخر كثيراً أو يفشل، وبياناتك لن تتأثر.\n\nالأفضل: أغلق البرامج الأخرى، أو اختر وحدة أو وجبة واحدة.`;
  }
  return { noteTime, getCapacity, printWarning, acceptPrint: mb => { accepted = Math.max(accepted, mb); } };
}
module.exports = { createCapacity, SLOW_MS };
