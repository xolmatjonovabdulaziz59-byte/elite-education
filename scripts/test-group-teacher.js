// ELITE Education — guruh o'qituvchisini almashtirishda jadval kesishuvini tekshirish
// Alohida _group-teacher-test.db ustida ishlaydi (asosiy bazaga tegmaydi).
const { DatabaseSync } = require('node:sqlite');
const path = require('path');

const BASE = process.env.GROUP_TEACHER_BASE || 'http://localhost:3004';
const { USERS, assertIsolatedDbPath } = require('./test-fixtures');
const DB_PATH = assertIsolatedDbPath(process.env.ELITE_DB_PATH || path.join(__dirname, '..', 'data', 'backups', '_group-teacher-test.db'));
let passed = 0;

function assert(cond, label) {
  if (!cond) throw new Error('XATO: ' + label);
  passed++;
  console.log('OK:', label);
}
async function req(method, p, cookie, body) {
  const res = await fetch(BASE + p, {
    method,
    redirect: 'manual',
    headers: Object.assign({ 'Content-Type': 'application/json' }, cookie ? { Cookie: cookie } : {}),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json, cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
}
const get = (p, c) => req('GET', p, c);
const post = (p, c, b) => req('POST', p, c, b);
const put = (p, c, b) => req('PUT', p, c, b);

function query(sql, ...params) {
  const d = new DatabaseSync(DB_PATH);
  const rows = d.prepare(sql).all(...params);
  d.close();
  return rows;
}
function scheduleSnapshot() {
  return query('SELECT * FROM schedule ORDER BY id');
}
function groupById(id) {
  return query('SELECT * FROM groups WHERE id = ?', id)[0];
}

async function main() {
  const initialSchedule = scheduleSnapshot();
  assert(initialSchedule.some((r) => r.id === 1), 'mavjud dars jadvali (id=1) bor');

  const login = await post('/api/login', null, USERS.admin);
  assert(login.status === 200, 'admin tizimga kirdi');
  const admin = login.cookie;

  async function makeGroup(name, teacherId) {
    const r = await post('/api/admin/groups', admin, { name, teacher_id: teacherId });
    assert(r.status === 201, `guruh yaratildi: ${name}`);
    return r.body.group.id;
  }
  async function addLesson(group_id, day_of_week, start_time, end_time, subject, room) {
    const r = await post('/api/admin/schedule', admin, { group_id, day_of_week, start_time, end_time, subject, room });
    assert(r.status === 201, `dars qo'shildi: guruh ${group_id}, kun ${day_of_week}, ${start_time}–${end_time} (${subject})`);
    return r.body.lesson;
  }

  // O'qituvchi 4 (eski) va 5 (yangi)
  const gTarget = await makeGroup('Maqsadli guruh', 4);
  const gOther1 = await makeGroup('Boshqa guruh 1', 5);
  const gOther2 = await makeGroup('Boshqa guruh 2', 5);
  const gTarget2 = await makeGroup('Maqsadli guruh 2', 4);

  await addLesson(gTarget, 3, '10:00', '11:00', 'Matematika', '301');
  await addLesson(gTarget, 3, '14:00', '15:00', 'Fizika', '302');
  await addLesson(gOther1, 3, '10:30', '11:30', 'Informatika', '401');
  // Yonma-yon va boshqa kunlar — kesishmaydi
  await addLesson(gOther2, 3, '11:30', '12:00', 'Geometriya', '402');
  await addLesson(gOther2, 3, '13:00', '14:00', 'Tarix', '403');
  await addLesson(gOther2, 5, '10:00', '11:00', 'Biologiya', '404');

  // Maqsadli guruh 2 ni yangi o'qituvchiga o'tkazishda kesishmasligi uchun jadval
  await addLesson(gTarget2, 3, '12:00', '13:00', 'Kimyo', '501'); // 11:30–12:00 va 13:00–14:00 bilan yonma-yon
  await addLesson(gTarget2, 6, '10:00', '11:00', "San'at", '502'); // boshqa kun

  const beforeSchedule = scheduleSnapshot();
  const beforeGroup = groupById(gTarget);
  const beforeStudents = query('SELECT * FROM group_students WHERE group_id = ? ORDER BY student_id', gTarget);
  assert(beforeGroup.teacher_id === 4 && beforeGroup.name === 'Maqsadli guruh', 'boshlang\'ich guruh ma\'lumotlari');

  // 1) Kesishuv bo'lganda o'qituvchi almashtirilishi bloklanadi (o'zbekcha xato)
  const blocked = await put(`/api/admin/groups/${gTarget}`, admin, {
    name: 'Maqsadli guruh (yangi nom)', teacher_id: 5, student_ids: [3],
  });
  assert(blocked.status === 400, '1) kesishuvda PUT 400 qaytardi');
  const err = String(blocked.body.error || '');
  assert(/O'qituvchini almashtirib bo'lmaydi/.test(err), '1) o\'zbekcha umumiy xato matni');
  assert(/Seshanba kuni 10:30–11:30/.test(err) && /Boshqa guruh 1/.test(err), '1) xatoda kun, vaqt va guruh ko\'rsatilgan');
  assert(/Matematika/.test(err) && /10:00–11:00/.test(err), '1) xatoda kesishgan mavjud dars ko\'rsatilgan');
  assert(!/14:00–15:00/.test(err), '1) kesishmagan dars xatoda tilga olinmagan');

  // 2) Tranzaksiya orqali hech narsa o'zgarmadi (nomi, teacher_id, o'quvchilar, darslar)
  const afterGroup = groupById(gTarget);
  assert(JSON.stringify(afterGroup) === JSON.stringify(beforeGroup), '2) tranzaksiya: guruh nomi va teacher_id saqlanib qoldi');
  assert(JSON.stringify(query('SELECT * FROM group_students WHERE group_id = ? ORDER BY student_id', gTarget)) === JSON.stringify(beforeStudents),
    '2) tranzaksiya: guruh o\'quvchilari o\'zgarmadi');
  assert(JSON.stringify(scheduleSnapshot()) === JSON.stringify(beforeSchedule), '2) tranzaksiya: barcha mavjud darslar saqlanib qoldi');

  // 3) Xuddi shu o'qituvchi bilan nomni tahrirlash ruxsat (teacher_id o'zgarmadi)
  const sameTeacher = await put(`/api/admin/groups/${gTarget}`, admin, { name: 'Maqsadli guruh', teacher_id: 4 });
  assert(sameTeacher.status === 200 && sameTeacher.body.group.teacher_id === 4, '3) teacher_id o\'zgarmasa tahrirlash ruxsat');
  assert(JSON.stringify(scheduleSnapshot()) === JSON.stringify(beforeSchedule), '3) darslar o\'zgarmadi');

  // 4) O'qituvchini olib tashlash (null) ruxsat
  const cleared = await put(`/api/admin/groups/${gTarget}`, admin, { name: 'Maqsadli guruh', teacher_id: null });
  assert(cleared.status === 200 && cleared.body.group.teacher_id === null, '4) o\'qituvchisiz qoldirish ruxsat');
  assert(JSON.stringify(scheduleSnapshot()) === JSON.stringify(beforeSchedule), '4) darslar o\'zgarmadi');

  // Qayta 4 ga qaytarish (kesishuv yo'q, chunki 4 ning boshqa guruhlarida shu vaqtlarda dars yo'q)
  const back = await put(`/api/admin/groups/${gTarget}`, admin, { name: 'Maqsadli guruh', teacher_id: 4 });
  assert(back.status === 200 && back.body.group.teacher_id === 4, '4) eski o\'qituvchiga qaytarish ruxsat');

  // 5) Yonma-yon va boshqa kunlardagi darslar bilan o'qituvchi almashtirish muvaffaqiyatli
  const switched = await put(`/api/admin/groups/${gTarget2}`, admin, { name: 'Maqsadli guruh 2', teacher_id: 5 });
  assert(switched.status === 200 && switched.body.group.teacher_id === 5, '5) yonma-yon darslarda o\'qituvchi almashtirildi');
  assert(JSON.stringify(scheduleSnapshot()) === JSON.stringify(beforeSchedule), '5) mavjud darslar va ularning ID lari saqlanib qoldi');

  // Yangi o'qituvchining barcha guruhlari bo'yicha haqiqiy kesishuv yo'qligini DB dan tekshirish
  const overlaps = query(`
    SELECT a.id a_id, b.id b_id FROM schedule a
    JOIN groups ga ON ga.id = a.group_id
    JOIN schedule b ON b.day_of_week = a.day_of_week AND b.id != a.id
    JOIN groups gb ON gb.id = b.group_id
    WHERE ga.teacher_id = 5 AND gb.teacher_id = 5
      AND a.start_time < b.end_time AND b.start_time < a.end_time
  `);
  assert(overlaps.length === 0, '5) o\'qituvchi 5 jadvalida kesishuv yo\'q');

  // 6) Dars yaratishdagi to'qnashuv tekshiruvi ham ishlayapti (oldingi funksionalilik)
  const gCheck = await makeGroup('To\'qnashuv sinovi', 4);
  const newLessonConflict = await post('/api/admin/schedule', admin, {
    group_id: gCheck, day_of_week: 3, start_time: '10:30', end_time: '11:30', subject: 'Sinov', room: '601'
  });
  assert(newLessonConflict.status === 400 && /o'qituvchisi shu kuni/.test(newLessonConflict.body.error || ''),
    '6) dars qo\'shishda o\'qituvchi to\'qnashuvi bloklanadi');

  // Mavjud id=1 dars o'zgarmaganligi
  assert(JSON.stringify(scheduleSnapshot().find((r) => r.id === 1)) === JSON.stringify(initialSchedule.find((r) => r.id === 1)),
    '7) mavjud id=1 dars o\'zgarmadi');

  console.log(`\nGURUH O'QITUVCHISI SINOV: ${passed} ta tekshiruv muvaffaqiyatli o'tdi`);
}

main().catch((err) => { console.error(err); process.exit(1); });
