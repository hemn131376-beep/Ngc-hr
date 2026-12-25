'use strict';
// صور الموظفين: ميزة اختيارية معطّلة افتراضياً. التعطيل يخفي ولا يحذف.
const crypto = require('node:crypto');
const P = require('../domain/photo');
const { logAudit, nowTs } = require('./audit');

function createPhotos({ getDb, UserError }) {
  const fail = m => { throw new UserError(m); };
  const enabled = () => getDb().get("SELECT value FROM settings WHERE key='photos_enabled'")?.value === '1';
  const check = id => {
    if (!enabled()) fail('صور الموظفين غير مفعّلة في الإعدادات');
    if (!Number.isInteger(id) || !getDb().get('SELECT 1 x FROM employees WHERE id=?', id)) fail('الموظف غير موجود');
  };
  // ما يُكتب في التدقيق: الحجم والبصمة فقط، لا بيانات الصورة
  const meta = data => ({ size: data.length, sha256: crypto.createHash('sha256').update(data).digest('hex') });
  const row = id => getDb().get('SELECT data FROM employee_photos WHERE employee_id=?', id);

  function setPhotosEnabled(on) {
    if (typeof on !== 'boolean') fail('قيمة غير صالحة');
    const db = getDb();
    return db.tx(() => {
      const before = enabled();
      db.run("INSERT INTO settings(key,value) VALUES('photos_enabled',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", on ? '1' : '0');
      logAudit(db, { entity: 'settings', entity_id: 'photos_enabled', action: 'update', before: { enabled: before }, after: { enabled: on } });
      return true;
    });
  }
  function getEmployeePhoto(id) {
    check(id);
    const r = row(id);
    return r ? 'data:image/jpeg;base64,' + Buffer.from(r.data).toString('base64') : null;
  }
  // يستقبل الناتج المعالج من العملية الرئيسية فقط
  function saveEmployeePhoto(id, data) {
    check(id);
    if (!Buffer.isBuffer(data) || P.sniff(data) !== 'jpeg' || data.length > P.MAX_OUTPUT) fail('صورة غير صالحة');
    const db = getDb();
    return db.tx(() => {
      const old = row(id);
      db.run('INSERT INTO employee_photos(employee_id,data,updated_at) VALUES (?,?,?) ON CONFLICT(employee_id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at', id, data, nowTs());
      logAudit(db, { entity: 'employee', entity_id: id, action: old ? 'photo-change' : 'photo-add', before: old ? meta(old.data) : null, after: meta(data) });
      return true;
    });
  }
  function deleteEmployeePhoto(id) {
    check(id);
    const db = getDb();
    return db.tx(() => {
      const old = row(id);
      if (!old) fail('لا توجد صورة لهذا الموظف');
      db.run('DELETE FROM employee_photos WHERE employee_id=?', id);
      logAudit(db, { entity: 'employee', entity_id: id, action: 'photo-delete', before: meta(old.data) });
      return true;
    });
  }
  return { getPhotosEnabled: enabled, setPhotosEnabled, getEmployeePhoto, saveEmployeePhoto, deleteEmployeePhoto };
}
module.exports = { createPhotos };
