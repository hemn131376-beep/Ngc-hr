'use strict';
process.env.HR_DB_DRIVER = process.env.HR_DB_DRIVER || 'node:sqlite';
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createApi } = require('../src/data/api');
const ROOT = path.join(__dirname, '..');
const DOCX = path.join(__dirname, 'fixtures', 'employees.docx');
const dirs = [];
function newApi() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-test-'));
  dirs.push(d);
  return { api: createApi({ dataDir: d, seedDir: path.join(ROOT, 'seed') }), dir: d };
}
process.on('exit', () => dirs.forEach(d => { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* Windows: القاعدة ما زالت مفتوحة */ } }));
const sampleEmp = (o = {}) => ({ full_name: 'موظف تجريبي', group: 'morning', ...o });
module.exports = { newApi, DOCX, ROOT, sampleEmp };
