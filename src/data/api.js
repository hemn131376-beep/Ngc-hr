'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { openDb } = require('./driver');
const { migrate, latestVersion } = require('./migrations');
const { logAudit, diff, nowTs } = require('./audit');
const { seedIfEmpty, loadImportRules } = require('./seed');
const { createEvals } = require('./evals');
const { createPhase3 } = require('./phase3');
const { createPhase2 } = require('./phase2');
const { createAuditView } = require('./audit-view');
const { installInitialData } = require('./initial');
const { createDirectory } = require('./directory');
const { correctMove, movesOf, recordMove, cancelMove } = require('./section-moves');
const { createBundled } = require('./bundled');
const { ROLES, compareStaff, compareTitles, titleGroup, wajbaRole } = require('../domain/roles');
const { createOfficials } = require('./officials');
const { createFeatures } = require('./features');
const { createTraining } = require('./training');
const { createEmployeeReport } = require('./employee-report');
const { createPhotos } = require('./photos');
const { createMonthlyBackup } = require('./monthly-backup');
const { createBackup, listBackups, validateBackupFile, replaceFileAtomic, backupKey, PRIVACY_WARNING, PRIVACY_WARNING_ENC, encryptOldBackups, ownBackups, renameRetry } = require('./backup');
const { createVault } = require('./vault');
const { parseDocxTables } = require('./docx-reader');
const { normalizeArabic, nameKey, cleanSpaces, compareArabic } = require('../domain/arabic');
const { GROUP, WAJBA, SERVING, STARTED, SECTION } = require('./current');
const { keepEmployee } = require('./printed');
const { validateEmployee, missingFields, planGroupChange, GROUPS, LABELS, badMobile, MAX_GRADE } = require('../domain/employee');
const { buildTitleIndex, resolvePattern } = require('../domain/titles');
const { planImport } = require('../domain/importer');
const { encryptFile, decryptFile, deriveStored, matchesStored, fileUsers, unwrapKey } = require('./crypt');
const { systemMessage } = require('../domain/system-errors');
const { createCapacity } = require('./capacity');
const { createAccounts } = require('./accounts');
const { hashPin, verifyPin, validatePinFormat } = require('../domain/pin');
const { isValidISO, todayISO } = require('../domain/dates');
const { createExtras } = require('./extras');
const { servingOn } = require('../domain/roster');
const { createAttachments } = require('./attachments');
const { createActivities } = require('./activities');

class UserError extends Error { constructor(m) { super(m); this.name = 'UserError'; } }
const MAX_TITLE = 80;
const MAX_NAME = 60; // أطول منه لا تتسع له خلية الاستمارة
const flag = v => (v ? 1 : 0);
const parseJson = (s, d) => { try { return JSON.parse(s); } catch { return d; } };

// خطأ نظام (قرص، ذاكرة…): نفس الرسالة أينما وقع. system تمنع إلصاق اسم موظف بها
const systemError = e => { const m = systemMessage(e); return m ? Object.assign(new UserError(m), { system: true, cause: e }) : null; };
function friendly(e) {
  const sys = systemError(e); if (sys) return sys;
  const m = String(e && e.message || e);
  if (/UNIQUE constraint failed: employees\.staff_no|ux_staff_no/.test(m)) return new UserError('رقم الموظف مستعمل لموظف آخر');
  if (/UNIQUE constraint failed: employees\.employee_no|ux_employee_no/.test(m)) return new UserError('الرقم الوظيفي مستعمل لموظف آخر');
  if (/UNIQUE constraint failed: tracks\.name_norm/.test(m)) return new UserError('اسم المسار موجود مسبقاً');
  if (/ladders\.track_id, ladders\.name_norm|UNIQUE constraint failed: ladders/.test(m)) return new UserError('اسم السلم موجود مسبقاً في هذا المسار');
  if (/ladder_rows\.ladder_id, ladder_rows\.grade|UNIQUE constraint failed: ladder_rows/.test(m)) return new UserError('الدرجة موجودة مسبقاً في هذا السلم');
  if (/ux_specialties|UNIQUE constraint failed: specialties/.test(m)) return new UserError('الاختصاص موجود مسبقاً');
  if (/custom_field_defs\.label_norm/.test(m)) return new UserError('الحقل المخصص موجود مسبقاً');
  if (/FOREIGN KEY/.test(m)) return new UserError('ارتباط غير صالح (مرجع غير موجود)');
  return e;
}

