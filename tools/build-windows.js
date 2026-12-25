'use strict';
// يبني مثبّت Windows ‏(x64) ثم يشغّل البرنامج المبني فعلياً ليتأكد أنه يعمل. يشغّله build-and-install.bat (يحتاج إنترنت).
// الإصدارات مثبّتة في package.json. ‏--update يجلب أحدثها ويثبّتها فيه إن نجح البناء.
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const path = require('node:path');
const { execSync, spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'release');
const PKG = path.join(ROOT, 'package.json');
const INITIAL = path.join(ROOT, 'seed', 'initial');
const STAGED = path.join(os.tmpdir(), `hr-data-${process.pid}`); // خارج المشروع حتى تنتهي الاختبارات
const LOCK = path.join(ROOT, 'package-lock.json');
const env = { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false', npm_config_update_notifier: 'false' };
for (const k of ['ELECTRON_RUN_AS_NODE', 'HR_DB_DRIVER', 'NODE_OPTIONS', 'NODE_ENV', 'PORTABLE_EXECUTABLE_DIR']) delete env[k];
// Node يقطع محاولة الاتصال بعد 250ms افتراضياً، فتفشل التنزيلات (ETIMEDOUT) على الإنترنت البطيء الاستجابة
const appEnv = { ...env };
Object.assign(env, { NODE_OPTIONS: '--network-family-autoselection-attempt-timeout=15000 --dns-result-order=ipv4first', npm_config_fetch_retries: '6', npm_config_fetch_timeout: '600000', npm_config_maxsockets: '6' });
const run = cmd => { console.log('\n> ' + cmd); execSync(cmd, { cwd: ROOT, stdio: 'inherit', env }); };
// أعطال الشبكة العابرة: ثلاث محاولات
const retry = cmd => { for (let i = 1; ; i++) { try { return run(cmd); } catch (e) { if (i === 3) throw new Error(`"${cmd}" failed 3 times. Check the internet connection (or company firewall) and run again.`); console.warn(`\nAttempt ${i} failed. Trying again...`); } } };
const step = (n, text) => console.log(`\n===== [${n}/6] ${text} =====`);
const readPkg = () => JSON.parse(fs.readFileSync(PKG, 'utf8'));

function checkComputer() {
  if (process.platform !== 'win32') throw new Error('This build script runs on Windows only.');
  if (process.arch === 'ia32') throw new Error('64-bit Windows and 64-bit Node.js are required.');
  if (Number(os.release().split('.')[0]) < 10) throw new Error('Windows 10 or Windows 11 is required.');
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 13)) throw new Error('Node.js 22.13 or newer is required. Current: ' + process.versions.node);
  if (ROOT.length > 110) throw new Error('The folder path is too long. Move the folder to a short path such as C:\\hr-app and run again.');
  const disk = fs.statfsSync(ROOT);
  if (disk.bavail * disk.bsize < 3 * 1024 ** 3) throw new Error('At least 3 GB of free disk space is required.');
}

// فحص سريع قبل التنزيل. يتوقف فقط إن لم يصل رد إطلاقاً؛ أي رد (حتى 403 أو 429) يعني أن الموقع يُوصل إليه، فتنبيه ومتابعة
const PROBE = "const t=Date.now();fetch(process.argv[1],{signal:AbortSignal.timeout(40000)}).then(async r=>{await r.arrayBuffer();console.log(r.ok?Date.now()-t+' ms':'HTTP '+r.status);process.exit(r.ok?0:2)}).catch(e=>{console.log(e.cause&&(e.cause.code||e.cause.message)||e.name);process.exit(1)})";
function checkInternet(sites = [['npm', 'https://registry.npmjs.org/-/ping'], ['GitHub', `https://github.com/electron/electron/releases/download/v${readPkg().devDependencies.electron}/SHASUMS256.txt`]]) {
  for (const [name, url] of sites) {
    let r;
    for (let i = 0; i < 3; i++) { r = spawnSync(process.execPath, ['-e', PROBE, url], { env, encoding: 'utf8' }); if (r.status === 0) break; }
    const text = (r.stdout || '').trim();
    if (r.status === 0) console.log(`Connection to ${name}: OK (${text})`);
    else if (r.status === 2) console.warn(`Connection to ${name}: answered with ${text}. Continuing...`);
    else throw new Error(`This internet connection cannot reach ${name} (${text}).\nConnect this computer to another internet connection, for example a mobile phone hotspot, then run again.`);
  }
}

