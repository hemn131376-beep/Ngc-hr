'use strict';
// جسر اختبار فقط: يخدم src/ ويحاكي window.hr عبر HTTP فوق نفس طبقة api الحقيقية. ليس جزءاً من التطبيق المحزَّم.
process.env.HR_DB_DRIVER = process.env.HR_DB_DRIVER || 'node:sqlite';
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { createApi } = require('../src/data/api');
const ROOT = path.join(__dirname, '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

// صورة مصطنعة (رسم هندسي) تقوم مقام حوار اختيار الصورة والمعالجة
const PHOTO = Buffer.from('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', 'base64');
// login: false = شاشة الدخول كما عند المستخدم. وإلا يدخل بحساب اختبار
const USER = { name: 'مستخدم الاختبار', password: 'test-1234' };
function start(port = 0, dataDir, { login = true } = {}) {
  const dir = dataDir || fs.mkdtempSync(path.join(os.tmpdir(), 'hr-ui-'));
  const api = createApi({ dataDir: dir, seedDir: path.join(ROOT, 'seed'), requireLogin: true });
  if (login) { const a = api.authStatus(); if (a.mode === 'setup') api.setupLogin(USER); else api.login(USER.name, USER.password); }
  const wrap = fn => { try { return { ok: true, data: fn() }; } catch (e) { return { ok: false, error: e.message, user: e.name === 'UserError' }; } };
  const srv = http.createServer((req, res) => {
    if (req.method === 'POST') {
      let body = ''; req.on('data', c => (body += c)); req.on('end', () => {
        const j = JSON.parse(body || '{}');
        let out;
        if (req.url === '/rpc') out = wrap(() => api[j.name](...j.args));
        else if (req.url === '/pick-photo') out = wrap(() => api.saveEmployeePhoto(j.id, PHOTO));
        else if (req.url === '/export-employee') out = wrap(() => { const d = api.employeeReportDocument(j.id, j.options); api.logEmployeeExport(j.id, j.options); return d.fileName; });
        else if (req.url === '/pick-attachment') out = wrap(() => api.addAttachment(j.id, 'أمر إداري 12.pdf', Buffer.from('%PDF-1.4 test %%EOF')));
        else if (req.url === '/pick-import') out = wrap(() => api.importPreviewFile(path.join(ROOT, 'tests/fixtures/employees.docx')));
        res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(out));
      }); return;
    }
    const p = path.join(ROOT, 'src', decodeURIComponent(req.url.split('?')[0]));
    if (!p.startsWith(path.join(ROOT, 'src')) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.statusCode = 404; return res.end('nf'); }
    res.setHeader('content-type', MIME[path.extname(p)] || 'application/octet-stream');
    let body = fs.readFileSync(p);
    if (p.endsWith('index.html')) { // الجسر فقط: نفس CSP الصارمة لكن connect-src 'self' للوصول إلى /rpc
      const csp = (/content="([^"]+)"/.exec(String(body)) || [])[1].replace("connect-src 'none'", "connect-src 'self'");
      res.setHeader('content-security-policy', csp);
      body = String(body).replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '');
    }
    res.end(body);
  });
  return new Promise(r => srv.listen(port, '127.0.0.1', () => r({ srv, api, url: `http://127.0.0.1:${srv.address().port}/ui/index.html`, close: () => { srv.close(); api.shutdown(); if (!dataDir) fs.rmSync(dir, { recursive: true, force: true }); } })));
}
// window.__look يحدد المظهر، وwindow.__freshLook = أول تشغيل. الافتراضي نمط ويندوز
const SHIM = `if (!window.__freshLook && !localStorage.getItem('hr-ui')) localStorage.setItem('hr-ui', JSON.stringify(window.__look || { style: 'win' }));
window.hr = {
  call: (name, ...args) => fetch('/rpc', { method: 'POST', body: JSON.stringify({ name, args }) }).then(r => r.json()),
  pickImport: () => fetch('/pick-import', { method: 'POST', body: '{}' }).then(r => r.json()),
  pickPhoto: id => fetch('/pick-photo', { method: 'POST', body: JSON.stringify({ id }) }).then(r => r.json()),
  exportEmployee: (id, options) => fetch('/export-employee', { method: 'POST', body: JSON.stringify({ id, options }) }).then(r => r.json()),
  zoom: async s => (window.__z = s === 'in' ? 125 : s === 'reset' ? 100 : window.__z || 100),
  preview: async () => ({ ok: true, data: true }), closePreview: async () => ({ ok: true, data: true }),
  exportForm: async () => ({ ok: true, data: null }), exportEval: async () => ({ ok: true, data: null }), exportAudit: async () => ({ ok: true, data: null }),
  exportReport: async () => ({ ok: true, data: null }), saveAttachment: async () => ({ ok: true, data: null }),
  pickAttachment: id => fetch('/pick-attachment', { method: 'POST', body: JSON.stringify({ id }) }).then(r => r.json()),
  pickBackupDir: async () => ({ ok: true, data: null }), pickRestore: async () => ({ ok: true, data: null }), exportJson: async () => ({ ok: true, data: null }), openWhatsApp: async () => ({ ok: true, data: true })
};`;
module.exports = { USER, PHOTO, start, SHIM };
