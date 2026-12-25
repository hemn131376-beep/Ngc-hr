'use strict';
// مرفقات الموظف: ميزة اختيارية معطّلة افتراضياً. تُحفظ داخل القاعدة كي تدخل النسخ الاحتياطية، ولا تدخل تصدير JSON
const crypto = require('node:crypto');
const { cleanSpaces } = require('../domain/arabic');
const { logAudit, nowTs } = require('./audit');

const MAX_SIZE = 5 * 1024 * 1024, MAX_PER_EMPLOYEE = 20;
// النوع يُعرف من محتوى الملف لا من اسمه
function sniffType(data, fileName) {
  const head = data.subarray(0, 8).toString('latin1');
  if (head.startsWith('%PDF-')) return 'pdf';
  if (head === '\x89PNG\r\n\x1a\n') return 'png';
  if (head.startsWith('\xff\xd8\xff')) return 'jpg';
  if (head.startsWith('PK\x03\x04') && /\.docx$/i.test(fileName) && data.includes('word/document.xml')) return 'docx';
  return null;
}

function createAttachments({ getDb, UserError }) {
  const fail = m => { throw new UserError(m); };
  const enabled = () => getDb().get("SELECT value FROM settings WHERE key='attachments_enabled'")?.value === '1';
  const need = () => { if (!enabled()) fail('المرفقات غير مفعّلة في الإعدادات'); };
  const employee = id => (Number.isInteger(id) && getDb().get('SELECT 1 x FROM employees WHERE id=?', id)) || fail('الموظف غير موجود');
  const meta = a => ({ employee_id: a.employee_id, name: a.title, size: a.size, sha256: a.sha256 });

  function setAttachmentsEnabled(on) {
    if (typeof on !== 'boolean') fail('قيمة غير صالحة');
    const db = getDb();
    return db.tx(() => {
      const before = enabled();
      db.run("INSERT INTO settings(key,value) VALUES('attachments_enabled',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", on ? '1' : '0');
      logAudit(db, { entity: 'settings', entity_id: 'attachments_enabled', action: 'update', before: { enabled: before }, after: { enabled: on } });
      return true;
    });
  }
  function listAttachments(employeeId) {
    need(); employee(employeeId);
    return getDb().all('SELECT id, title, ext, size, created_at FROM employee_attachments WHERE employee_id=? ORDER BY id DESC', employeeId);
  }
  // تستدعيها العملية الرئيسية فقط بعد حوار اختيار الملف
  function addAttachment(employeeId, fileName, data) {
    need(); employee(employeeId);
    if (!Buffer.isBuffer(data) || !data.length) fail('الملف فارغ');
    if (data.length > MAX_SIZE) fail('حجم الملف أكبر من 5MB');
    const ext = sniffType(data, String(fileName)) || fail('الأنواع المقبولة: PDF وJPG وPNG وWord (docx)');
    if (ext === 'pdf' && !data.includes('%%EOF')) fail('ملف PDF تالف أو غير مكتمل');
    const title = cleanSpaces(String(fileName).replace(/\.[^.]+$/, '')).slice(0, 80) || 'مرفق';
    const db = getDb();
    return db.tx(() => {
      if (db.get('SELECT COUNT(*) n FROM employee_attachments WHERE employee_id=?', employeeId).n >= MAX_PER_EMPLOYEE) fail(`الحد الأقصى ${MAX_PER_EMPLOYEE} مرفقاً للموظف`);
      const row = { employee_id: employeeId, title, size: data.length, sha256: crypto.createHash('sha256').update(data).digest('hex') };
      const same = db.get('SELECT title FROM employee_attachments WHERE employee_id=? AND sha256=?', employeeId, row.sha256);
      if (same) fail(`هذا الملف مرفق مسبقاً باسم: ${same.title}`);
      const id = db.run('INSERT INTO employee_attachments(employee_id,title,ext,size,sha256,data,created_at) VALUES (?,?,?,?,?,?,?)', employeeId, title, ext, data.length, row.sha256, data, nowTs()).lastId;
      logAudit(db, { entity: 'attachment', entity_id: id, action: 'create', after: meta(row) });
      return id;
    });
  }
  function getAttachmentFile(id) {
    need();
    const a = getDb().get('SELECT * FROM employee_attachments WHERE id=?', id) || fail('المرفق غير موجود');
    return { fileName: `${/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(a.title.trim()) ? '_' : ''}${a.title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')}.${a.ext}`, ext: a.ext, data: Buffer.from(a.data) };
  }
  function deleteAttachment(id) {
    need();
    const db = getDb();
    return db.tx(() => {
      const a = db.get('SELECT employee_id, title, size, sha256 FROM employee_attachments WHERE id=?', id) || fail('المرفق غير موجود');
      db.run('DELETE FROM employee_attachments WHERE id=?', id);
      logAudit(db, { entity: 'attachment', entity_id: id, action: 'delete', before: meta(a) });
      return true;
    });
  }
  return { getAttachmentsEnabled: enabled, setAttachmentsEnabled, listAttachments, addAttachment, getAttachmentFile, deleteAttachment };
}
module.exports = { createAttachments, sniffType, MAX_SIZE };
