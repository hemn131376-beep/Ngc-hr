'use strict';
// أخطاء النظام (القرص، الذاكرة، الصلاحيات) برسالة عربية تقول ما حدث وما العمل. null = ليس خطأ نظام معروفاً
const RULES = [
  [/disk is full|SQLITE_FULL|ENOSPC|no space left/i, 'القرص ممتلئ: لم تكتمل هذه العملية، وبياناتك السابقة سليمة. أفرغ مساحة على القرص ثم أعد المحاولة.'],
  [/out of memory|ENOMEM|allocation failed|Invalid string length|ERR_STRING_TOO_LONG|ERR_FS_FILE_TOO_LARGE|SQLITE_NOMEM|Cannot create a (string|Buffer) longer/i, 'هذه العملية تفوق قدرة ذاكرة هذه الحاسبة. أغلق البرامج الأخرى، أو اختر وحدة أو وجبة واحدة بدل الكل.'],
  [/SQLITE_IOERR|disk I\/O error|\bEIO\b/i, 'تعذّرت القراءة من القرص أو الكتابة عليه. تأكد من سلامة القرص وخذ نسخة احتياطية على قرص آخر.'],
  [/readonly database|SQLITE_READONLY|EROFS/i, 'ملف البيانات للقراءة فقط: لم يُحفظ التغيير. تأكد من صلاحيات مجلد البرنامج.'],
  [/database is locked|SQLITE_BUSY/i, 'ملف البيانات مشغول ببرنامج آخر. انتظر قليلاً ثم أعد المحاولة.'],
  [/\bENOENT\b/, 'الملف أو المجلد غير موجود: ربما نُقل أو حُذف أو فُصل القرص. اختره من جديد.'],
  [/malformed|SQLITE_CORRUPT|not a database/i, 'ملف البيانات تالف. لا تحذف شيئاً، واستعد آخر نسخة احتياطية من الإعدادات.']
];
function systemMessage(e) {
  if (!e || e.name === 'UserError') return null;
  const text = [e.code, e.errstr, e.message].filter(Boolean).join(' ');
  return (RULES.find(([re]) => re.test(text)) || [])[1] || null;
}
module.exports = { systemMessage };
