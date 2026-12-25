'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { newApi, sampleEmp } = require('./helpers');
function setup() {
  const { api } = newApi(), id = api.saveEmployee(sampleEmp());
  api.setPin('1111'); api.setViewerPin('2222', '1111'); api.lock();
  return { api, id };
}
const data = api => JSON.stringify(Object.entries(api.exportData().tables).filter(([k]) => k !== 'audit_log'));

test('رمز المشاهدة يقرأ ويطبع ولا يغيّر شيئاً', () => {
  const { api, id } = setup();
  api.unlock('1111'); const before = data(api); api.lock();
  api.unlock('2222');
  assert.equal(api.appInfo().role, 'viewer');
  assert.equal(api.listEmployees({}).length, 1);
  api.getHome('2026-12-22'); api.getRotation('2027-01-01', '2027-12-31'); api.getEmployeeFile(id); api.getAlerts('2026-12-22'); api.getRosterData();
  assert.ok(api.employeeReportDocument(id, {}).html); assert.ok(api.logEmployeeExport(id, {}));
  const denied = [() => api.saveEmployee({ id, full_name: 'غير' }), () => api.saveLeave({ employee_id: id, type: 'annual', from_date: '2026-01-01', to_date: '2026-01-02' }), () => api.setWajbaDate(1, '2027-01-01'), () => api.setHidden(id, true),
    () => api.setPin('3333', '1111'), () => api.removePin('1111'), () => api.setViewerPin('3333', '1111'), () => api.exportData(), () => api.backupNow(), () => api.restoreFromPath('x'), () => api.setFeature('userName', false), () => api.listAudit()];
  for (const f of denied) assert.throws(f, /مشاهدة فقط/, String(f));
  api.lock(); api.unlock('1111');
  assert.equal(api.appInfo().role, 'editor'); assert.equal(data(api), before);
});

test('ضوابط الرمزين', () => {
  const { api } = newApi();
  assert.throws(() => api.setViewerPin('2222'), /أولاً/);
  api.setPin('1111');
  assert.throws(() => api.setViewerPin('1111', '1111'), /يختلف/);
  assert.throws(() => api.setViewerPin('2222', '9999'), /غير صحيح/);
  api.setViewerPin('2222', '1111');
  assert.throws(() => api.setPin('2222', '1111'), /يختلف/);
  assert.equal(api.exportData().tables.settings.some(r => r.key === 'viewer_pin'), false);
  api.removePin('1111');
  assert.equal(api.appInfo().viewerEnabled, false);
});
