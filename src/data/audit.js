'use strict';
function nowTs() { return new Date().toISOString(); }

function logAudit(db, { entity, entity_id, action, before = null, after = null, reason = null }) {
  db.run('INSERT INTO audit_log(ts, entity, entity_id, action, before, after, reason, actor) VALUES (?,?,?,?,?,?,?,?)',
    nowTs(), entity, entity_id == null ? null : String(entity_id), action,
    before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after), reason || null, db.actor || null);
}

// فروق الحقول فقط (قبل/بعد)
function diff(before, after) {
  const b = {}, a = {};
  for (const k of Object.keys(after)) {
    const x = before[k], y = after[k];
    if (JSON.stringify(x ?? null) !== JSON.stringify(y ?? null)) { b[k] = x ?? null; a[k] = y ?? null; }
  }
  return { before: b, after: a, changed: Object.keys(a).length > 0 };
}

module.exports = { logAudit, diff, nowTs };
