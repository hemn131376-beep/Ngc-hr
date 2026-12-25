'use strict';
// تشفير اختياري للنسخ الاحتياطية: AES-256-GCM + مفتاح من scrypt (القرار 36)
const crypto = require('node:crypto');
const MAGIC = Buffer.from('HRENC1');
const P = { N: 16384, r: 8, p: 1 };
const key = (pw, salt) => crypto.scryptSync(String(pw), salt, 32, P);

function encryptBuffer(buf, pw) {
  if (!pw || String(pw).length < 6) throw Object.assign(new Error('كلمة سر النسخة يجب ألا تقل عن 6 أحرف'), { name: 'UserError' });
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(pw, salt), iv);
  const enc = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), enc]);
}
function decryptBuffer(buf, pw) {
  const fail = m => Object.assign(new Error(m), { name: 'UserError' });
  if (buf.length < MAGIC.length + 44 || !buf.subarray(0, MAGIC.length).equals(MAGIC)) throw fail('الملف ليس نسخة مشفّرة صالحة');
  if (!pw) throw fail('هذه النسخة مشفّرة: أدخل كلمة السر');
  const o = MAGIC.length, salt = buf.subarray(o, o + 16), iv = buf.subarray(o + 16, o + 28), tag = buf.subarray(o + 28, o + 44);
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key(pw, salt), iv); d.setAuthTag(tag);
    return Buffer.concat([d.update(buf.subarray(o + 44)), d.final()]);
  } catch { throw fail('كلمة السر غير صحيحة أو الملف تالف'); }
}
// مفتاح النسخ التلقائية: يُشتق مرة ويُخزَّن (ملح$مفتاح). صيغة الملف هي نفسها فتُفك بكلمة السر
function deriveStored(pw) {
  if (!pw || String(pw).length < 6) throw Object.assign(new Error('كلمة سر النسخة يجب ألا تقل عن 6 أحرف'), { name: 'UserError' });
  const salt = crypto.randomBytes(16);
  return `${salt.toString('base64')}$${key(pw, salt).toString('base64')}`;
}
const parseStored = s => s.split('$').map(x => Buffer.from(x, 'base64'));
function encryptWithStored(buf, stored) {
  const [salt, k] = parseStored(stored), iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', k, iv);
  const enc = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), enc]);
}
function decryptWithStored(buf, stored) {
  const [, k] = parseStored(stored), o = MAGIC.length;
  const d = crypto.createDecipheriv('aes-256-gcm', k, buf.subarray(o + 16, o + 28));
  d.setAuthTag(buf.subarray(o + 28, o + 44));
  return Buffer.concat([d.update(buf.subarray(o + 44)), d.final()]);
}
const matchesStored = (pw, stored) => { const [salt, k] = parseStored(stored); return crypto.timingSafeEqual(key(pw || '', salt), k); };