// requireLogin: البرنامج الفعلي. لا تعمل أي دالة قبل الدخول باسم مستخدم وكلمة سر
function createApi({ requireLogin = false, dataDir, seedDir, initialDir = path.join(seedDir, 'initial'), logError = (m, e) => console.error(m, e) }) {
  const dbPath = path.join(dataDir, 'hr.db');
  const backupDir = path.join(dataDir, 'backups');
  fs.mkdirSync(dataDir, { recursive: true });
  // ملفات مؤقتة مكشوفة قد تبقى بعد انقطاع مفاجئ
  for (const f of fs.readdirSync(dataDir)) if (/^(check|restore)-\d+\.tmp\.db$|^hr\.db\.(backup-tmp|open-tmp|restore-tmp|enc\.tmp)$/.test(f)) fs.rmSync(path.join(dataDir, f), { force: true });
  const initial = installInitialData(initialDir, dbPath);
  const vault = createVault(dbPath);
  // آخر حفظ بلا نسخة بعده: فشلت نسخة الإغلاق (قرص ممتلئ مثلاً) أو أُغلق البرنامج فجأة
  const dataFile = [dbPath, dbPath + '.enc'].find(f => fs.existsSync(f)), lastSaved = !initial && dataFile ? fs.statSync(dataFile).mtimeMs : 0;
  const lastCopy = Math.max(0, ...listBackups(backupDir).map(b => Date.parse(b.mtime)));
  const startProblem = lastSaved && lastCopy && lastSaved - lastCopy > 120000 ? `لم تُحفظ نسخة احتياطية عند آخر إغلاق (آخر نسخة ${new Date(lastCopy).toLocaleString('en-GB')}). تأكد من مساحة القرص ثم اضغط «نسخة احتياطية الآن» في الإعدادات.` : null;
  let sealed = vault.exists();
  const rules = loadImportRules(seedDir);
  const capacity = createCapacity({ dbPath, backupDir, getDb: () => db, startProblem });
  let db = null, locked = false, role = 'editor', lastPlan = null, planSeq = 0, userName = null, authed = !requireLogin;
  const accounts = createAccounts({ dataDir, UserError });
  accounts.users = vault.users() || [];

  function open() {
    db = openDb(dbPath);
    migrate(db, { onBeforeMigrate: () => createBackup(db, backupDir, 'pre-migrate') });
    seedIfEmpty(db, seedDir);
    applyActor();
    locked = !requireLogin && !!getSetting('pin');
    if (!accounts.users.length) try { accounts.users = JSON.parse(getSetting('login_users')); } catch { /* لا مستخدمين */ }
  }
  const getSetting = k => (db.get('SELECT value FROM settings WHERE key=?', k) || {}).value ?? null;
  const setSetting = (k, v) => db.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, v);

  // ---------- تشفير ملف البيانات ----------
  function openVault(password) {
    if (!sealed) return true;
    return requireLogin ? accounts.attempt(() => { try { return unsealWith({ password }); } catch (e) { if (/كلمة السر/.test(e.message)) e.wrong = true; throw e; } }) : unsealWith({ password });
  }
  function unsealWith(key) {
    const damaged = vault.unseal(key);
    if (damaged) logError('ملف بيانات تالف بعد انقطاع، استُعمل آخر ملف مشفّر', new Error(damaged));
    try { open(); } catch (e) { try { db.close(); } catch { /* لم تُفتح */ } throw e; }
    sealed = false;
    if (initial) bundled.markDone(); // هي نفسها البيانات المضمّنة
    return { damaged: !!damaged };
  }
  const getDbEncryption = () => ({ enabled: !!getSetting('db_key') });
  // يُكتب الملف المشفّر فور التفعيل؛ إن فشلت الكتابة يعود الإعداد كما كان
  function setDbPassword(password, current) {
    const stored = getSetting('db_key');
    if (stored && !matchesStored(current, stored)) throw new UserError('كلمة سر ملف البيانات الحالية غير صحيحة');
    if (password && String(password).length < 8) throw new UserError('كلمة سر ملف البيانات يجب ألا تقل عن 8 أحرف');
    const next = password ? deriveStored(password) : null, snapshot = dbPath + '.backup-tmp';
    const save = v => (v ? setSetting('db_key', v) : db.run("DELETE FROM settings WHERE key='db_key'"));
    db.tx(() => { save(next); logAudit(db, { entity: 'settings', entity_id: 'db_key', action: 'update', before: { enabled: !!stored }, after: { enabled: !!next } }); });
    if (!next) { vault.remove(); return true; }
    try { db.vacuumInto(snapshot); vault.write(snapshot, next); }
    catch (e) { save(stored); throw new UserError('تعذّر تفعيل التشفير ولم يتغير شيء: ' + (systemMessage(e) || e.message)); }
    finally { fs.rmSync(snapshot, { force: true }); }
    return true;
  }

  // ---------- الدخول والمستخدمون ----------
  let bodyBad = false; // الاسم وكلمة السر صحيحان والبيانات لا تُفك
  const isDamaged = () => sealed && (bodyBad || vault.state() === 'bad');
  function authStatus() {
    if (!requireLogin) return { mode: 'off' };
    if (authed) return { mode: 'in', name: userName, role };
    if (isDamaged()) return { mode: 'damaged', last: accounts.lastTyped };
    if (accounts.people().length) return { mode: 'login', last: accounts.last };
    return sealed ? { mode: 'old-password' } : { mode: 'setup' };
  }
  // القائمة تُكتب في القاعدة وفي رأس الملف المشفّر معاً، أو لا يتغير شيء
  function saveUsers(list, stored = getSetting('db_key'), log = null) {
    const old = accounts.users, oldKey = getSetting('db_key'), snapshot = dbPath + '.backup-tmp';
    const put = (users, key) => { setSetting('login_users', JSON.stringify(users)); if (key) setSetting('db_key', key); else db.run("DELETE FROM settings WHERE key='db_key'"); };
    db.tx(() => put(list, stored));
    try { db.vacuumInto(snapshot); vault.write(snapshot, stored, list); }
    catch (e) { db.tx(() => put(old, oldKey)); throw new UserError('تعذّر الحفظ ولم يتغير شيء: ' + (systemMessage(e) || e.message)); }
    finally { fs.rmSync(snapshot, { force: true }); }
    accounts.users = list;
    if (log) logAudit(db, { entity: 'login', ...log });
  }
  function enter(who) {
    authed = true; locked = false; role = who.role; userName = who.name; accounts.remember(who.name); applyActor();
    for (const f of accounts.takeFailed()) logAudit(db, { entity: 'login', entity_id: f.name, action: 'login-failed', after: { at: f.at } });
    logAudit(db, { entity: 'login', entity_id: who.name, action: 'login' });
    // نسخ احتياطية مكشوفة من قبل الحسابات
    const key = { stored: getSetting('db_key'), users: accounts.users }, ext = getSetting('ext_backup_dir'), r = encryptOldBackups([backupDir], key);
    if (ext) r.done += encryptOldBackups([ext], key, { own: ownBackups(db) }).done;
    encryptOldBackups([dataDir], key, { match: /^hr\.db\.damaged-\d+$/ });
    if (r.done) logAudit(db, { entity: 'login', entity_id: String(r.done), action: 'encrypt-backups' });
    return { name: who.name, role: who.role };
  }
  // أول استعمال. رمز PIN من إصدار سابق لا يُطلب، ويُحذف
  function setupLogin({ name, password } = {}) {
    if (!requireLogin || authed || sealed || accounts.people().length) throw new UserError('الحساب الأول موجود');
    const n = accounts.checkName(name), stored = accounts.randomKey(), code = accounts.newCode();
    accounts.checkPassword(password, n);
    saveUsers([accounts.entry(n, 'editor', password, stored), accounts.recoveryEntry(code, stored)], stored);
    db.run("DELETE FROM settings WHERE key IN ('pin','viewer_pin','pin_fail','pin_block_until')");
    return { ...enter({ name: n, role: 'editor' }), recovery: code };
  }
  function openData(stored) {
    let damaged = false;
    if (sealed) {
      try { ({ damaged } = unsealWith({ stored })); }
      catch (e) { if (e.name !== 'UserError') throw e; bodyBad = true; throw new UserError('ملف البيانات تالف. يمكن استعادة آخر نسخة احتياطية سليمة الآن.'); }
    }
    else if (getSetting('db_key') !== stored) throw new UserError('ملف البيانات لا يخص هذا الحساب');
    return damaged;
  }
  function login(name, password) {
    if (!requireLogin) return true;
    const who = accounts.attempt(() => accounts.open(name, password), name), damaged = openData(who.stored);
    return { ...enter(who), damaged };
  }
  function recoverLogin(code, name, password) {
    const stored = accounts.attempt(() => accounts.openRecovery(code), 'رمز الاسترداد'), u = accounts.find(name);
    if (!u) throw new UserError('لا يوجد مستخدم بهذا الاسم. الأسماء: ' + accounts.people().map(x => x.name).join('، '));
    accounts.checkPassword(password, u.name); const damaged = openData(stored);
    saveUsers(accounts.users.map(x => (x === u ? accounts.entry(u.name, u.role, password, stored) : x)), stored, { entity_id: u.name, action: 'password-recovered' });
    return { ...enter(u), damaged };
  }
  // ملف البيانات تالف: آخر نسخة سليمة يفتحها هذا الاسم وكلمة السر. الملف التالف يُعزل ولا يُحذف
  function restoreLatest({ name, password, filePassword } = {}) {
    if (!requireLogin || authed || !isDamaged()) throw new UserError('ملف البيانات ليس تالفاً');
    const tmp = dbPath + '.open-tmp', known = new Map(), key = nameKey(String(name ?? ''));
    const unwrap = u => { if (!known.has(u.key)) known.set(u.key, unwrapKey(u.key, password)); return known.get(u.key); };
    const pick = list => { const u = (list || []).find(x => x.name && nameKey(x.name) === key), r = u && unwrap(u); return r?.stored ? { name: u.name, role: r.role, stored: r.stored } : null; };
    const copies = [...(fs.existsSync(dbPath) ? [{ file: dbPath, mtime: fs.statSync(dbPath).mtime.toISOString() }] : []),
      ...listBackups(backupDir).sort((a, b) => b.mtime.localeCompare(a.mtime)).map(b => ({ file: path.join(backupDir, b.name), mtime: b.mtime, encrypted: b.encrypted }))];
    if (!copies.length) throw new UserError('لا توجد نسخ احتياطية في مجلد البرنامج. انسخ ملف نسخة إلى المجلد backups ثم أعد المحاولة.');
    return accounts.attempt(() => {
      for (const c of copies) {
        try {
          const users = c.encrypted ? fileUsers(c.file) : null, head = pick(users);
          if (users ? !head : c.encrypted && !filePassword) continue;
          if (c.encrypted) decryptFile(c.file, tmp, head ? { stored: head.stored } : { password: filePassword }); else fs.copyFileSync(c.file, tmp);
          if (validateBackupFile(tmp).userVersion > latestVersion()) continue;
          const d = openDb(tmp); let list; try { list = JSON.parse(d.get("SELECT value FROM settings WHERE key='login_users'")?.value ?? 'null'); } finally { d.close(); }
          const who = pick(list); if (!who) continue;
          return useCopy(c, tmp, list, who);
        } catch (e) { if (['ENOSPC', 'EACCES', 'EPERM'].includes(e.code) || e.fatal) throw e; /* نسخة تالفة: التالية */ }
        finally { fs.rmSync(tmp, { force: true }); }
      }
      return accounts.wrong('لم تُفتح أي نسخة احتياطية بهذا الاسم وكلمة السر');
    });
  }
  function useCopy(c, tmp, list, who) {
    const at = Date.now(), aside = `${vault.file}.damaged-${at}`;
    renameRetry(vault.file, aside);
    try {
      if (fs.existsSync(dbPath)) renameRetry(dbPath, `${dbPath}.damaged-${at}`);
      for (const x of ['-journal', '-wal', '-shm']) fs.rmSync(dbPath + x, { force: true });
      renameRetry(tmp, dbPath); open();
    } catch (e) {
      try { db.close(); } catch { /* لم تُفتح */ }
      fs.rmSync(dbPath, { force: true }); if (fs.existsSync(`${dbPath}.damaged-${at}`)) renameRetry(`${dbPath}.damaged-${at}`, dbPath);
      renameRetry(aside, vault.file); throw Object.assign(e, { fatal: true });
    }
    sealed = false; bodyBad = false; accounts.users = list;
    try { saveUsers(list, who.stored); } catch (e) { throw Object.assign(e, { fatal: true }); }
    logAudit(db, { entity: 'backup', entity_id: path.basename(c.file), action: 'restore', reason: 'ملف البيانات كان تالفاً' });
    return { ...enter(who), time: c.mtime };
  }
  const listUsers = () => accounts.people().map(u => ({ name: u.name, role: u.role, me: u.name === userName, admin: u.name === adminName() }));
  const needAdmin = () => { if (userName !== adminName()) throw new UserError(`إدارة المستخدمين للأدمن فقط (${adminName()})`); };
  function addUser({ name, password, role: r } = {}) {
    needAdmin();
    const n = accounts.checkName(name); accounts.checkPassword(password, n);
    if (!accounts.ROLES.has(r)) throw new UserError('اختر الصلاحية');
    saveUsers([...accounts.users, accounts.entry(n, r, password, getSetting('db_key'))], undefined, { entity_id: n, action: 'user-add', after: { name: n, role: r } });
    return true;
  }
  // الأدمن: صاحب أول حساب. حسابه لا يحذفه ولا يغيّر كلمة سره غيره، وإلا فقدت موافقته معناها
  const adminName = () => accounts.people()[0]?.name || null;
  function checkAdmin(password) {
    if (!requireLogin) return null;
    if (!password) throw new UserError(`مضى على نهاية الشهر أكثر من 15 يوماً: يحتاج كلمة سر الأدمن (${adminName()})`);
    accounts.attempt(() => { try { accounts.open(adminName(), password); } catch (e) { if (e.wrong) accounts.wrong('كلمة سر الأدمن غير صحيحة'); throw e; } });
    return adminName();
  }
  function removeUser(name) {
    const u = accounts.find(name); if (!u) throw new UserError('المستخدم غير موجود'); needAdmin();
    if (u.name === userName) throw new UserError('لا يمكنك حذف حسابك وأنت داخل به');
    saveUsers(accounts.users.filter(x => x !== u), undefined, { entity_id: u.name, action: 'user-remove', before: { name: u.name, role: u.role } });
    return true;
  }
  // الصلاحية محفوظة داخل غلاف كلمة السر، فتغييرها يحتاج كلمة سر جديدة للمستخدم
  function resetUserPassword(name, password, newRole) {
    const u = accounts.find(name); if (!u) throw new UserError('المستخدم غير موجود'); needAdmin();
    accounts.checkPassword(password, u.name);
    const r = newRole ?? u.role; if (!accounts.ROLES.has(r)) throw new UserError('اختر الصلاحية');
    if (u.name === adminName() && r !== 'editor') throw new UserError('صلاحية الأدمن لا تتغير');
    saveUsers(accounts.users.map(x => (x === u ? accounts.entry(u.name, r, password, getSetting('db_key')) : x)), undefined, r === u.role ? { entity_id: u.name, action: 'password-change' } : { entity_id: u.name, action: 'user-update', before: { role: u.role }, after: { role: r } });
    return true;
  }
  // اسمي وكلمة سري: بكلمة السر الحالية. password فارغة = الاسم فقط
  function updateMe({ name, password, current } = {}) {
    if (role === 'viewer') name = userName; // المشاهد يغيّر كلمة سره فقط
    const u = accounts.find(userName), n = accounts.checkName(name, u);
    accounts.attempt(() => accounts.open(userName, current)); if (password) accounts.checkPassword(password, n);
    const old = userName;
    saveUsers(accounts.users.map(x => (x === u ? accounts.entry(n, u.role, password || current, getSetting('db_key')) : x)), undefined, { entity_id: old, action: 'user-update', before: { name: old }, after: { name: n } });
    userName = n; accounts.remember(n); applyActor();
    return { name: n };
  }
  function newRecovery(current) {
    needAdmin(); // رمز الاسترداد يفتح أي حساب
    accounts.attempt(() => accounts.open(userName, current));
    const code = accounts.newCode();
    saveUsers([...accounts.people(), accounts.recoveryEntry(code, getSetting('db_key'))], undefined, { entity_id: userName, action: 'recovery-new' });
    return code;
  }
  // نسخ هذا الحاسوب تُفتح بمفتاحه بلا سؤال، وغيرها بكلمة سر أي مستخدم كان فيها
  function openBackupFile(source, dest, password) {
    if (requireLogin && !password) for (const k of [getSetting('db_key'), getSetting('backup_key')]) if (k) try { return decryptFile(source, dest, { stored: k }); } catch (e) { if (e.name !== 'UserError') throw e; }
    return decryptFile(source, dest, { password });
  }

  // ---------- اسم المستخدم (لسجل الحركات) ----------
  const applyActor = () => { db.actor = ((requireLogin || getSetting('feat_userName') !== 'off') && userName) || null; };
  function setUserName(name) {
    const v = cleanSpaces(name);
    if (v.length > 60) throw new UserError('الاسم أطول من 60 خانة');
    userName = v || null; applyActor(); return true;
  }
  const getUserName = () => userName;
  function checkLastBackup(password) {
    const last = listBackups(backupDir).sort((a, b) => b.mtime.localeCompare(a.mtime))[0];
    if (!last) throw new UserError('لا توجد أي نسخة احتياطية بعد');
    if (last.encrypted && !password && !requireLogin) throw new UserError('آخر نسخة مشفّرة: اكتب كلمة سرها في الخانة ثم أعد الفحص');
    const tmp = path.join(dataDir, `check-${process.pid}.tmp.db`);
    try {
      const source = path.join(backupDir, last.name);
      if (last.encrypted) openBackupFile(source, tmp, password); else fs.copyFileSync(source, tmp);
      const info = validateBackupFile(tmp);
      if (info.userVersion > latestVersion()) throw new Error('النسخة أحدث من هذا البرنامج');
      const copy = openDb(tmp);
      try { return { name: last.name, time: last.mtime, employees: Number(copy.get('SELECT COUNT(*) n FROM employees').n) }; } finally { copy.close(); }
    } catch (e) {
      if (['ENOSPC', 'EIO', 'ENOMEM'].includes(e.code)) throw new UserError('تعذّر فحص النسخة، ولا يعني ذلك أنها تالفة. ' + systemMessage(e));
      throw new UserError(`آخر نسخة (${last.name}) غير سليمة: ${e.message}`); }
    finally { fs.rmSync(tmp, { force: true }); }
  }

  // ---------- الكتالوج (مسارات/سلالم/اختصاصات) ----------
  function getCatalog() {
    const tracks = db.all('SELECT * FROM tracks ORDER BY sort, id');
    const rows = db.all('SELECT * FROM ladder_rows ORDER BY ladder_id, grade DESC');
    const ladders = db.all('SELECT * FROM ladders ORDER BY id').map(l => ({ ...l, rows: rows.filter(r => r.ladder_id === l.id) }));
    const specialties = db.all('SELECT * FROM specialties ORDER BY id');
    const customFields = db.all('SELECT * FROM custom_field_defs ORDER BY id');
    return { tracks, ladders, specialties, customFields, labels: LABELS };
  }

  function upsert(table, entity, id, values, reason) {
    const cols = Object.keys(values);
    try {
      return db.tx(() => {
        if (id) {
          const before = db.get(`SELECT * FROM ${table} WHERE id=?`, id);
          if (!before) throw new UserError('السجل غير موجود');
          const d = diff(before, values);
          if (d.changed) {
            db.run(`UPDATE ${table} SET ${cols.map(c => c + '=?').join(',')} WHERE id=?`, ...cols.map(c => values[c]), id);
            logAudit(db, { entity, entity_id: id, action: 'update', before: d.before, after: d.after, reason });
          }
          return id;
        }
        const r = db.run(`INSERT INTO ${table}(${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, ...cols.map(c => values[c]));
        logAudit(db, { entity, entity_id: r.lastId, action: 'create', after: values, reason });
        return r.lastId;
      });
    } catch (e) { throw friendly(e); }
  }

  const reqName = (v, label) => { const s = cleanSpaces(v); if (!s) throw new UserError(`${label} مطلوب`); return s; };
  const optGrade = (v, label) => {
    if (v === '' || v == null) return null;
    const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > MAX_GRADE) throw new UserError(`${label}: رقم صحيح من 1 إلى ${MAX_GRADE}`); return n;
  };

  function saveTrack(i, reason) {
    const name = reqName(i.name, 'اسم المسار');
    return upsert('tracks', 'track', i.id, { name, name_norm: normalizeArabic(name), entry_grade: optGrade(i.entry_grade, 'درجة التعيين'), active: flag(i.active ?? 1), sort: Number(i.sort) || 0 }, reason);
  }
  function saveLadder(i, reason) {
    const name = reqName(i.name, 'اسم السلم/الفئة');
    if (!db.get('SELECT id FROM tracks WHERE id=?', i.track_id)) throw new UserError('المسار غير موجود');
    return upsert('ladders', 'ladder', i.id, { track_id: i.track_id, name, name_norm: normalizeArabic(name), active: flag(i.active ?? 1) }, reason);
  }
  function saveLadderRow(i, reason) {
    const grade = optGrade(i.grade, 'الدرجة'); if (grade == null) throw new UserError('الدرجة مطلوبة');
    if (!['verified', 'suggested', 'unconfirmed'].includes(i.status)) throw new UserError('حالة الصف غير صالحة');
    if (!db.get('SELECT id FROM ladders WHERE id=?', i.ladder_id)) throw new UserError('السلم غير موجود');
    return upsert('ladder_rows', 'ladder_row', i.id, { ladder_id: i.ladder_id, grade, title: cleanSpaces(i.title), status: i.status, active: flag(i.active ?? 1) }, reason);
  }
  function saveSpecialty(i, reason) {
    const name = reqName(i.name, 'اسم الاختصاص');
    if (!db.get('SELECT id FROM tracks WHERE id=?', i.track_id)) throw new UserError('المسار غير موجود');
    let ladder_id = i.ladder_id || null;
    if (ladder_id) {
      const l = db.get('SELECT track_id FROM ladders WHERE id=?', ladder_id);
      if (!l || l.track_id !== i.track_id) throw new UserError('السلم يجب أن يتبع نفس مسار الاختصاص');
    }
    return upsert('specialties', 'specialty', i.id, {
      track_id: i.track_id, institute: cleanSpaces(i.institute) || null, name, name_norm: normalizeArabic(name),
      singular: cleanSpaces(i.singular) || null, plural: cleanSpaces(i.plural) || null, ladder_id, active: flag(i.active ?? 1)
    }, reason);
  }
  function saveCustomFieldDef(i, reason) {
    const label = reqName(i.label, 'اسم الحقل');
    return upsert('custom_field_defs', 'custom_field', i.id, { label, label_norm: normalizeArabic(label), active: flag(i.active ?? 1) }, reason);
  }
  // مسار جديد بفئاته ودرجاته وعناوينه دفعة واحدة
  function createTrackFull(i, reason) {
    return db.tx(() => {
      const track_id = saveTrack({ name: i.name, entry_grade: i.entry_grade }, reason);
      const ladderIds = [];
      for (const l of i.ladders || []) {
        const ladder_id = saveLadder({ track_id, name: l.name }, reason);
        ladderIds.push(ladder_id);
        for (const r of l.rows || []) saveLadderRow({ ladder_id, grade: r.grade, title: r.title, status: r.status || 'suggested' }, reason);
      }
      return { track_id, ladderIds };
    });
  }

  // ---------- الموظفون ----------
  function computeTitle(ladder_id, specialty_id, grade) {
    if (!ladder_id || grade == null) return null;
    const r = db.get('SELECT title FROM ladder_rows WHERE ladder_id=? AND grade=?', ladder_id, grade);
    if (!r || !r.title) return null;
    const sp = specialty_id ? db.get('SELECT singular, plural FROM specialties WHERE id=?', specialty_id) : null;
    return resolvePattern(r.title, sp);
  }

  const EMP_COLS = ['full_name', 'name_norm', 'employee_no', 'qualification', 'track_id', 'specialty_id', 'ladder_id', 'title', 'title_source', 'raw_title', 'grade', 'grade_confirm', 'rank',
    'hire_date', 'last_promotion_date', 'last_increment_date', 'next_promotion_date', 'increment_enabled', 'employment_type', 'status', 'status_end_date', 'first_x_date', 'manual_months_adjust', 'manual_adjust_reason', 'phone', 'section', 'responsibility', 'staff_no', 'list_order', 'join_date'];
  let keepAnchor = null; // يُربط بعد إنشاء المرحلة 2
  let guardSwaps = null; // كذلك

  function checkRefs(c) {
    if (c.track_id && !db.get('SELECT id FROM tracks WHERE id=?', c.track_id)) throw new UserError('المسار غير موجود');
    if (c.specialty_id) {
      const s = db.get('SELECT track_id FROM specialties WHERE id=?', c.specialty_id);
      if (!s) throw new UserError('الاختصاص غير موجود');
      if (c.track_id && s.track_id !== c.track_id) throw new UserError('الاختصاص لا يتبع المسار المختار');
    }
    if (c.ladder_id) {
      const l = db.get('SELECT track_id FROM ladders WHERE id=?', c.ladder_id);
      if (!l) throw new UserError('السلم غير موجود');
      if (c.track_id && l.track_id !== c.track_id) throw new UserError('السلم لا يتبع المسار المختار');
    }
  }

  function applyTitle(c) {
    if (c.title_source === 'manual') return;
    const t = computeTitle(c.ladder_id, c.specialty_id, c.grade);
    if (t) { c.title = t; c.title_source = 'ladder'; }
    else if (c.title && !c.title_source) c.title_source = 'manual';
  }

  const rowToDb = c => [...EMP_COLS.map(k => c[k]), JSON.stringify(c.custom), JSON.stringify(c.review_notes)];

  function insertEmployee(c, grp, groupFrom, action, reason) {
    const ts = nowTs();
    const r = db.run(`INSERT INTO employees(${EMP_COLS.join(',')},custom,review_notes,created_at,updated_at) VALUES (${[...EMP_COLS, 'c', 'r', 't', 'u'].map(() => '?').join(',')})`, ...rowToDb(c), ts, ts);
    db.run('INSERT INTO employee_groups(employee_id,grp,from_date,to_date) VALUES (?,?,?,NULL)', r.lastId, grp, groupFrom || null);
    logAudit(db, { entity: 'employee', entity_id: r.lastId, action, after: { ...c, group: grp, group_from: groupFrom || null }, reason });
    return r.lastId;
  }

  function sameName(c, input) {
    const other = !input.allow_duplicate && db.get(`SELECT e.full_name, ${GROUP()} grp FROM employees e WHERE e.name_norm=? AND e.id<>?`, c.name_norm, input.id || 0);
    if (other) throw new UserError(`يوجد موظف بنفس الاسم: ${other.full_name}${other.grp ? ` (${other.grp === 'shift' ? 'مناوب' : 'صباحي'})` : ''}`);
  }
  const PROMO_SENSITIVE = ['grade', 'last_promotion_date'];
  function saveEmployee(rawInput, reason) {
    let input = rawInput;
    if (rawInput.id) {
      // دمج فوق السجل الحالي: الحقل غير المُرسَل يبقى كما هو (لا مسح صامت)
      const cur = db.get('SELECT * FROM employees WHERE id=?', rawInput.id);
      if (!cur) throw new UserError('الموظف غير موجود');
      const sent = Object.fromEntries(Object.entries(rawInput).filter(([, v]) => v !== undefined));
      const now = db.get(`SELECT ${SECTION()} s FROM employees e WHERE e.id=?`, rawInput.id).s;
      input = { ...cur, section_today: now, custom: parseJson(cur.custom, {}), review_notes: parseJson(cur.review_notes, []), ...sent };
      // نقل بين الوحدتين بتاريخ: مسؤولية وجبته في الوحدة السابقة تسقط معه
      const lead = wajbaRole(cur.responsibility);
      if (sent.section_from && sent.section_from <= todayISO() && lead && input.responsibility === cur.responsibility && input.section && input.section !== lead.section) input.responsibility = null;
    }
    const was = input.id ? db.get('SELECT * FROM employees WHERE id=?', input.id) : null;
    // قيمة قديمة تخالف قاعدة جديدة لا تمنع حفظ غيرها، وتبقى كما هي حتى تُصحَّح
    const old = was ? validateEmployee({ ...was, section_today: input.section_today }).errors : [];
    const { errors: found, clean: c } = validateEmployee(input), errors = found.filter(e => !old.includes(e));
    if (was && !errors.length) for (const k of ['grade', 'rank', 'list_order']) if (c[k] === null && was[k] != null && String(input[k]) === String(was[k])) c[k] = was[k];
    if (c.phone && c.phone !== was?.phone && badMobile(c.phone)) errors.push('رقم الهاتف ناقص أو زائد: الجوال العراقي 11 رقماً يبدأ بـ 07');
    const start = c.join_date || c.hire_date;
    if (was && start && start !== (was.join_date || was.hire_date)) {
      const early = db.get('SELECT MIN(from_date) d FROM leaves WHERE employee_id=? AND cancelled=0', was.id).d;
      if (early && early < start) errors.push(`له إجازة مسجلة من ${early}، قبل تاريخ المباشرة أو التعيين: صحّح التاريخ أو ألغِ الإجازة`);
    }
    if ((c.title || '').length > MAX_TITLE && (!input.id || c.title !== db.get('SELECT title FROM employees WHERE id=?', input.id)?.title)) errors.push(`العنوان أطول من ${MAX_TITLE} حرفاً`);
    if (c.full_name.length > MAX_NAME && (!input.id || c.full_name !== db.get('SELECT full_name FROM employees WHERE id=?', input.id)?.full_name)) errors.push(`الاسم أطول من ${MAX_NAME} حرفاً`);
    if (errors.length) throw new UserError(errors.join('؛ '));
    try {
      return guardSwaps(() => {
        checkRefs(c);
        if (c.responsibility) { // كل مسؤولية لموظف واحد
          const other = db.get(`SELECT full_name FROM employees WHERE responsibility=? AND ${SERVING('employees')} AND id<>?`, c.responsibility, input.id || 0);
          if (other) throw new UserError(`${ROLES[c.responsibility]} حالياً ${other.full_name}: أزل المسؤولية منه أولاً`);
        }
        applyTitle(c);
        if (!input.id) {
          const grp = input.group;
          if (!GROUPS.includes(grp)) throw new UserError('المجموعة (صباحي/مناوب) مطلوبة');
          if (input.group_from && !isValidISO(input.group_from)) throw new UserError('تاريخ سريان المجموعة غير صالح');
          sameName(c, input);
          return insertEmployee(c, grp, input.group_from, 'create', reason);
        }
        const before = db.get('SELECT * FROM employees WHERE id=?', input.id);
        if (!before) throw new UserError('الموظف غير موجود');
        const b = { ...before, custom: parseJson(before.custom, {}), review_notes: parseJson(before.review_notes, []) };
        const d = diff(b, c);
        if ('name_norm' in d.after) sameName(c, input);
        // تصحيح تاريخ آخر ترقية (الدرجة نفسها، والفرق أقل من سنة): الاستثناء من الدورات يبقى للدورة نفسها
        if ('last_promotion_date' in d.after && !('grade' in d.after) && before.last_promotion_date && c.last_promotion_date && Math.abs(Date.parse(c.last_promotion_date) - Date.parse(before.last_promotion_date)) < 365 * 86400000)
          db.run('UPDATE course_waivers SET cycle=? WHERE employee_id=? AND cycle=? AND cancelled=0', c.last_promotion_date, input.id, before.last_promotion_date);
        if (!rawInput.section_from && 'section' in d.after) correctMove(db, input.id, c.section);
        if (rawInput.section_from && 'section' in d.after) recordMove(db, UserError, input.id, before.section, c.section, rawInput.section_from);
        if (PROMO_SENSITIVE.some(k => k in d.after && d.before[k] != null) && !cleanSpaces(reason))
          throw new UserError('تعديل الدرجة أو تاريخ آخر ترقية يدوياً يتطلب سبباً (لتسجيل ترقية استعمل شاشة الترقية)');
        if ('first_x_date' in d.after) keepAnchor('employee', input.id, d.before.first_x_date ?? null, rawInput.first_x_effective);
        if ('responsibility' in d.after || ['full_name', 'title', 'raw_title'].some(k => k in d.after && d.before[k] != null)) keepEmployee(db, input.id);
        if (d.changed) {
          db.run(`UPDATE employees SET ${EMP_COLS.map(k => k + '=?').join(',')},custom=?,review_notes=?,updated_at=? WHERE id=?`, ...rowToDb(c), nowTs(), input.id);
          logAudit(db, { entity: 'employee', entity_id: input.id, action: 'update', before: d.before, after: d.after, reason });
        }
        return input.id;
      }, input.id ? [input.id] : []);
    } catch (e) { throw friendly(e); }
  }

  function changeGroup(id, grp, fromDate, reason) {
    try {
      return guardSwaps(() => {
        const hist = db.all('SELECT * FROM employee_groups WHERE employee_id=? ORDER BY id', id);
        const emp0 = db.get('SELECT hire_date FROM employees WHERE id=?', id);
        if (!emp0) throw new UserError('الموظف غير موجود');
        if (emp0.hire_date && isValidISO(fromDate) && fromDate < emp0.hire_date) throw new UserError('تاريخ سريان المجموعة قبل تاريخ التعيين');
        let plan; try { plan = planGroupChange(hist, grp, fromDate); } catch (e) { throw new UserError(e.message); }
        if (plan.close) db.run('UPDATE employee_groups SET to_date=? WHERE id=?', plan.close.to_date, plan.close.id);
        db.run('INSERT INTO employee_groups(employee_id,grp,from_date,to_date) VALUES (?,?,?,NULL)', id, plan.open.grp, plan.open.from_date);
        logAudit(db, { entity: 'employee', entity_id: id, action: 'group-change', before: { group: hist.find(h => h.to_date == null)?.grp ?? null }, after: { group: grp, from: fromDate }, reason });
        return true;
      }, [id]);
    } catch (e) { throw friendly(e); }
  }

  // يلغي آخر نقل بين المجموعتين كأنه لم يحدث: نقل أُدخل خطأً، قادماً كان أو سارياً
  function undoGroupChange(id) {
    return guardSwaps(() => {
      const [last, prev] = db.all('SELECT * FROM employee_groups WHERE employee_id=? ORDER BY id DESC LIMIT 2', id);
      if (!prev || last.to_date != null) throw new UserError('لا يوجد نقل لإلغائه');
      db.run('DELETE FROM employee_groups WHERE id=?', last.id);
      db.run('UPDATE employee_groups SET to_date=NULL WHERE id=?', prev.id);
      logAudit(db, { entity: 'employee', entity_id: id, action: 'group-undo', before: { group: last.grp, from: last.from_date }, after: { group: prev.grp } });
      return true;
    }, [id]);
  }

  // from: تاريخ سريان الإخفاء (الافتراضي اليوم)، وnull = سجل خاطئ يُخفى من كل الاستمارات
  function setHidden(id, hidden, reason, from) {
    const since = hidden && from !== null && from !== '' ? from ?? todayISO() : null;
    if (since && !isValidISO(since)) throw new UserError('تاريخ الإخفاء غير صالح');
    return guardSwaps(() => {
      const b = db.get('SELECT is_hidden FROM employees WHERE id=?', id);
      if (!b) throw new UserError('الموظف غير موجود');
      db.run('UPDATE employees SET is_hidden=?, hidden_from=?, updated_at=? WHERE id=?', flag(hidden), since, nowTs(), id);
      // عاد إلى الظهور ومسؤوليته صارت لغيره: تسقط عنه
      const role = hidden ? null : db.get('SELECT responsibility r FROM employees WHERE id=?', id).r;
      if (role && db.get(`SELECT 1 x FROM employees WHERE responsibility=? AND ${SERVING('employees')} AND id<>?`, role, id)) {
        keepEmployee(db, id); db.run('UPDATE employees SET responsibility=NULL WHERE id=?', id);
        logAudit(db, { entity: 'employee', entity_id: id, action: 'update', before: { responsibility: role }, after: { responsibility: null }, reason: 'المسؤولية صارت لغيره' });
      }
      logAudit(db, { entity: 'employee', entity_id: id, action: hidden ? 'hide' : 'unhide', before: { is_hidden: b.is_hidden }, after: { is_hidden: flag(hidden), hidden_from: since }, reason });
      return true;
    }, [id]);
  }

  const empSelect = () => `SELECT e.*, t.name track_name, s.name specialty_name, s.institute institute, l.name ladder_name,
    ${GROUP()} grp, ${SECTION()} section_today, ${STARTED()} started, (SELECT grp FROM employee_groups g WHERE g.employee_id=e.id AND g.to_date IS NULL) next_grp,
    (SELECT status FROM ladder_rows r WHERE r.ladder_id=e.ladder_id AND r.grade=e.grade) row_status
    FROM employees e LEFT JOIN tracks t ON t.id=e.track_id LEFT JOIN specialties s ON s.id=e.specialty_id LEFT JOIN ladders l ON l.id=e.ladder_id`;

  function decorate(e) {
    return { ...e, custom: parseJson(e.custom, {}), review_notes: parseJson(e.review_notes, []), missing: missingFields(e) };
  }

  function listEmployees(f = {}) {
    let rows = db.all(empSelect()).map(decorate).map(e => ({ ...e, section: e.section_today, next_section: e.section }));
    const today = todayISO(); // الإخفاء بتاريخ قادم لا يسري قبل موعده
    if (!f.includeHidden) rows = rows.filter(e => !e.is_hidden || e.hidden_from > today);
    if (f.servingOn) rows = rows.filter(e => servingOn(e, f.servingOn));
    if (f.track_id) rows = rows.filter(e => e.track_id === Number(f.track_id));
    if (f.group) rows = rows.filter(e => e.grp === f.group);
    if (f.section) rows = rows.filter(e => e.section === f.section);
    if (f.status) rows = rows.filter(e => e.status === f.status);
    // في الخدمة اليوم: من تنتهي خدمته بتاريخ قادم باقٍ حتى آخر يوم له
    if (f.inService) rows = rows.filter(e => e.status === 'active' || (e.status_end_date && e.status_end_date >= today));
    if (f.started) rows = rows.filter(e => e.started);
    if (f.title_group) rows = rows.filter(e => titleGroup(e.title || e.raw_title) === f.title_group);
    if (f.q) {
      // كل كلمة على حدة: «احمد كريم» يجد «احمد جاسم كريم»
      const words = nameKey(f.q).split(' ').filter(Boolean), digits = String(f.q).replace(/[\s\-()+]/g, '');
      const phone = /^\d{4,}$/.test(digits) ? digits.replace(/^(00)?964|^0/, '') : null;
      rows = rows.filter(e => {
        const text = `${e.name_norm} ${nameKey(e.title || '')} ${nameKey(e.raw_title || '')} ${(e.employee_no || '').toLowerCase()} ${e.staff_no || ''}`;
        return words.every(w => text.includes(w)) || (phone && (e.phone || '').includes(phone));
      });
    }
    if (f.sort === 'staff' || f.sort === 'title') { // ترتيب القائمة الرسمية، أو فئات العناوين
      const wajbas = new Map(db.all(`SELECT e.id, ${WAJBA()} wajba FROM employees e`).map(w => [w.id, w.wajba]));
      rows = rows.map(e => ({ ...e, name: e.full_name, wajba: wajbas.get(e.id) ?? null })).sort(compareStaff(compareArabic));
      if (f.sort === 'title') rows.sort((a, b) => compareTitles(a.title || a.raw_title, b.title || b.raw_title));
      return f.desc ? rows.reverse() : rows;
    }
    const key = f.sort || 'name';
    const get = { name: e => e.full_name, grade: e => e.grade ?? 99, group: e => e.grp || '', status: e => e.status }[key] || (e => e.full_name);
    rows.sort((a, b) => { const x = get(a), y = get(b); return (typeof x === 'number' ? x - y : compareArabic(x, y)) || compareArabic(a.full_name, b.full_name); });
    if (f.desc) rows.reverse();
    return rows;
  }

  function getEmployee(id) {
    const e = db.get(`${empSelect()} WHERE e.id=?`, id);
    if (!e) throw new UserError('الموظف غير موجود');
    return {
      ...decorate(e),
      groups: db.all('SELECT * FROM employee_groups WHERE employee_id=? ORDER BY id', id),
      wajbas: db.all('SELECT * FROM employee_wajbas WHERE employee_id=? ORDER BY id', id),
      section_moves: movesOf(db, id),
      audit: db.all("SELECT * FROM audit_log WHERE entity='employee' AND entity_id=? ORDER BY id DESC LIMIT 100", String(id))
    };
  }

  // ---------- الاستيراد ----------
  function importIndex() {
    const cat = getCatalog();
    return { index: buildTitleIndex(cat.ladders, cat.specialties), cat };
  }

  function enrichCandidate(c, cat) {
    const t = cat.tracks.find(x => x.id === c.track_id), l = cat.ladders.find(x => x.id === c.ladder_id), s = cat.specialties.find(x => x.id === c.specialty_id);
    return { ...c, track_name: t?.name, ladder_name: l?.name, specialty_name: s?.name ?? null };
  }

  let lastTables = null;
  function planFor(tables, groups) {
    const { index, cat } = importIndex();
    const existing = db.all('SELECT e.name_norm, (SELECT grp FROM employee_groups g WHERE g.employee_id=e.id AND g.to_date IS NULL) grp FROM employees e');
    const plan = planImport({ tables, existing, index, rules: { ...rules, group_by_table_index: groups } });
    plan.rows.forEach(r => { r.candidates = r.candidates.map(c => enrichCandidate(c, cat)); });
    plan.token = ++planSeq;
    lastPlan = plan;
    plan.tableCount = tables.length;
    plan.tables = tables.map((t, i) => ({ index: i, rows: t.length, group: groups[String(i)] || '' }));
    return plan;
  }
  function importPreviewBuffer(buffer) {
    lastTables = parseDocxTables(buffer);
    return planFor(lastTables, rules.group_by_table_index || {});
  }
  // يعيد المعاينة بعد تغيير مجموعة كل جدول ('' = تجاهل الجدول). لا يحفظ شيئاً
  function importRegroup(token, groups) {
    if (!lastPlan || lastPlan.token !== token) throw new UserError('انتهت صلاحية المعاينة، أعد قراءة الملف');
    const clean = {};
    lastTables.forEach((_, i) => {
      const g = (groups || {})[String(i)];
      if (g && !GROUPS.includes(g)) throw new UserError('مجموعة غير صالحة');
      if (g) clean[String(i)] = g;
    });
    return planFor(lastTables, clean);
  }
  const importPreviewFile = file => importPreviewBuffer(fs.readFileSync(file));

  // choices: { [rowId]: رقم المرشح | 'none' } . الصفوف المتطابقة تأخذ المرشح الأول تلقائياً
  function importCommit(token, choices = {}) {
    if (!lastPlan || lastPlan.token !== token) throw new UserError('انتهت صلاحية المعاينة، أعد قراءة الملف');
    const plan = lastPlan;
    let created = 0, skipped = 0;
    try {
      db.tx(() => {
        const exist = new Set(db.all('SELECT e.name_norm, (SELECT grp FROM employee_groups g WHERE g.employee_id=e.id AND g.to_date IS NULL) grp FROM employees e').map(e => `${e.name_norm}|${e.grp}`));
        for (const r of plan.rows) {
          const key = `${r.name_norm}|${r.group}`;
          if (r.action !== 'create' || exist.has(key)) { skipped++; continue; }
          const ch = choices[r.id];
          let cand = null;
          if (r.match === 'matched') cand = ch === 'none' ? null : r.candidates[Number.isInteger(ch) ? ch : 0];
          else if (Number.isInteger(ch)) cand = r.candidates[ch] || null;
          const notes = [];
          if (cand) notes.push(`الدرجة والعنوان مستنتجان من العنوان المستورد "${r.raw_title}": يحتاج تأكيد`);
          else notes.push(`العنوان المستورد "${r.raw_title}" لم يُحسم: اختر المسار والدرجة يدوياً`);
          if (r.employment_hint) notes.push('نوع التوظيف مستنتج من العنوان: يحتاج تأكيد');
          const { errors, clean } = validateEmployee({
            full_name: r.name, raw_title: r.raw_title,
            track_id: cand?.track_id, specialty_id: cand?.specialty_id, ladder_id: cand?.ladder_id, grade: cand?.grade,
            title: cand ? cand.title : r.expanded_title, title_source: 'import',
            grade_confirm: cand ? 'needs_confirm' : 'confirmed', employment_type: r.employment_hint, review_notes: notes
          });
          if (errors.length) throw new UserError(`${r.name}: ${errors.join('؛ ')}`);
          insertEmployee(clean, r.group, null, 'import', 'استيراد من ملف Word');
          exist.add(key); created++;
        }
        logAudit(db, { entity: 'import', entity_id: String(token), action: 'import', after: { created, skipped } });
      });
    } catch (e) { throw friendly(e); }
    lastPlan = null;
    return { created, skipped };
  }

  // ---------- PIN ----------
  const pinStatus = () => (requireLogin && !authed ? { enabled: true, locked: true } : sealed ? { enabled: false, locked: true, sealed } : { enabled: !!getSetting('pin'), locked });
  function unlock(pin) {
    const stored = getSetting('pin');
    if (!stored) { locked = false; role = 'editor'; return true; }
    const blockedUntil = Number(getSetting('pin_block_until') || 0);
    if (Date.now() < blockedUntil) throw new UserError(`محاولات كثيرة، انتظر ${Math.ceil((blockedUntil - Date.now()) / 1000)} ثانية`);
    const viewer = getSetting('viewer_pin');
    const as = verifyPin(pin, stored) ? 'editor' : viewer && verifyPin(pin, viewer) ? 'viewer' : null;
    if (as) { db.tx(() => { setSetting('pin_fail', '0'); setSetting('pin_block_until', '0'); }); locked = false; role = as; return true; }
    // العدّاد دائم في القاعدة؛ كل 5 إخفاقات تأخير يتضاعف (30ث، 60ث، ... حتى 15 دقيقة) — القرار 37
    const fails = Number(getSetting('pin_fail') || 0) + 1;
    db.tx(() => {
      setSetting('pin_fail', String(fails));
      if (fails % 5 === 0) setSetting('pin_block_until', String(Date.now() + Math.min(30 * 2 ** (fails / 5 - 1), 900) * 1000));
    });
    throw new UserError('رمز PIN غير صحيح');
  }
  function setPin(pin, current) {
    const stored = getSetting('pin');
    if (stored && !verifyPin(current, stored)) throw new UserError('الرمز الحالي غير صحيح');
    const bad = validatePinFormat(pin); if (bad) throw new UserError(bad);
    if (getSetting('viewer_pin') && verifyPin(pin, getSetting('viewer_pin'))) throw new UserError('رمز التعديل يجب أن يختلف عن رمز المشاهدة');
    db.tx(() => { setSetting('pin', hashPin(pin)); logAudit(db, { entity: 'settings', entity_id: 'pin', action: stored ? 'pin-change' : 'pin-set' }); });
    return true;
  }
  function removePin(current) {
    const stored = getSetting('pin'); if (!stored) return true;
    if (!verifyPin(current, stored)) throw new UserError('الرمز الحالي غير صحيح');
    db.tx(() => { db.run("DELETE FROM settings WHERE key IN ('pin','viewer_pin')"); logAudit(db, { entity: 'settings', entity_id: 'pin', action: 'pin-remove' }); });
    return true;
  }
  // رمز المشاهدة: لا يعمل إلا مع رمز التعديل، ولا يضبطه إلا من يعرف رمز التعديل
  function setViewerPin(pin, current) {
    const stored = getSetting('pin');
    if (!stored) throw new UserError('فعّل رمز التعديل (PIN) أولاً');
    if (!verifyPin(current, stored)) throw new UserError('الرمز الحالي غير صحيح');
    const bad = validatePinFormat(pin); if (bad) throw new UserError(bad);
    if (verifyPin(pin, stored)) throw new UserError('رمز المشاهدة يجب أن يختلف عن رمز التعديل');
    db.tx(() => { setSetting('viewer_pin', hashPin(pin)); logAudit(db, { entity: 'settings', entity_id: 'viewer_pin', action: 'update' }); });
    return true;
  }
  function removeViewerPin(current) {
    if (!verifyPin(current, getSetting('pin'))) throw new UserError('الرمز الحالي غير صحيح');
    db.tx(() => { db.run("DELETE FROM settings WHERE key='viewer_pin'"); logAudit(db, { entity: 'settings', entity_id: 'viewer_pin', action: 'update' }); });
    return true;
  }
  const lock = () => { if (requireLogin) { if (authed && !sealed) logAudit(db, { entity: 'login', entity_id: userName, action: 'lock' }); authed = false; userName = null; applyActor(); } else if (getSetting('pin')) { locked = true; userName = null; applyActor(); } return true; };

  // ---------- النسخ الاحتياطي والتصدير والاستعادة ----------
  const backupNow = (password) => {
    if (password) deriveStored(password); // تحقق مبكر من كلمة السر قبل إنشاء أي ملف
    let f = createBackup(db, backupDir, 'manual', { plain: !!password });
    if (password) { // تشفير اختياري: يُحذف الأصل غير المشفّر
      const enc = f + '.enc';
      try { encryptFile(f, enc, { password }); } catch (e) { fs.rmSync(enc, { force: true }); throw e; } finally { fs.rmSync(f, { force: true }); }
      f = enc;
    }
    logAudit(db, { entity: 'backup', entity_id: path.basename(f), action: password ? 'backup-encrypted' : 'backup' });
    return path.basename(f);
  };
  const backups = () => listBackups(backupDir);
  // النسخ اليدوية فقط: التلقائية تُدار وحدها، ونسخ ما قبل الترحيل والاستعادة أمان
  function deleteBackup(name) {
    const b = backups().find(x => x.name === path.basename(String(name || ''))); if (!b) throw new UserError('النسخة غير موجودة في مجلد النسخ');
    if (b.kind !== 'manual') throw new UserError('تُحذف النسخ اليدوية فقط');
    fs.rmSync(path.join(backupDir, b.name));
    logAudit(db, { entity: 'backup', entity_id: b.name, action: 'backup-delete' });
    return true;
  }

  // تشفير النسخ التلقائية (اختياري، القرار 36). current مطلوبة للتغيير أو التعطيل
  const getBackupEncryption = () => ({ enabled: !!getSetting('backup_key'), byDb: !!getSetting('db_key') });
  function setBackupPassword(password, current) {
    const stored = getSetting('backup_key');
    if (stored && !matchesStored(current, stored)) throw new UserError('كلمة سر النسخ الحالية غير صحيحة');
    const next = password ? deriveStored(password) : null;
    db.tx(() => {
      if (next) setSetting('backup_key', next); else db.run("DELETE FROM settings WHERE key='backup_key'");
      logAudit(db, { entity: 'settings', entity_id: 'backup_key', action: 'update', before: { enabled: !!stored }, after: { enabled: !!next } });
    });
    return true;
  }

  function exportData() {
    const tables = {};
    for (const { name } of db.all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('employee_photos','employee_attachments') ORDER BY name")) {
      tables[name] = name === 'settings' ? db.all("SELECT * FROM settings WHERE key NOT IN ('pin','viewer_pin','pin_fail','pin_block_until','backup_key','db_key','login_users') ORDER BY key") : db.all(`SELECT * FROM ${name} ORDER BY ${name === 'training_participants' ? 'rowid' : 'id'}`);
    }
    return { meta: { app: 'hr-manager', exported_at: nowTs(), user_version: db.userVersion(), warning: PRIVACY_WARNING, excluded: 'الصور والمرفقات وكلمات السر غير مشمولة في هذا الملف. النسخة الاحتياطية تشملها.' }, tables };
  }
  function exportJsonToFile(file) { fs.writeFileSync(file, JSON.stringify(exportData(), null, 2), 'utf8'); return file; }

  // الحركات التي ليست في النسخة المستعادة تُضاف إلى سجلها، إن كانت النسخة من القاعدة نفسها (أول سطر متطابق)
  const LOG_COLS = 'ts, entity, entity_id, action, before, after, reason, actor';
  function keepLog(log) {
    const now = db.all(`SELECT ${LOG_COLS} FROM audit_log ORDER BY id`), key = r => JSON.stringify(Object.values(r));
    if (!log.length || !now.length || key(log[0]) !== key(now[0])) return;
    const have = new Set(now.map(key));
    db.tx(() => {
      for (const r of log) if (!have.has(key(r))) db.run(`INSERT INTO audit_log(${LOG_COLS}) VALUES (?,?,?,?,?,?,?,?)`, ...Object.values({ ...r, reason: `[قبل الاستعادة] ${(r.reason || '').replace('[قبل الاستعادة] ', '')}`.trim() }));
    });
  }

  function restoreFromPath(file, password) {
    if (!fs.existsSync(file)) throw new UserError('ملف النسخة غير موجود');
    if (file.endsWith('.enc')) { // فك التشفير إلى ملف مؤقت ثم استعادة عادية
      const tmp = path.join(dataDir, `restore-${process.pid}.tmp.db`);
      try { openBackupFile(file, tmp, password); return restoreFromPath(tmp); }
      finally { fs.rmSync(tmp, { force: true }); }
    }
    let info; try { info = validateBackupFile(file); } catch (e) { throw new UserError('النسخة غير صالحة: ' + e.message); }
    if (info.userVersion > latestVersion()) throw new UserError('النسخة أحدث من هذا البرنامج');
    const previous = createBackup(db, backupDir, 'pre-restore');
    const curPin = getSetting('pin'), curExt = getSetting('ext_backup_dir'), curKey = getSetting('backup_key'), curDbKey = getSetting('db_key'), curUsers = getSetting('login_users'), curViewer = getSetting('viewer_pin'), rollbackKey = backupKey(db); // إعدادات هذا الجهاز تغلب ما في النسخة
    const log = db.all(`SELECT ${LOG_COLS} FROM audit_log ORDER BY id`);
    let replaced = false;
    db.close();
    try { replaceFileAtomic(file, dbPath); replaced = true; open(); }
    catch (e) { // النسخة تعذّر فتحها أو ترحيلها: نعيد البيانات السابقة
      try { db.close(); } catch { /* أُغلقت */ }
      if (!replaced) { /* لم يُستبدل شيء: البيانات في مكانها */ }
      else if (previous.endsWith('.enc')) {
        const plain = path.join(dataDir, `restore-${process.pid}.tmp.db`);
        try { decryptFile(previous, plain, { stored: rollbackKey }); replaceFileAtomic(plain, dbPath); } finally { fs.rmSync(plain, { force: true }); }
      } else replaceFileAtomic(previous, dbPath);
      open(); locked = false;
      throw new UserError('تعذّرت الاستعادة وأُعيدت البيانات السابقة كما كانت: ' + (systemMessage(e) || e.message));
    }
    if (curPin) setSetting('pin', curPin); else db.run("DELETE FROM settings WHERE key='pin'");
    if (curViewer) setSetting('viewer_pin', curViewer); else db.run("DELETE FROM settings WHERE key='viewer_pin'");
    if (curExt) setSetting('ext_backup_dir', curExt); else db.run("DELETE FROM settings WHERE key='ext_backup_dir'");
    if (curDbKey) setSetting('db_key', curDbKey); else db.run("DELETE FROM settings WHERE key='db_key'");
    if (curUsers) setSetting('login_users', curUsers); else db.run("DELETE FROM settings WHERE key='login_users'");
    keepLog(log);
    if (curKey) setSetting('backup_key', curKey); else db.run("DELETE FROM settings WHERE key='backup_key'"); // كلمة نسخ حاسبة أخرى لا تنتقل، ولا يُعطَّل التشفير بصمت بسبب الاستعادة
    locked = false; // المستخدم مصادَق عليه أصلاً
    logAudit(db, { entity: 'backup', entity_id: path.basename(file), action: 'restore' });
    lastPlan = null;
    return true;
  }
  function restoreBackup(name, password) {
    const base = path.basename(name);
    if (!backups().some(b => b.name === base)) throw new UserError('النسخة غير موجودة في مجلد النسخ');
    return restoreFromPath(path.join(backupDir, base), password);
  }

  const listAudit = ({ entity, entity_id, limit = 200 } = {}) => {
    const w = [], p = [];
    if (entity) { w.push('entity=?'); p.push(entity); }
    if (entity_id != null) { w.push('entity_id=?'); p.push(String(entity_id)); }
    return db.all(`SELECT * FROM audit_log ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`, ...p, Math.min(Number(limit) || 200, 1000));
  };

  const appInfo = () => (requireLogin && !authed ? { locked: true } : sealed ? { sealed, locked: true, pinEnabled: false, dbPath, backupDir } : { driver: db.driverName, dbPath, backupDir, schemaVersion: db.userVersion(), locked, pinEnabled: !!getSetting('pin'), login: requireLogin, admin: requireLogin ? adminName() : null, version: require('../../package.json').version.replace(/\.0$/, ''), userName, role, viewerEnabled: !!getSetting('viewer_pin'), sealed, warning: backupKey(db) ? PRIVACY_WARNING_ENC : PRIVACY_WARNING });

  const monthly = createMonthlyBackup({ getDb: () => db, UserError, dataDir });

  function shutdown() {
    if (!db || db.closed) return;
    monthly.runMonthlyBackup();
    try { createBackup(db, backupDir, 'exit'); } catch (e) { logError('exit backup failed', e); }
    const key = getSetting('db_key');
    db.close();
    // عند فشل التشفير يبقى hr.db كما هو فلا تضيع بيانات
    if (key) { try { vault.seal(key, accounts.users); } catch (e) { logError('seal failed', e); } } else vault.remove();
  }

  const bundled = createBundled({ initialDir, dataDir, getDb: () => db, UserError, friendly, insertEmployee, getSetting, setSetting, nowTs, backup: () => createBackup(db, backupDir, 'pre-restore'), assignWajba: (...a) => phase2.assignWajba(...a) });
  if (!sealed) { open(); if (initial) { bundled.markDone(); logAudit(db, { entity: 'backup', entity_id: 'بيانات مضمّنة في ملف التثبيت', action: 'restore' }); } }

  // واجهة عامة: كل الدوال محروسة بالقفل عدا المذكورة
  // runMonthlyBackup تستدعيها العملية الرئيسية فقط (ليست في قائمة الواجهة) وتعمل حتى مع القفل
  const open_ = new Set(['appInfo', 'pinStatus', 'unlock', 'openVault', 'runMonthlyBackup']);
  const openSealed = new Set(['restoreLatest', 'appInfo', 'pinStatus', 'openVault', 'authStatus', 'login', 'recoverLogin', 'setupLogin']);
  // قبل الدخول. النسخ الخارجي وهو مقفل: فقط إن كانت النسخة ستُشفَّر
  const preLogin = new Set([...openSealed]);
  const features = createFeatures({ getDb: () => db, UserError });
  const phase2 = createPhase2({ getDb: () => db, UserError, isOn: features.isOn, checkAdmin });
  const phase3 = createPhase3({ getDb: () => db, UserError });
  keepAnchor = phase2.keepAnchor;
  guardSwaps = phase2.guardSwaps;
  const { keepAnchor: _internalOnly, guardSwaps: _internalGuard, settleRoles: _daily, ...phase2Api } = phase2;
  const attachments = createAttachments({ getDb: () => db, UserError });
  const activities = createActivities({ getDb: () => db, UserError });
  const evals = createEvals({ getDb: () => db, UserError });
  const extras = createExtras({ incrementReport: phase3.incrementReport, getEvalText: evals.getEvalText, activityReport: activities.activityReport, getDb: () => db, UserError, saveEmployee, listEmployees, saveLeave: phase2.saveLeave, cancelLeave: phase2.cancelLeave, promotionReport: phase3.promotionReport, getExternalBackup: monthly.getExternalBackup, getDigits: phase2.getDigits, guardSwaps: phase2.guardSwaps });
  const photos = createPhotos({ getDb: () => db, UserError });
  const impl = {
    restoreLatest, authStatus, setupLogin, login, recoverLogin, listUsers, addUser, removeUser, resetUserPassword, updateMe, newRecovery,
    openVault, getDbEncryption, setDbPassword,
    appInfo, pinStatus, unlock, setPin, removePin, setViewerPin, removeViewerPin, lock,
    getCatalog, saveTrack, saveLadder, saveLadderRow, saveSpecialty, saveCustomFieldDef, createTrackFull,
    listEmployees, getEmployee, saveEmployee, changeGroup, undoGroupChange, setHidden,
    importPreviewBuffer, importPreviewFile, importRegroup, importCommit,
    ...phase2Api, ...extras, ...attachments, ...activities,
    getFeatures: features.getFeatures, listFeatures: () => features.listFeatures().filter(f => !requireLogin || f.key !== 'userName'),
    setFeature: (key, value) => { features.setFeature(key, value); applyActor(); return true; },
    setUserName, getUserName, checkLastBackup,
    ...createAuditView({ getEvalText: evals.getEvalText, getDb: () => db, UserError, getDigits: phase2.getDigits }),
    ...phase3,
    ...createTraining({ getDb: () => db, UserError }),
    ...evals,
    ...photos,
    ...monthly,
    ...createEmployeeReport({ getDb: () => db, UserError, getEmployee, getEmployeeFile: phase3.getEmployeeFile, getEvalText: evals.getEvalText, getDigits: phase2.getDigits, photos }),
    backupNow, backups, deleteBackup, getBackupEncryption, setBackupPassword, exportData, exportJsonToFile, restoreFromPath, restoreBackup, listAudit
  };
  // المسموح لرمز المشاهدة: قراءة وطباعة فقط. كل دالة غير مذكورة هنا مرفوضة (ومنها أي دالة تضاف لاحقاً)
  const viewerCan = new Set([...open_, 'authStatus', 'login', 'lock', 'updateMe', 'getCapacity', 'formHtmlParts', 'setUserName', 'getUserName', 'getCatalog', 'listEmployees', 'getEmployee', 'getDigits', 'getFeatures', 'listFeatures', 'getWeekendStyle', 'getWeekendShading',
    'getPhotosEnabled', 'getEmployeePhoto', 'getAttachmentsEnabled', 'listAttachments', 'getAttachmentFile', 'getActivitiesEnabled', 'listActivityReasons', 'getActivitySheet', 'activityRepeats', 'listActivities', 'activitySummary', 'employeeActivity',
    'getOfficials', 'getDirectory', 'getRosterData', 'getHome', 'getRotation', 'buildForm', 'leaveWarnings', 'swapWarnings', 'formHtml', 'exportFormDocx', 'getEvalText', 'getEvalSheet', 'getEvalYears', 'evalHtml', 'evalDocument', 'evalFileName', 'exportEvalDocx', 'getPromotionSettings', 'previewLetter', 'listLetters', 'getEmployeeFile', 'promotionReport', 'incrementReport', 'incrementSchedule',
    'listTrainingCourses', 'getTrainingHome', 'getTrainingMarks', 'getAlerts', 'getReport', 'reportHtml', 'listSwaps', 'getEmployeeReport', 'employeeReportDocument', 'logEmployeeExport', 'logExport']);
  const directory = createDirectory({ getDb: () => db, UserError, listEmployees, getDigits: phase2.getDigits, getEvalText: evals.getEvalText });
  Object.assign(impl, { getCapacity: capacity.getCapacity });
  Object.assign(impl, createOfficials({ getDb: () => db, UserError, getFormText: () => phase2.getRosterData().text }));
  Object.assign(impl, { getBundledUpdate: bundled.preview, unlockBundledUpdate: bundled.unlock, applyBundledUpdate: bundled.apply, dismissBundledUpdate: bundled.dismiss });
  impl.getDirectory = directory.getDirectory; impl.setSection = directory.setSection; impl.cancelSectionMove = id => cancelMove(db, UserError, id);
  impl.reportHtml = (kind, q, o) => (kind === 'directory' ? directory.directoryHtml(q) : extras.reportHtml(kind, q, o));
  const api = {};
  let settledOn = null, settling = false;
  for (const [k, fn] of Object.entries(impl)) {
    api[k] = (...a) => { if (sealed && !openSealed.has(k)) { if (k === 'runMonthlyBackup') return false; throw new UserError('ملف البيانات مشفّر: أدخل كلمة السر'); }
      if (!authed && !preLogin.has(k)) { if (k === 'runMonthlyBackup') { if (!getSetting('db_key')) return false; } else throw new UserError('سجّل الدخول أولاً'); }
      if (locked && !open_.has(k)) throw new UserError('البرنامج مقفل: أدخل رمز PIN'); if (authed && role === 'viewer' && !viewerCan.has(k)) throw new UserError('صلاحيتك مشاهدة فقط');
      if (!settling && settledOn !== todayISO() && !preLogin.has(k) && !sealed && db && !db.closed) { settling = true; try { phase2.settleRoles(); settledOn = todayISO(); } catch (e) { logError('settle', e); } finally { settling = false; } }
      const start = Date.now();
      try { if (/^(restore|applyBundled)/.test(k)) settledOn = null; return fn(...a); }
      catch (e) { const sys = systemError(e); if (sys) { logError(k, e); throw sys; } throw e; }
      finally { capacity.noteTime(k, Date.now() - start); }
    };
  }
  // للعملية الرئيسية فقط: قياس الطباعة والتنبيه قبلها
  api.capacity = capacity;
  api.shutdown = shutdown;
  api._internal = { get db() { return db; }, dbPath, backupDir, rules };
  return api;
}

module.exports = { createApi, UserError };