const deps = () => { const p = readPkg(); return crypto.createHash('sha256').update(JSON.stringify([p.dependencies, p.devDependencies])).digest('hex').slice(0, 16); };
// قائمة إصدارات كل المكتبات (مع بصماتها) من أول بناء ناجح، خارج المشروع كي تستعملها النسخ التالية: محتوى البناء لا يتغير
const savedLock = () => path.join(process.env.LOCALAPPDATA || os.homedir(), 'hr-manager-build', `package-lock-${deps()}.json`);
const keepLock = () => { try { fs.mkdirSync(path.dirname(savedLock()), { recursive: true }); fs.copyFileSync(LOCK, savedLock()); } catch (e) { console.warn('The component list could not be saved: ' + e.message); } };
async function ask(question) {
  const rl = require('node:readline/promises').createInterface({ input: process.stdin, output: process.stdout });
  try { return (await rl.question(question)).trim(); } finally { rl.close(); }
}
const yes = async text => /^y/i.test(await ask(`\n${text}? [y/n]: `));
// توقيع npm على كل مكتبة. تعذّر الفحص = تنبيه، وتوقيع غير صحيح = توقف
function checkSignatures() {
  const r = spawnSync('npm audit signatures', { cwd: ROOT, env, encoding: 'utf8', shell: true }), text = `${r.stdout || ''}${r.stderr || ''}`;
  if (/invalid (registry )?signature|have been tampered/i.test(text)) throw new Error('A downloaded component has an invalid signature. Do not use this build.\n' + text.slice(-600));
  console.log(r.status === 0 ? 'Components signature check OK' : 'WARNING: the components signatures could not be checked.');
}

