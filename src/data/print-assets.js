'use strict';
// الشعار والخط داخل ملف الطباعة: صفحة الطباعة لا تصل إلى ملفات البرنامج
const fs = require('node:fs'), path = require('node:path');
let assets = null;
const read = (...f) => { try { return fs.readFileSync(path.join(__dirname, '..', '..', ...f)); } catch { return null; } };
const getAssets = () => (assets ||= { logo: String(read('src', 'ui', 'logo.svg') || ''), fonts: ['arabic', 'latin'].map(k => read('fonts', `cairo-${k}.woff2`)).filter(b => b?.length).map(b => b.toString('base64')) });
module.exports = { getAssets };
