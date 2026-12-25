'use strict';
// «اللمسات الاحترافية»: مفعّلة افتراضياً عدا OFF_BY_DEFAULT، وتُغيَّر من الإعدادات
const { logAudit } = require('./audit');
const { FEATURES } = require('../domain/feature-labels');

const OFF_BY_DEFAULT = new Set(['totals']);

function createFeatures({ getDb, UserError }) {
  const on = key => { const r = getDb().get('SELECT value FROM settings WHERE key=?', 'feat_' + key); return r ? r.value !== 'off' : !OFF_BY_DEFAULT.has(key); };
  const getFeatures = () => Object.fromEntries(FEATURES.map(([k]) => [k, on(k)]));
  function setFeature(key, value) {
    if (!FEATURES.some(f => f[0] === key) || typeof value !== 'boolean') throw new UserError('خيار غير صالح');
    const db = getDb();
    return db.tx(() => {
      const before = on(key);
      db.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', 'feat_' + key, value ? 'on' : 'off');
      logAudit(db, { entity: 'settings', entity_id: 'feat_' + key, action: 'update', before: { enabled: before }, after: { enabled: value } });
      return true;
    });
  }
  const listFeatures = () => FEATURES.map(([key, label, group]) => ({ key, label, group, on: on(key) }));
  return { getFeatures, setFeature, listFeatures, isOn: on };
}
module.exports = { createFeatures };