async function install(update) {
  // قفل قديم من نسخة سابقة كان يحتاج Git؛ يُعاد إنشاؤه
  if (fs.existsSync(LOCK) && fs.readFileSync(LOCK, 'utf8').includes('git+ssh')) fs.rmSync(LOCK);
  const flags = '--ignore-scripts --no-audit --no-fund';
  if (update) {
    retry(`npm install ${flags} --save-exact better-sqlite3@latest`);
    retry(`npm install ${flags} --save-exact --save-dev electron@latest electron-builder@latest @fontsource-variable/cairo@latest`);
    return;
  }
  if (!fs.existsSync(LOCK) && fs.existsSync(savedLock())) {
    fs.copyFileSync(savedLock(), LOCK);
    try { retry(`npm ci ${flags}`); return; } catch { fs.rmSync(LOCK, { force: true }); console.warn('The saved component list did not work. Downloading normally...'); }
  }
  // 1) الموقع الرسمي بذاكرة مؤقتة جديدة: لا تؤثر قائمة إصدارات قديمة على الجهاز ولا خادم وسيط
  const cache = path.join(os.tmpdir(), 'hr-npm-cache'); // يبقى عند الفشل كي لا يُعاد تنزيل ما اكتمل
  for (let i = 1; i <= 3; i++) {
    try { run(`npm install ${flags} --prefer-online --registry=https://registry.npmjs.org/ --cache="${cache}"`); }
    catch { console.warn(`\nAttempt ${i} failed. Trying again (finished downloads are kept)...`); continue; }
    try { fs.rmSync(cache, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* ملفات مؤقتة */ }
    return;
  }
  // 2) بموافقة المستخدم فقط: إصدارات أخرى غير التي فُحص بها البرنامج
  if (!(await yes('The exact component versions could not be downloaded. Use the closest available versions instead'))) throw new Error('Cancelled. Try again with another internet connection.');
  // إعدادات npm في هذا الجهاز، وأقرب إصدار متاح من السلسلة نفسها؛ ثم يُثبَّت ما نُزِّل فعلاً
  const original = fs.readFileSync(PKG), pkg = readPkg();
  const each = fn => { for (const k of ['dependencies', 'devDependencies']) for (const n of Object.keys(pkg[k])) pkg[k][n] = fn(n, pkg[k][n]); fs.writeFileSync(PKG, JSON.stringify(pkg, null, 2) + '\n'); };
  try {
    fs.rmSync(LOCK, { force: true });
    each((n, v) => v.split('.')[0] + '.x');
    retry(`npm install ${flags} --prefer-online`);
    each(n => JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules', n, 'package.json'), 'utf8')).version);
  } catch (e) { fs.writeFileSync(PKG, original); throw e; }
}

function copyFont() {
  const dir = path.join(ROOT, 'node_modules', '@fontsource-variable', 'cairo');
  for (const s of ['arabic', 'latin']) fs.copyFileSync(path.join(dir, 'files', `cairo-${s}-wght-normal.woff2`), path.join(ROOT, 'fonts', `cairo-${s}.woff2`));
  fs.copyFileSync(path.join(dir, 'LICENSE'), path.join(ROOT, 'fonts', 'Cairo-LICENSE.txt'));
}

function cleanOutput() {
  try { fs.rmSync(OUT, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); }
  catch (e) { throw new Error(`Cannot clean the "release" folder (${e.code}). Close the program and any window opened from that folder, then run again.`); }
}

// المثبّت يُنقل إلى حاسوب بلا إنترنت: كل ما يحتاجه البرنامج يجب أن يكون داخله
function checkOffline(dir) {
  const res = path.join(dir, 'resources');
  const need = ['app.asar', path.join('app.asar.unpacked', 'node_modules', 'better-sqlite3', 'prebuilds', 'win32-x64.node')];
  for (const f of need) if (!fs.existsSync(path.join(res, f))) throw new Error('Missing from the built program: ' + f);
  // مكتبة Visual C++ ليست موجودة في كل Windows: إن احتاجها المحرك ولم تُضمَّن يتوقف البناء
  const engine = fs.readFileSync(path.join(res, need[1])).toString('latin1');
  const dll = engine.match(/(?:vcruntime|msvcp)140(?:_1)?\.dll/i);
  if (dll && !fs.existsSync(path.join(dir, dll[0]))) throw new Error(`The database engine needs ${dll[0]}, which is not included. Send this message to the developer.`);
  console.log('Offline check OK: all program files are inside the EXE');
}

// الناتج ملف واحد في مجلد المشروع: يُنقل المثبّت إليه ويُحذف كل ما عداه من ملفات البناء
function keepOnlyInstaller(withData) {
  const isSetup = f => /^HR-Manager-Setup-.*\.exe$/i.test(f);
  const file = fs.existsSync(OUT) ? fs.readdirSync(OUT).find(isSetup) : null;
  if (!file) throw new Error('The installer file was not created.');
  const name = withData ? file.replace(/\.exe$/i, '-with-data.exe') : file;
  try {
    for (const old of fs.readdirSync(ROOT).filter(f => isSetup(f.replace(/\.sha256\.txt$/, '')))) fs.rmSync(path.join(ROOT, old), { maxRetries: 5, retryDelay: 300 });
    fs.copyFileSync(path.join(OUT, file), path.join(ROOT, name));
  } catch (e) { throw new Error(`Cannot replace the old Setup file (${e.code}). Close it if it is open, then run again. The new file is in the "release" folder.`); }
  try { fs.rmSync(OUT, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { console.warn('The temporary "release" folder could not be deleted. You can delete it yourself.'); }
  return name;
}

// يشغّل البرنامج المبني ببيانات مؤقتة: الواجهة وقاعدة البيانات وPDF
function checkBuiltApp(exe, data) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-check-')), result = path.join(dir, 'result.json');
  try {
    const r = spawnSync(exe, ['--self-test=' + result], { env: appEnv, timeout: 180000, stdio: 'ignore' });
    if (!fs.existsSync(result)) throw new Error('The built program did not start' + (r.error ? ': ' + r.error.message : ` (exit code ${r.status}).`) + ' An antivirus may be blocking it.');
    const info = JSON.parse(fs.readFileSync(result, 'utf8'));
    if (!info.ok) throw new Error('The built program failed its self-test: ' + info.error);
    if (JSON.stringify(info.included?.employees ?? !!info.included?.encrypted) !== JSON.stringify(data?.encrypted ? true : data?.employees ?? false)) throw new Error('The employees data inside the program does not match.');
    if (data) console.log('Employees data check OK' + (data.encrypted ? '' : `: ${data.employees} employees`));
    console.log(`Program check OK: Electron ${info.electron}, database, screen, PDF${info.font ? ', Cairo font' : ''}`);
  } finally { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* ملفات مؤقتة */ } }
}

// لم توجد في المكان المعتاد: يبحث ويسأل أي ملف يُضمَّن
async function askForData(searchData) {
  console.log('\nThe employees data is not in its usual place. Searching this computer (may take a few minutes)...');
  const drives = 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(l => l + ':\\').filter(d => fs.existsSync(d));
  const list = searchData(drives, path.dirname(os.homedir())).slice(0, 9);
  if (!list.length) throw new Error('No employees data was found on this computer.\n- If the employees are on another computer: make a backup there, create a folder named "data-to-include" here, put the backup file in it, then run again.\n- To build the program without data: run again and answer N.');
  console.log('\nFound:');
  list.forEach((x, i) => console.log(`  ${i + 1}) ${x.encrypted ? 'encrypted' : x.employees + ' employees'} | last change ${x.mtime.toLocaleString('en-GB')}\n     ${x.file}`));
  const rl = require('node:readline/promises').createInterface({ input: process.stdin, output: process.stdout });
  try {
    for (;;) {
      const n = Number((await rl.question(`\nType the number of the correct data (1-${list.length}) and press Enter, or 0 to cancel: `)).trim() || NaN);
      if (n === 0) throw new Error('Cancelled.');
      if (list[n - 1]) return list[n - 1].file;
    }
  } finally { rl.close(); }
}

// البيانات لا توضع مكشوفة داخل EXE: كلمة سر تُطلب مرة واحدة عند أول تشغيل على الحاسبة الجديدة
async function protectData(data) {
  const { encryptFile } = require('../src/data/crypt');
  console.log('\nThe employees data inside the EXE will be protected with a password.\nIt is asked once, when the program starts for the first time on a new computer.');
  for (;;) {
    const password = await ask('Type a password (8 or more English letters/numbers): ');
    if (!/^[\x21-\x7e]{8,}$/.test(password)) { console.log('Use 8 or more English letters or numbers, without spaces.'); continue; }
    if (await ask('Type it again: ') !== password) { console.log('The two passwords are different.'); continue; }
    const plain = path.join(STAGED, 'hr.db');
    encryptFile(plain, plain + '.enc', { password }); fs.rmSync(plain);
    return { encrypted: true, employees: data.employees };
  }
}

async function main() {
  const update = process.argv.includes('--update');
  step(1, 'Checking this computer');
  checkComputer();
  fs.rmSync(INITIAL, { recursive: true, force: true }); // بقايا بناء انقطع
  let data = null;
  if (process.argv.includes('--with-data')) {
    const { findData, searchData, prepareData } = require('./employee-data');
    const source = findData(ROOT) || await askForData(searchData);
    data = prepareData(source, STAGED);
    if (!data.encrypted) data = await protectData(data);
    console.log(`Employees data: ${data.encrypted ? 'encrypted file (its password will be needed on the new computer)' : data.employees + ' employees'}\n  from: ${source}\n  last change: ${fs.statSync(source).mtime.toLocaleString('en-GB')}`);
  }
  const before = fs.readFileSync(PKG);
  let testsFailed = false;
  try {
    step(2, 'Downloading components (first time takes several minutes)');
    checkInternet();
    await install(update);
    checkSignatures();
    copyFont();
    step(3, 'Running program tests');
    try { run('npm test'); } catch { testsFailed = true; }
    step(4, 'Building the EXE file');
    cleanOutput();
    if (data) fs.cpSync(STAGED, INITIAL, { recursive: true });
    retry('node node_modules/electron-builder/cli.js --win --x64 --publish never');
    step(5, 'Starting the built program to check it');
    const check = () => { checkOffline(path.join(OUT, 'win-unpacked')); checkBuiltApp(path.join(OUT, 'win-unpacked', readPkg().build.productName + '.exe'), data); };
    try { check(); }
    catch (e) { // إن لم يعمل فحص سلامة الملفات على هذا الجهاز يُبنى بدونه مع تنبيه، ولا يتوقف البناء
      console.warn(`\nThe check failed: ${e.message}\nBuilding once more without the file integrity option...`);
      cleanOutput();
      retry('node node_modules/electron-builder/cli.js --win --x64 --publish never -c.electronFuses.enableEmbeddedAsarIntegrityValidation=false -c.electronFuses.onlyLoadAppFromAsar=false');
      check();
      console.warn('\nWARNING: built without the file integrity option. Send this message to the developer.');
    }
  } catch (e) {
    if (update) fs.writeFileSync(PKG, before); // الإصدارات الجديدة لم تنجح: نعود إلى السابقة
    throw e;
  }
  step(6, 'Finished');
  keepLock();
  const file = keepOnlyInstaller(!!data);
  const sum = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, file))).digest('hex');
  fs.writeFileSync(path.join(ROOT, file + '.sha256.txt'), `${sum}  ${file}\r\n`);
  console.log(`\nSHA-256 (to check later that the file was not changed):\n  ${sum}`);
  console.log(`\n  ${file}  (${Math.round(fs.statSync(path.join(ROOT, file)).size / 1048576)} MB)\n`);
  console.log('This single file is the complete program. Copy it to any 64-bit Windows 10/11 computer.\nNo internet or Node.js is needed there.');
  if (data) console.log('\nIMPORTANT: this EXE contains employees personal data. Give it only to authorized people.');
  if (testsFailed) console.warn('\nWARNING: some program tests failed (see step 3). The EXE works, but send the test output to the developer before using it.');
}

if (require.main !== module) module.exports = { checkInternet };
else main()
  .catch(e => { console.error('\nBUILD FAILED: ' + e.message); process.exitCode = 1; })
  .finally(() => { for (const d of [INITIAL, STAGED]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }); // لا تبقى نسخة من البيانات في مجلد المشروع
