'use strict';
// عرض تجريبي: 15 موظفاً وهمياً في قاعدة مؤقتة معزولة تُحذف عند الإغلاق. لا يلمس بيانات البرنامج ولا data-to-include.
// التشغيل: node tools/demo.js  ثم افتح الرابط في المتصفح. الإيقاف: Ctrl+C
const { start, SHIM } = require('./ui-harness');

// الاسم، المجموعة، القسم، السلم، الاختصاص، الدرجة، المرحلة، التعيين، آخر ترقية، آخر علاوة، نوع التوظيف
const PEOPLE = [
  ['سنان مجيد كاظم', 'morning', null, 'مهندس', 'الإلكترونيات والاتصالات', 3, 2, '2009-03-15', '2023-03-15', '2026-03-15', 'permanent'],
  ['رغد فاضل ناصر', 'morning', null, 'مهندس', 'الحاسوب', 4, 3, '2012-07-01', '2022-07-01', '2026-07-01', 'permanent'],
  ['أوس حميد رشيد', 'morning', null, 'مهندس', 'الكهربائية', 6, 1, '2021-02-10', '2025-02-10', '2026-02-10', 'permanent'],
  ['لمى صباح جواد', 'morning', null, 'النمط القياسي', 'مبرمج', 6, 4, '2018-11-20', '2023-11-20', '2026-11-20', 'permanent'],
  ['بشار عدنان سلمان', 'morning', null, 'فنيون', null, 5, 2, '2014-05-04', '2024-05-04', '2026-05-04', 'permanent'],
  ['نور قاسم عبود', 'morning', null, 'إداريون', null, 7, 3, '2019-09-01', '2024-09-01', '2026-09-01', 'permanent'],
  ['غيث ماجد صالح', 'shift', 'gate', 'فنيون', null, 6, 2, '2017-01-12', '2022-01-12', '2026-01-12', 'permanent'],
  ['مصطفى رعد خضير', 'shift', 'gate', 'حرفيون', null, 7, 1, '2016-06-18', '2023-06-18', '2026-06-18', 'permanent'],
  ['كرم ستار جبار', 'shift', 'gate', 'حراس', null, 8, 4, '2013-04-07', '2023-04-07', '2026-04-07', 'permanent'],
  ['ياسر طالب مهدي', 'shift', 'gate', 'حراس', null, 9, 2, '2020-08-23', '2024-08-23', '2026-08-23', 'permanent'],
  ['أمير وليد حسون', 'shift', 'cameras', 'مهندس تقني', 'مهندس تقني', 6, 2, '2022-03-01', '2026-03-01', null, 'permanent'],
  ['حسام نبيل عطية', 'shift', 'cameras', 'فنيون', null, 5, 1, '2011-10-09', '2021-10-09', '2025-10-09', 'permanent'],
  ['دريد سعدون علوان', 'shift', 'cameras', 'فنيون', null, 7, 3, '2019-12-15', '2024-12-15', '2025-12-15', 'permanent'],
  ['تمارا هادي شهاب', 'morning', null, 'مهندس', 'السيطرة والنظم', 7, 1, '2024-01-07', null, null, 'contract'],
  ['زينة فوزي لفتة', 'morning', null, 'النمط القياسي', 'إحصائي', 7, 2, '2023-05-21', null, '2026-05-21', 'permanent']
];

function seed(api) {
  const cat = api.getCatalog();
  const find = (list, name) => { const x = list.find(i => i.name === name); if (!x) throw new Error('غير موجود في الدليل: ' + name); return x; };
  const inst = { 'فنيون': 'أجهزة دقيقة', 'إداريون': 'الحاسوب', 'حرفيون': 'لحام', 'حراس': 'ميكانيك' };
  return PEOPLE.map(([full_name, group, section, ladder, specialty, grade, rank, hire_date, last_promotion_date, last_increment_date, employment_type], i) => {
    const l = find(cat.ladders, ladder), s = find(cat.specialties.filter(x => x.track_id === l.track_id), specialty || inst[ladder]);
    return api.saveEmployee({
      full_name, group, section, track_id: l.track_id, ladder_id: l.id, specialty_id: s ? s.id : null, grade, rank,
      hire_date, last_promotion_date, last_increment_date, employment_type, increment_enabled: 1,
      employee_no: String(900001 + i), qualification: i < 13 ? (ladder in inst ? 'دبلوم' : 'بكالوريوس') : '', phone: '0700000' + String(i + 1).padStart(4, '0')
    });
  });
}

module.exports = { PEOPLE, seed };
if (require.main === module) start(8123).then(h => {
  seed(h.api);
  // الخادم يحقن جسر window.hr في الصفحة: نفس ما تفعله فحوص الواجهة
  const handler = h.srv.listeners('request')[0];
  h.srv.removeAllListeners('request');
  h.srv.on('request', (req, res) => {
    if (req.url === '/shim.js') { res.setHeader('content-type', 'text/javascript; charset=utf-8'); return res.end(SHIM); }
    if (req.method === 'GET' && req.url === '/ui/index.html') {
      const end = res.end.bind(res);
      res.end = body => end(String(body).replace('<script', '<script src="/shim.js"></script><script'));
    }
    handler(req, res);
  });
  console.log('افتح: ' + h.url + '\nللإيقاف: Ctrl+C');
  process.on('SIGINT', () => { h.close(); process.exit(0); });
});
