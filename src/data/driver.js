'use strict';
const fs = require('node:fs');

function loadDriver() {
  const forced = process.env.HR_DB_DRIVER;
  if (forced !== 'node:sqlite') {
    try { const B = require('better-sqlite3'); return { name: 'better-sqlite3', open: p => new B(p) }; }
    catch (e) {
      // في بيئة Electron (الإنتاج) لا تراجع صامت: نُظهر السبب الأصلي
      if (forced === 'better-sqlite3' || (process.versions && process.versions.electron)) {
        throw new Error('تعذر تحميل محرك قاعدة البيانات (better-sqlite3): ' + e.message + ' — أعد البناء من build-and-install.bat');
      }
    }
  }
  const { DatabaseSync } = require('node:sqlite');
  return { name: 'node:sqlite', open: p => new DatabaseSync(p) };
}

const norm = p => p.map(v => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
const plain = r => (r == null ? r : Object.assign({}, r));

class Db {
  constructor(raw, driverName, file) { this.raw = raw; this.driverName = driverName; this.file = file; this.depth = 0; this.closed = false; }
  exec(sql) { this.raw.exec(sql); }
  run(sql, ...p) { const r = this.raw.prepare(sql).run(...norm(p)); return { changes: Number(r.changes), lastId: Number(r.lastInsertRowid) }; }
  get(sql, ...p) { return plain(this.raw.prepare(sql).get(...norm(p))); }
  all(sql, ...p) { return this.raw.prepare(sql).all(...norm(p)).map(plain); }
  tx(fn) {
    const top = this.depth === 0, sp = `sp_${this.depth}`;
    this.exec(top ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${sp}`);
    this.depth++;
    try {
      const r = fn();
      this.depth--;
      this.exec(top ? 'COMMIT' : `RELEASE ${sp}`);
      return r;
    } catch (e) {
      this.depth--;
      try { this.exec(top ? 'ROLLBACK' : `ROLLBACK TO ${sp}; RELEASE ${sp}`); } catch { /* ignore */ }
      throw e;
    }
  }
  userVersion() { return Number(this.get('PRAGMA user_version').user_version); }
  vacuumInto(dest) {
    if (fs.existsSync(dest)) fs.unlinkSync(dest);
    this.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
  }
  close() { if (!this.closed) { this.closed = true; this.raw.close(); } }
}

function openDb(file) {
  const d = loadDriver();
  const db = new Db(d.open(file), d.name, file);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec('PRAGMA synchronous = FULL'); // أمان أعلى عند انقطاع الكهرباء (القرار 35)
  return db;
}

module.exports = { openDb, Db };