// ---------- ملفات: تُقرأ وتُكتب على دفعات، فلا تعتمد الذاكرة على حجم البيانات. الصيغة نفسها ----------
const fs = require('node:fs');
const BLOCK = 4 * 1024 * 1024, HEAD = MAGIC.length + 44;
function pump(fd, from, each) {
  const block = Buffer.allocUnsafe(BLOCK);
  for (let at = from, n; (n = fs.readSync(fd, block, 0, BLOCK, at)) > 0; at += n) each(block.subarray(0, n));
}
const writeAll = (fd, buf, at) => { for (let off = 0; off < buf.length;) off += fs.writeSync(fd, buf, off, buf.length - off, at == null ? null : at + off); };
// ملف له مستخدمون: HRENC2 + طول + قائمة المستخدمين (المفتاح مغلّف لكل منهم) ثم الصيغة نفسها
const MAGIC2 = Buffer.from('HRENC2'), MAX_USERS = 1024 * 1024;
const wrapKey = (data, password) => encryptBuffer(Buffer.from(JSON.stringify(data)), password).toString('base64');
const unwrapKey = (text, password) => { try { return JSON.parse(decryptBuffer(Buffer.from(text, 'base64'), password)); } catch { return null; } };
function readUsers(fd) {
  const head = Buffer.alloc(10);
  if (fs.readSync(fd, head, 0, 10, 0) < 10 || !head.subarray(0, 6).equals(MAGIC2)) return { users: null, start: 0 };
  const size = head.readUInt32LE(6);
  if (size > MAX_USERS) return { users: null, start: 0 };
  const body = Buffer.alloc(size); fs.readSync(fd, body, 0, size, 10);
  try { return { users: JSON.parse(body), start: 10 + size }; } catch { return { users: null, start: 0 }; }
}
const fileUsers = file => { const fd = fs.openSync(file, 'r'); try { return readUsers(fd).users; } finally { fs.closeSync(fd); } };
// ملح المفتاح في رأس الملف: ثابت لكل حاسبة، فيُعرف به صاحب النسخة. null = ليس ملفاً مشفّراً لنا
function fileSalt(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const { start } = readUsers(fd), b = Buffer.alloc(MAGIC.length + 16);
    return fs.readSync(fd, b, 0, b.length, start) === b.length && b.subarray(0, MAGIC.length).equals(MAGIC) ? b.subarray(MAGIC.length).toString('base64') : null;
  } finally { fs.closeSync(fd); }
}
// تعيدان بصمة المحتوى المكشوف
function encryptFile(src, dest, { password, stored, users }) {
  const list = users && users.length ? Buffer.from(JSON.stringify(users)) : null, size = Buffer.alloc(4); if (list) size.writeUInt32LE(list.length);
  const front = list ? Buffer.concat([MAGIC2, size, list]) : Buffer.alloc(0);
  const [salt, k] = parseStored(stored || deriveStored(password)), iv = crypto.randomBytes(12), hash = crypto.createHash('sha256');
  const c = crypto.createCipheriv('aes-256-gcm', k, iv), input = fs.openSync(src, 'r');
  try {
    const out = fs.openSync(dest, 'w');
    try {
      writeAll(out, Buffer.concat([front, MAGIC, salt, iv, Buffer.alloc(16)]));
      pump(input, 0, b => { hash.update(b); writeAll(out, c.update(b)); });
      writeAll(out, c.final());
      writeAll(out, c.getAuthTag(), front.length + MAGIC.length + 28);
      fs.fsyncSync(out);
    } finally { fs.closeSync(out); }
  } finally { fs.closeSync(input); }
  return hash.digest('hex');
}
// dest = null: تحقق من كلمة السر وسلامة الملف دون كتابة. عند الفشل لا يبقى ملف
function decryptFile(src, dest, { password, stored }) {
  const fail = m => Object.assign(new Error(m), { name: 'UserError' }), input = fs.openSync(src, 'r');
  let out = null;
  try {
    const head = Buffer.alloc(HEAD), { users, start } = readUsers(input);
    if (fs.readSync(input, head, 0, HEAD, start) < HEAD || !head.subarray(0, MAGIC.length).equals(MAGIC)) throw fail('الملف ليس نسخة مشفّرة صالحة');
    if (!password && !stored) throw fail('هذه النسخة مشفّرة: أدخل كلمة السر');
    if (users && !stored) {
      for (const u of users) if ((stored = unwrapKey(u.key, password)?.stored)) break;
      if (!stored) throw fail('كلمة السر غير صحيحة أو الملف تالف');
    }
    const o = MAGIC.length, k = stored ? parseStored(stored)[1] : key(password, head.subarray(o, o + 16)), hash = crypto.createHash('sha256');
    const d = crypto.createDecipheriv('aes-256-gcm', k, head.subarray(o + 16, o + 28)); d.setAuthTag(head.subarray(o + 28, o + 44));
    if (dest) out = fs.openSync(dest, 'w');
    pump(input, start + HEAD, b => { const x = d.update(b); hash.update(x); if (out != null) writeAll(out, x); });
    try { d.final(); } catch { throw fail('كلمة السر غير صحيحة أو الملف تالف'); }
    if (out != null) fs.fsyncSync(out);
    return hash.digest('hex');
  } catch (e) {
    if (out != null) { fs.closeSync(out); out = null; fs.rmSync(dest, { force: true }); }
    throw e;
  } finally { if (out != null) fs.closeSync(out); fs.closeSync(input); }
}

module.exports = { fileSalt, wrapKey, unwrapKey, fileUsers, encryptFile, decryptFile, encryptBuffer, decryptBuffer, deriveStored, encryptWithStored, decryptWithStored, matchesStored };
