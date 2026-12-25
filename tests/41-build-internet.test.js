'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const path = require('node:path');

test('فحص الإنترنت قبل البناء: رد 429 تنبيه ومتابعة، وانقطاع الاتصال توقف', async t => {
  const srv = spawn(process.execPath, ['-e', "require('http').createServer((q,r)=>{r.statusCode=q.url==='/ok'?200:429;r.end('x')}).listen(0,'127.0.0.1',function(){console.log(this.address().port)})"]);
  t.after(() => srv.kill());
  const port = await new Promise(r => srv.stdout.once('data', d => r(String(d).trim())));
  const file = path.join(__dirname, '..', 'tools', 'build-windows.js');
  const go = url => spawnSync(process.execPath, ['-e', `require(${JSON.stringify(file)}).checkInternet([['X',${JSON.stringify(url)}]])`], { encoding: 'utf8' });
  const ok = go(`http://127.0.0.1:${port}/ok`), limited = go(`http://127.0.0.1:${port}/no`), dead = go('http://127.0.0.1:9/');
  assert.equal(ok.status, 0); assert.match(ok.stdout, /OK \(\d+ ms\)/);
  assert.equal(limited.status, 0); assert.match(limited.stderr, /HTTP 429/);
  assert.notEqual(dead.status, 0); assert.match(dead.stderr, /cannot reach X/);
});
