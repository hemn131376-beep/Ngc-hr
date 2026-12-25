'use strict';
const { LEGAL_MONTHS } = require('../domain/increments');
const { nameKey } = require('../domain/arabic');
// ترحيلات مرقمة (PRAGMA user_version). كل مرحلة تضيف ترحيلاتها فقط ولا تعدّل السابق.
const DATE = c => `CHECK(${c} IS NULL OR ${c} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')`;

const MIGRATIONS = [
  {
    version: 1, name: 'phase1-foundation',
    up(db) {
      db.exec(`
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT,
  action TEXT NOT NULL,
  before TEXT,
  after TEXT,
  reason TEXT
);
CREATE INDEX idx_audit_entity ON audit_log(entity, entity_id);

CREATE TABLE tracks (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  name_norm TEXT NOT NULL UNIQUE,
  entry_grade INTEGER CHECK(entry_grade IS NULL OR entry_grade >= 1),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE ladders (
  id INTEGER PRIMARY KEY,
  track_id INTEGER NOT NULL REFERENCES tracks(id),
  name TEXT NOT NULL,
  name_norm TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  UNIQUE(track_id, name_norm)
);

CREATE TABLE ladder_rows (
  id INTEGER PRIMARY KEY,
  ladder_id INTEGER NOT NULL REFERENCES ladders(id),
  grade INTEGER NOT NULL CHECK(grade >= 1),
  title TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'suggested' CHECK(status IN ('verified','suggested','unconfirmed')),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  UNIQUE(ladder_id, grade)
);

CREATE TABLE specialties (
  id INTEGER PRIMARY KEY,
  track_id INTEGER NOT NULL REFERENCES tracks(id),
  institute TEXT,
  name TEXT NOT NULL,
  name_norm TEXT NOT NULL,
  singular TEXT,
  plural TEXT,
  ladder_id INTEGER REFERENCES ladders(id),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))
);
CREATE UNIQUE INDEX ux_specialties ON specialties(track_id, COALESCE(institute,''), name_norm);

CREATE TABLE custom_field_defs (
  id INTEGER PRIMARY KEY,
  label TEXT NOT NULL,
  label_norm TEXT NOT NULL UNIQUE,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))
);

CREATE TABLE employees (
  id INTEGER PRIMARY KEY,
  full_name TEXT NOT NULL,
  name_norm TEXT NOT NULL,
  employee_no TEXT,
  qualification TEXT,
  track_id INTEGER REFERENCES tracks(id),
  specialty_id INTEGER REFERENCES specialties(id),
  ladder_id INTEGER REFERENCES ladders(id),
  title TEXT,
  title_source TEXT CHECK(title_source IS NULL OR title_source IN ('ladder','manual','import')),
  raw_title TEXT,
  grade INTEGER CHECK(grade IS NULL OR grade >= 1),
  grade_confirm TEXT NOT NULL DEFAULT 'confirmed' CHECK(grade_confirm IN ('confirmed','needs_confirm')),
  rank INTEGER,
  hire_date TEXT ${DATE('hire_date')},
  last_promotion_date TEXT ${DATE('last_promotion_date')},
  last_increment_date TEXT ${DATE('last_increment_date')},
  increment_enabled INTEGER NOT NULL DEFAULT 0 CHECK(increment_enabled IN (0,1)),
  employment_type TEXT CHECK(employment_type IS NULL OR employment_type IN ('permanent','contract','wages')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','transferred','retired','resigned')),
  status_end_date TEXT ${DATE('status_end_date')},
  first_x_date TEXT ${DATE('first_x_date')},
  manual_months_adjust INTEGER,
  manual_adjust_reason TEXT,
  custom TEXT NOT NULL DEFAULT '{}',
  review_notes TEXT NOT NULL DEFAULT '[]',
  is_hidden INTEGER NOT NULL DEFAULT 0 CHECK(is_hidden IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX ux_employee_no ON employees(employee_no) WHERE employee_no IS NOT NULL;
CREATE INDEX ix_employee_name ON employees(name_norm);

CREATE TABLE employee_groups (
  id INTEGER PRIMARY KEY,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
  grp TEXT NOT NULL CHECK(grp IN ('morning','shift')),
  from_date TEXT ${DATE('from_date')},
  to_date TEXT ${DATE('to_date')}
);
CREATE UNIQUE INDEX ux_group_open ON employee_groups(employee_id) WHERE to_date IS NULL;
`);
    }
  },
  {
    version: 2, name: 'phase2-roster',
    up(db) {
      db.exec(`
CREATE TABLE duty_codes (id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, label TEXT NOT NULL, builtin INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
INSERT INTO duty_codes(code,label,builtin) VALUES ('X','دوام',1),('س','راحة',1),('ط','عطلة رسمية',1),('ع','إجازة',1);
CREATE TABLE holidays (id INTEGER PRIMARY KEY, from_date TEXT NOT NULL ${DATE('from_date')}, to_date TEXT NOT NULL ${DATE('to_date')}, reason TEXT, cancelled INTEGER NOT NULL DEFAULT 0);
CREATE TABLE leaves (id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id), type TEXT NOT NULL CHECK(type IN ('annual','sick','dispatch')), from_date TEXT NOT NULL ${DATE('from_date')}, to_date TEXT NOT NULL ${DATE('to_date')}, note TEXT, cancelled INTEGER NOT NULL DEFAULT 0);
CREATE TABLE wajbas (id INTEGER PRIMARY KEY CHECK(id BETWEEN 1 AND 4), first_x_date TEXT ${DATE('first_x_date')});
INSERT INTO wajbas(id) VALUES (1),(2),(3),(4);
CREATE TABLE employee_wajbas (id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id), wajba INTEGER NOT NULL REFERENCES wajbas(id), from_date TEXT ${DATE('from_date')}, to_date TEXT ${DATE('to_date')});
CREATE UNIQUE INDEX ux_wajba_open ON employee_wajbas(employee_id) WHERE to_date IS NULL;
CREATE TABLE cell_overrides (id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id), day TEXT NOT NULL ${DATE('day')}, code TEXT REFERENCES duty_codes(code), UNIQUE(employee_id, day));
`);
    }
  },
  {
    version: 3, name: 'phase3-promotion',
    up(db) {
      db.exec(`
CREATE TABLE grade_durations (id INTEGER PRIMARY KEY, grade INTEGER NOT NULL CHECK(grade>=1), track_id INTEGER REFERENCES tracks(id), months INTEGER CHECK(months IS NULL OR months>=1));
CREATE UNIQUE INDEX ux_duration ON grade_durations(grade, COALESCE(track_id,0));
CREATE TABLE letter_batches (id INTEGER PRIMARY KEY, number TEXT NOT NULL, date TEXT NOT NULL ${DATE('date')}, issuer TEXT NOT NULL, months INTEGER NOT NULL CHECK(months>=1), note TEXT, voided INTEGER NOT NULL DEFAULT 0, void_reason TEXT);
CREATE TABLE letter_recipients (id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL REFERENCES letter_batches(id), employee_id INTEGER NOT NULL REFERENCES employees(id), name_snapshot TEXT NOT NULL, UNIQUE(batch_id, employee_id));
CREATE TABLE courses (id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id), name TEXT NOT NULL, type TEXT NOT NULL CHECK(type IN ('specialty','development')), date TEXT NOT NULL ${DATE('date')}, number TEXT NOT NULL, issuer TEXT NOT NULL, cancelled INTEGER NOT NULL DEFAULT 0);
CREATE TABLE course_waivers (id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id), cycle TEXT NOT NULL, reason TEXT NOT NULL, cancelled INTEGER NOT NULL DEFAULT 0);
CREATE TABLE evaluations (id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id), kind TEXT NOT NULL CHECK(kind IN ('monthly','annual')), period TEXT NOT NULL, grade TEXT NOT NULL, UNIQUE(employee_id, kind, period));
CREATE TABLE promotions (id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id), date TEXT NOT NULL ${DATE('date')}, from_grade INTEGER, to_grade INTEGER NOT NULL, from_title TEXT, to_title TEXT NOT NULL, reason TEXT);
ALTER TABLE employees ADD COLUMN vacancy TEXT CHECK(vacancy IS NULL OR vacancy IN ('yes','no'));
`);
    }
  },
  {
    version: 4, name: 'promotion-undo',
    up(db) {
      db.exec(`
ALTER TABLE promotions ADD COLUMN before_state TEXT;
ALTER TABLE promotions ADD COLUMN after_state TEXT;
ALTER TABLE promotions ADD COLUMN cancelled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE promotions ADD COLUMN cancel_reason TEXT;
`);
    }
  },
  {
    version: 5, name: 'audit-immutable',
    up(db) {
      db.exec(`
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log: التعديل ممنوع'); END;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log: الحذف ممنوع'); END;
`);
    }
  },
  {
    // نوع إجازة رابع: دورة خارج الشركة (SQLite لا يعدّل CHECK فيُعاد بناء الجدول بنفس الأعمدة والبيانات)
    version: 6, name: 'leave-type-course',
    up(db) {
      db.exec(`
CREATE TABLE leaves_new (id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id), type TEXT NOT NULL CHECK(type IN ('annual','sick','dispatch','course')), from_date TEXT NOT NULL ${DATE('from_date')}, to_date TEXT NOT NULL ${DATE('to_date')}, note TEXT, cancelled INTEGER NOT NULL DEFAULT 0);
INSERT INTO leaves_new(id,employee_id,type,from_date,to_date,note,cancelled) SELECT id,employee_id,type,from_date,to_date,note,cancelled FROM leaves;
DROP TABLE leaves;
ALTER TABLE leaves_new RENAME TO leaves;
`);
    }
  },
  {
    // رقم هاتف الموظف (للتنبيه عبر واتساب نصف الآلي)
    version: 7, name: 'employee-phone',
    up(db) { db.exec('ALTER TABLE employees ADD COLUMN phone TEXT'); }
  },
  {
    // الدورات الحضورية داخل الشركة (ليست إجازة): كيان مستقل عن leaves وعن courses
    version: 8, name: 'in-house-training',
    up(db) {
      db.exec(`
CREATE TABLE training_courses (id INTEGER PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL CHECK(type IN ('specialty','development')), from_date TEXT NOT NULL ${DATE('from_date')}, to_date TEXT NOT NULL ${DATE('to_date')}, place TEXT, time_note TEXT, note TEXT, cancelled INTEGER NOT NULL DEFAULT 0);
CREATE TABLE training_participants (course_id INTEGER NOT NULL REFERENCES training_courses(id), employee_id INTEGER NOT NULL REFERENCES employees(id), completed_course_id INTEGER REFERENCES courses(id), PRIMARY KEY (course_id, employee_id));
`);
    }
  },
  {
    version: 9, name: 'evaluation-note',
    up(db) { db.exec('ALTER TABLE evaluations ADD COLUMN note TEXT'); }
  },
  {
    // صورة واحدة لكل موظف (JPEG ≤ 100KB). داخل القاعدة كي تدخل النسخ الاحتياطية
    version: 10, name: 'employee-photo',
    up(db) { db.exec('CREATE TABLE employee_photos (id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL UNIQUE REFERENCES employees(id), data BLOB NOT NULL, updated_at TEXT NOT NULL)'); }
  },
  {
    // اسم من أجرى الحركة (كما كتبه بنفسه، ليس إثبات هوية). عمود يُضاف فقط
    version: 11, name: 'audit-actor',
    up(db) { db.exec('ALTER TABLE audit_log ADD COLUMN actor TEXT'); }
  },
  {
    // سريان تاريخ أول دوام، إخفاء بتاريخ، تبديل المناوبة، المرفقات. إضافة فقط
    version: 12, name: 'history-swaps-attachments',
    up(db) {
      db.exec(`
ALTER TABLE employees ADD COLUMN hidden_from TEXT;
CREATE TABLE duty_anchor_history (id INTEGER PRIMARY KEY, scope TEXT NOT NULL CHECK(scope IN ('wajba','employee')), ref_id INTEGER NOT NULL, until_date TEXT NOT NULL ${DATE('until_date')}, first_x_date TEXT ${DATE('first_x_date')});
CREATE TABLE duty_swaps (id INTEGER PRIMARY KEY, a_id INTEGER NOT NULL REFERENCES employees(id), b_id INTEGER NOT NULL REFERENCES employees(id), day_a TEXT NOT NULL ${DATE('day_a')}, day_b TEXT ${DATE('day_b')}, note TEXT, cancelled INTEGER NOT NULL DEFAULT 0);
CREATE TABLE employee_attachments (id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id), title TEXT NOT NULL, ext TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL, data BLOB NOT NULL, created_at TEXT NOT NULL);
`);
    }
  },
  {
    // مفتاح الاسم: ة = ه (فاطمة/فاطمه). الاسم المعروض لا يتغير
    version: 13, name: 'name-key-taa',
    up(db) { db.exec("UPDATE employees SET name_norm=REPLACE(name_norm,'ة','ه')"); }
  },
  {
    // قسم النشاطات (اختياري). إضافة فقط. reason_text = نص السبب وقت الحفظ
    version: 14, name: 'activities',
    up(db) {
      db.exec(`
CREATE TABLE activity_reasons (id INTEGER PRIMARY KEY, name TEXT NOT NULL, name_norm TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)));
CREATE TABLE activity_points (id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL, employee_id INTEGER NOT NULL REFERENCES employees(id), points INTEGER NOT NULL CHECK(typeof(points)='integer' AND points BETWEEN 1 AND 5), date TEXT NOT NULL ${DATE('date')}, reason_id INTEGER NOT NULL REFERENCES activity_reasons(id), reason_text TEXT NOT NULL, note TEXT, created_at TEXT NOT NULL, cancelled INTEGER NOT NULL DEFAULT 0 CHECK(cancelled IN (0,1)), cancel_reason TEXT);
CREATE INDEX ix_activity_employee ON activity_points(employee_id, date);
CREATE INDEX ix_activity_date ON activity_points(date);
CREATE INDEX ix_activity_batch ON activity_points(batch_id);
`);
    }
  },
  {
    // دائماً توجد وجبة في الدوام: الوجبات الأربع أيام متتالية. تُملأ التواريخ الفارغة فقط؛
    // من وجبة محددة إن وُجدت، وإلا الأساس 2026-12-22 = الوجبة 2 (يُغيَّر من الرئيسية)
    version: 15, name: 'wajba-rotation-default',
    up(db) {
      const ref = db.get('SELECT id, first_x_date FROM wajbas WHERE first_x_date IS NOT NULL ORDER BY id LIMIT 1') || { id: 2, first_x_date: '2026-12-22' };
      for (const w of [1, 2, 3, 4]) db.run("UPDATE wajbas SET first_x_date=date(?, ?) WHERE id=? AND first_x_date IS NULL", ref.first_x_date, `${w - ref.id} days`, w);
    }
  },
  {
    // وحدة الموظف (كاميرات / بوابة إلكترونية). إضافة فقط
    version: 16, name: 'employee-section',
    up(db) { db.exec("ALTER TABLE employees ADD COLUMN section TEXT CHECK(section IS NULL OR section IN ('cameras','gate'))"); }
  },
  {
    // المسؤولية (رئيس الشعبة، مسؤول وحدة...) مع إسنادها الأولي للموظفين الحاليين. يُسند فقط عند تطابق اسم واحد
    version: 17, name: 'employee-responsibility',
    up(db) {
      db.exec('ALTER TABLE employees ADD COLUMN responsibility TEXT');
      for (const [name, value, section] of [['غسان كمال', 'head', null], ['اكو طيب', 'gate_lead', 'gate'], ['بلال رمضان', 'cameras_lead', 'cameras'], ['علي عبد الجبار', 'camera_maint', 'cameras']]) {
        const key = nameKey(name), found = db.all("SELECT id FROM employees WHERE status='active' AND is_hidden=0 AND (name_norm=? OR name_norm LIKE ?)", key, key + ' %');
        if (found.length === 1) db.run('UPDATE employees SET responsibility=?, section=COALESCE(section,?) WHERE id=?', value, section, found[0].id);
      }
    }
  },
  {
    // رقم الموظف وترتيب القائمة الرسمية، وتصحيح إسناد الترحيل 17: بلال للصيانة وعلي للكاميرات (إن لم يغيّره المستخدم)
    version: 18, name: 'staff-list',
    up(db) {
      db.exec('ALTER TABLE employees ADD COLUMN staff_no TEXT; ALTER TABLE employees ADD COLUMN list_order INTEGER; CREATE UNIQUE INDEX ux_staff_no ON employees(staff_no) WHERE staff_no IS NOT NULL;');
      const one = (name, role) => { const key = nameKey(name), r = db.all('SELECT id FROM employees WHERE responsibility=? AND (name_norm=? OR name_norm LIKE ?)', role, key, key + ' %'); return r.length === 1 ? r[0].id : null; };
      const a = one('بلال رمضان', 'cameras_lead'), b = one('علي عبد الجبار', 'camera_maint');
      if (a && b) { db.run("UPDATE employees SET responsibility='camera_maint' WHERE id=?", a); db.run("UPDATE employees SET responsibility='cameras_lead' WHERE id=?", b); }
    }
  },
  {
    // أول يوم للموظف في الشعبة: قد يختلف عن تاريخ التعيين (منقول من قسم آخر)
    version: 19, name: 'join-date',
    up(db) { db.exec('ALTER TABLE employees ADD COLUMN join_date TEXT'); }
  },
  {
    // النقل بين وحدتي البوابات والكاميرات بتاريخ
    version: 20, name: 'section-moves',
    up(db) { db.exec("CREATE TABLE section_moves (id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id), from_section TEXT NOT NULL, to_section TEXT NOT NULL, day TEXT NOT NULL, cancelled INTEGER NOT NULL DEFAULT 0); CREATE INDEX ix_section_moves ON section_moves(employee_id);"); }
  },
  {
    // السرعة مع آلاف الموظفين: بلا هذه الفهارس كان كل موظف يمرّ على الجدول كاملاً
    version: 21, name: 'employee-indexes',
    up(db) {
      for (const [table, cols] of [['leaves', 'employee_id'], ['employee_groups', 'employee_id'], ['employee_wajbas', 'employee_id'], ['duty_swaps', 'a_id'], ['duty_swaps', 'b_id'], ['promotions', 'employee_id'], ['duty_anchor_history', 'scope, ref_id'], ['courses', 'employee_id'], ['letter_recipients', 'employee_id']])
        db.exec(`CREATE INDEX ix_${table}_${cols.split(',')[0]} ON ${table}(${cols})`);
    }
  },
  {
    // قيم الأشهر المنتهية، ومفتاح البحث الجديد للأسماء (الحروف الكردية والفارسية)
    version: 22, name: 'printed-history',
    up(db) {
      db.exec(`CREATE TABLE printed_history (id INTEGER PRIMARY KEY, scope TEXT NOT NULL CHECK(scope IN ('employee','text')), ref_id INTEGER NOT NULL, until_day TEXT NOT NULL ${DATE('until_day')}, data TEXT NOT NULL, promo_id INTEGER NOT NULL DEFAULT 0, UNIQUE(scope, ref_id, until_day))`);
      for (const e of db.all('SELECT id, full_name, name_norm FROM employees')) { const key = nameKey(e.full_name); if (key !== e.name_norm) db.run('UPDATE employees SET name_norm=? WHERE id=?', key, e.id); }
    }
  },
  {
    // مفتاح البحث: الهمزات و«عبد الله»
    version: 23, name: 'name-key-2',
    up(db) {
      for (const [table, col] of [['employees', 'full_name'], ['activity_reasons', 'name']]) for (const e of db.all(`SELECT id, ${col} n, name_norm k FROM ${table}`)) {
        const key = nameKey(e.n);
        if (key !== e.k && (table === 'employees' || !db.get('SELECT 1 x FROM activity_reasons WHERE name_norm=?', key))) db.run(`UPDATE ${table} SET name_norm=? WHERE id=?`, key, e.id);
      }
    }
  },
  {
    // مدد الترقية من جدول قانون 22 لسنة 2008: تملأ الدرجات التي بلا مدة عامة فقط، ولا تمس ما أدخله المستخدم. وتاريخ الترقية القادمة حين يُعرف
    version: 24, name: 'legal-durations',
    up(db) {
      if (!db.all('PRAGMA table_info(employees)').some(c => c.name === 'next_promotion_date')) db.exec('ALTER TABLE employees ADD COLUMN next_promotion_date TEXT');
      for (const [g, m] of Object.entries(LEGAL_MONTHS)) if (!db.get('SELECT 1 x FROM grade_durations WHERE grade=? AND track_id IS NULL', Number(g))) db.run('INSERT INTO grade_durations(grade,track_id,months) VALUES (?,NULL,?)', Number(g), m);
    }
  }
];

const latestVersion = () => MIGRATIONS[MIGRATIONS.length - 1].version;

// onBeforeMigrate(fromVersion, toVersion) تُستدعى فقط إذا كانت القاعدة موجودة (>0) وهناك ترحيل معلّق
function migrate(db, { onBeforeMigrate } = {}) {
  const LATEST = latestVersion();
  const current = db.userVersion();
  if (current > LATEST) throw new Error(`قاعدة البيانات أحدث (v${current}) من هذا البرنامج (v${LATEST})`);
  const pending = MIGRATIONS.filter(m => m.version > current);
  if (!pending.length) return { from: current, to: current, applied: [] };
  if (current > 0 && onBeforeMigrate) onBeforeMigrate(current, LATEST);
  for (const m of pending) {
    db.tx(() => { m.up(db); db.exec(`PRAGMA user_version = ${m.version}`); });
  }
  return { from: current, to: LATEST, applied: pending.map(m => m.version) };
}

module.exports = { MIGRATIONS, latestVersion, migrate };
