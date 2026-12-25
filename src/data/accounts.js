'use strict';
// حسابات الدخول. مفتاح ملف البيانات عشوائي، ولكل مستخدم نسخة منه مغلّفة بكلمة سره (ورمز استرداد واحد).
// القائمة محفوظة في رأس hr.db.enc وفي رأس كل نسخة احتياطية: كلمة سر أي مستخدم تفتحها على أي حاسبة.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { wrapKey, unwrapKey } = require('./crypt');
const { toLatin } = require('../domain/digits');
const { nameKey, cleanSpaces } = require('../domain/arabic');

const ROLES = new Set(['editor', 'viewer']);
const RECOVERY = 'recovery';
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // بلا المتشابه: I O 0 1
const newCode = () => Array.from(crypto.randomBytes(20), b => LETTERS[b % 32]).join('').replace(/(.{4})(?=.)/g, '$1-');
const cleanCode = c => toLatin(String(c ?? '')).toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(.{4})(?=.)/g, '$1-');
const randomKey = () => `${crypto.randomBytes(16).toString('base64')}$${crypto.randomBytes(32).toString('base64')}`;

// now: ساعة تشغيل لا تتأثر بتغيير ساعة الحاسبة
function createAccounts({ dataDir, UserError, now = () => performance.now() }) {
  const file = path.join(dataDir, 'login.json');
  const fail = m => { throw new UserError(m); };
  let users = [], note = {};
  try { note = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch { /* أول تشغيل */ }
  let until = now() + (Number(note.wait) || 0); // انتظار لم يكتمل قبل الإغلاق يبدأ من جديد
  const saveNote = change => { Object.assign(note, change); try { fs.writeFileSync(file, JSON.stringify(note)); } catch { /* لا يمنع الدخول */ } };

  // كل 5 إخفاقات انتظار يتضاعف: 30 ثانية حتى 15 دقيقة
  // who: اسم المستخدم المكتوب. ما ليس اسم مستخدم معروفاً لا يُحفظ نصه (قد يكون كلمة سر كُتبت في غير حقلها)
  function attempt(fn, who) {
    const left = until - now();
    if (left > 0) fail(`محاولات كثيرة، انتظر ${Math.ceil(left / 1000)} ثانية`);
    try { const r = fn(); if (note.fails || note.wait) saveNote({ fails: 0, wait: 0 }); return r; }
    catch (e) {
      if (!e.wrong) throw e;
      const fails = (Number(note.fails) || 0) + 1, wait = fails % 5 === 0 ? Math.min(30 * 2 ** (fails / 5 - 1), 900) * 1000 : 0;
      until = now() + wait;
      const failed = [...(Array.isArray(note.failed) ? note.failed : []), { at: new Date().toISOString(), name: find(who)?.name || (who === 'رمز الاسترداد' ? who : 'اسم غير معروف') }].slice(-50);
      saveNote({ fails, wait, failed }); throw e;
    }
  }
  const wrong = m => { throw Object.assign(new UserError(m), { wrong: true }); };
  const find = name => users.find(u => u.kind !== RECOVERY && nameKey(u.name) === nameKey(String(name ?? '')));
  const people = () => users.filter(u => u.kind !== RECOVERY);

  function checkName(name, except) {
    const v = cleanSpaces(String(name ?? ''));
    if (nameKey(v).length < 2 || v.length > 60) fail('اسم المستخدم من 2 إلى 60 خانة');
    const same = find(v); if (same && same !== except) fail('اسم المستخدم موجود');
    return v;
  }
  const COMMON = /^(.)\1+$|^(01234567|12345678|123456789|1234567890|87654321|987654321|password|password1|qwertyui|qwerty123|11223344|12341234|abcd1234|admin123)$/i;
  const checkPassword = (p, name) => {
    if (typeof p !== 'string' || p.length < 8 || p.length > 200) fail('كلمة السر 8 أحرف أو أكثر');
    const key = nameKey(toLatin(p));
    if (COMMON.test(toLatin(p)) || (name && key === nameKey(name))) fail('كلمة السر سهلة التخمين: لا تجعلها اسمك أو رقماً متسلسلاً أو مكرراً');
    return p;
  };
  // الصلاحية داخل الغلاف المشفّر: تغييرها في الملف من الخارج لا ينفع
  const entry = (name, role, password, stored) => ({ name, role, key: wrapKey({ stored, name, role }, password) });
  const recoveryEntry = (code, stored) => ({ kind: RECOVERY, key: wrapKey({ stored }, code) });

  return {
    attempt, wrong, find, people, checkName, checkPassword, entry, recoveryEntry, newCode, randomKey, ROLES,
    takeFailed() { const list = Array.isArray(note.failed) ? note.failed : []; if (list.length) saveNote({ failed: [] }); return list; },
    get users() { return users; }, set users(list) { users = Array.isArray(list) ? list : []; },
    get last() { return find(note.last)?.name || null; }, get lastTyped() { return note.last || null; }, remember: last => saveNote({ last }),
    open(name, password) {
      const u = find(name), r = u ? unwrapKey(u.key, password) : unwrapKey(wrapKey({}, 'no-such-user'), password || '-'); // نفس الزمن للاسم الخطأ
      return u && r?.stored ? r : wrong('اسم المستخدم أو كلمة السر غير صحيحة');
    },
    openRecovery(code) {
      const u = users.find(x => x.kind === RECOVERY), r = u && unwrapKey(u.key, cleanCode(code));
      return r?.stored ? r.stored : wrong('رمز الاسترداد غير صحيح');
    }
  };
}
module.exports = { createAccounts };
