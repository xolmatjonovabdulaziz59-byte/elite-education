// ELITE Education — dars jadvalidagi vaqt tartibi va to'qnashuv sinovlari
// Alohida _schedule-test.db ustida ishlaydi (asosiy bazaga tegmaydi).
const { DatabaseSync } = require('node:sqlite');
const path = require('path');

const BASE = process.env.SCHEDULE_BASE || 'http://localhost:3003';
const { USERS, assertIsolatedDbPath } = require('./test-fixtures');
const DB_PATH = assertIsolatedDbPath(process.env.ELITE_DB_PATH || path.join(__dirname, '..', 'data', 'backups', '_schedule-test.db'));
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

function lesson(group_id, day_of_week, start_time, end_time, subject, room) {
  return { group_id, day_of_week, start_time, end_time, subject, room };
}
function dbRows() {
  const d = new DatabaseSync(DB_PATH);
  const rows = d.prepare('SELECT * FROM schedule ORDER BY id').all();
  d.close();
  return rows;
}

async function main() {
  const initial = dbRows();
  assert(initial.some((r) => r.id === 1), 'mavjud jadval yozuvi (id=1) bor');
  const savedOriginal = initial.find((r) => r.id === 1);

  const login = await post('/api/login', null, USERS.admin);
  assert(login.status === 200, 'admin tizimga kirdi');
  const admin = login.cookie;

  // Sinov guruhlari: A va B -> o'qituvchi 4, C -> o'qituvchi 5, D -> o'qituvchisiz
  async function makeGroup(name, teacherId) {
    const r = await post('/api/admin/groups', admin, { name, teacher_id: teacherId });
    assert(r.status === 201, `guruh yaratildi: ${name}`);
    return r.body.group.id;
  }
  const gA = await makeGroup('Jadval A', 4);
  const gB = await makeGroup('Jadval B', 4);
  const gC = await makeGroup('Jadval C', 5);
  const gD = await makeGroup('Jadval D', null);

  // 1) Vaqt tartibi: tugash boshlanishdan keyin bo'lishi shart
  for (const [start, end] of [['11:00', '10:00'], ['10:00', '10:00'], ['15:30', '15:00']]) {
    const r = await post('/api/admin/schedule', admin, lesson(gA, 3, start, end, 'Algebra', '301'));
    assert(r.status === 400 && /tugash vaqti boshlanish vaqtidan keyin/i.test(r.body.error || ''),
      `1) ${start}–${end} rad etildi, o'zbekcha xato`);
  }
  assert((await post('/api/admin/schedule', admin, lesson(gD, 7, '10:00', '10:01', 'Qisqa dars', '301'))).status === 201,
    '1) 1 daqiqalik to\'g\'ri dars qabul qilindi');

  // 2) Guruh bo'yicha to'qnashuv + 4) yonma-yon darslarga ruxsat
  const base = await post('/api/admin/schedule', admin, lesson(gA, 3, '10:00', '11:00', 'Matematika', '301'));
  assert(base.status === 201, '2) asosiy dars yaratildi (10:00–11:00)');
  const baseId = base.body.lesson.id;
  for (const [s, e] of [['10:00', '11:00'], ['09:30', '10:30'], ['10:30', '11:30'], ['09:00', '12:00']]) {
    const r = await post('/api/admin/schedule', admin, lesson(gA, 3, s, e, 'Fizika', '302'));
    assert(r.status === 400 && /Bu guruhda shu kuni/i.test(r.body.error || ''),
      `2) bir guruh kesishuvi bloklandi: ${s}–${e}`);
  }
  assert((await post('/api/admin/schedule', admin, lesson(gA, 3, '11:00', '12:00', 'Fizika', '302'))).status === 201,
    '4) bir guruhda yonma-yon dars (11:00–12:00) ruxsat');
  assert((await post('/api/admin/schedule', admin, lesson(gA, 3, '09:00', '10:00', 'Tarix', '302'))).status === 201,
    '4) bir guruhda oldingi yonma-yon dars (09:00–10:00) ruxsat');
  assert((await post('/api/admin/schedule', admin, lesson(gA, 4, '10:00', '11:00', 'Biologiya', '301'))).status === 201,
    '2) boshqa kunda bir guruhga ruxsat');

  // 3) O'qituvchi bo'yicha to'qnashuv (A va B bir o'qituvchida)
  for (const [s, e] of [['10:00', '11:00'], ['10:45', '11:45']]) {
    const r = await post('/api/admin/schedule', admin, lesson(gB, 3, s, e, 'Kimyo', '302'));
    assert(r.status === 400 && /o'qituvchisi shu kuni/i.test(r.body.error || ''),
      `3) bir o'qituvchi kesishuvi bloklandi: ${s}–${e}`);
  }
  assert((await post('/api/admin/schedule', admin, lesson(gB, 3, '12:00', '13:00', 'Kimyo', '303'))).status === 201,
    '4) bir o\'qituvchida yonma-yon dars ruxsat');
  assert((await post('/api/admin/schedule', admin, lesson(gC, 3, '10:00', '11:00', 'Informatika', '304'))).status === 201,
    '3) boshqa o\'qituvchiga ruxsat');
  assert((await post('/api/admin/schedule', admin, lesson(gD, 3, '10:00', '11:00', 'San\'at', '305'))).status === 201,
    '3) o\'qituvchisi biriktirilmagan guruhlarda o\'qituvchi to\'qnashuvi yo\'q');

  // 3) Xona bo'yicha to'qnashuv (turli guruh va o'qituvchilar, bir xona)
  const roomBase = await post('/api/admin/schedule', admin, lesson(gC, 5, '13:00', '14:00', 'Geometriya', '205'));
  assert(roomBase.status === 201, '3) xona sinovi uchun asosiy dars (205)');
  for (const [s, e] of [['13:00', '14:00'], ['13:30', '14:30'], ['12:00', '15:00']]) {
    const r = await post('/api/admin/schedule', admin, lesson(gB, 5, s, e, 'Fizika', ' 205 '));
    assert(r.status === 400 && /205 xonasi shu kuni/i.test(r.body.error || ''),
      `3) bir xona kesishuvi bloklandi (bo'shliqlar bilan): ${s}–${e}`);
  }
  assert((await post('/api/admin/schedule', admin, lesson(gB, 5, '14:00', '15:00', 'Fizika', '205'))).status === 201,
    '4) bir xonada yonma-yon dars (14:00–15:00) ruxsat');
  assert((await post('/api/admin/schedule', admin, lesson(gB, 5, '13:00', '14:00', 'Fizika', ''))).status === 201,
    '3) bo\'sh xona xona to\'qnashuvi hisoblanmaydi');

  // Mavjud id=1 dars bilan ham tekshiruv (2-kun, 10:00–11:30, guruh 2, xona 17)
  assert((await post('/api/admin/schedule', admin, lesson(2, 2, '11:00', '12:00', 'Test', '999'))).status === 400,
    '2) mavjud dars bilan guruh kesishuvi bloklandi');
  assert((await post('/api/admin/schedule', admin, lesson(gA, 2, '11:00', '12:00', 'Test', '17'))).status === 400,
    '3) mavjud dars bilan xona kesishuvi bloklandi');

  // 3) Tahrirlash: o'zini hisobga olmaslik + barcha to'qnashuvlar
  const selfEdit = await put(`/api/admin/schedule/${baseId}`, admin, lesson(gA, 3, '10:00', '11:00', 'Matematika (yangilandi)', '301'));
  assert(selfEdit.status === 200 && selfEdit.body.lesson.subject === 'Matematika (yangilandi)',
    '3) o\'zini tahrirlashda o\'z to\'qnashuvi hisobga olinmadi');
  assert((await put(`/api/admin/schedule/${baseId}`, admin, lesson(gA, 3, '10:15', '11:00', 'Matematika', '301'))).status === 200,
    '3) o\'z vaqtini qisqartirish ham ruxsat');
  const ownConflict = await put(`/api/admin/schedule/${baseId}`, admin, lesson(gA, 3, '09:30', '10:30', 'Matematika', '301'));
  assert(ownConflict.status === 400 && /Bu guruhda shu kuni/i.test(ownConflict.body.error || ''),
    '3) tahrirlashda boshqa dars bilan guruh to\'qnashuvi bloklandi');
  const ownBadTime = await put(`/api/admin/schedule/${baseId}`, admin, lesson(gA, 3, '12:00', '12:00', 'Matematika', '301'));
  assert(ownBadTime.status === 400 && /tugash vaqti/i.test(ownBadTime.body.error || ''),
    '1) tahrirlashda noto\'g\'ri vaqt bloklandi');
  const roomEditTarget = (await post('/api/admin/schedule', admin, lesson(gD, 6, '09:00', '10:00', 'Musiqa', '401'))).body.lesson;
  const roomConflictEdit = await put(`/api/admin/schedule/${roomEditTarget.id}`, admin, lesson(gD, 5, '13:30', '14:30', 'Musiqa', '205'));
  assert(roomConflictEdit.status === 400 && /205 xonasi shu kuni/i.test(roomConflictEdit.body.error || ''),
    '3) tahrirlashda xona to\'qnashuvi bloklandi');
  const teacherConflictEdit = await put(`/api/admin/schedule/${roomEditTarget.id}`, admin, lesson(gB, 3, '11:30', '12:30', 'Musiqa', '401'));
  assert(teacherConflictEdit.status === 400 && /o'qituvchisi shu kuni/i.test(teacherConflictEdit.body.error || ''),
    '3) tahrirlashda o\'qituvchi to\'qnashuvi bloklandi');
  assert((await put('/api/admin/schedule/999999', admin, lesson(gA, 3, '15:00', '16:00', 'Yo\'q', '501'))).status === 404,
    '3) mavjud bo\'lmagan darsni tahrirlash 404');

  // Mavjud ma'lumotlar buzilmaganligini tekshirish
  const after = dbRows();
  const originalAfter = after.find((r) => r.id === 1);
  assert(JSON.stringify(originalAfter) === JSON.stringify(savedOriginal), '6) mavjud id=1 dars o\'zgarmadi');
  assert(after.length > initial.length, '6) yangi darslar qo\'shildi, eskilari o\'chirilmadi');
  const allValid = after.every((r) => r.end_time > r.start_time);
  assert(allValid, '1) bazadagi barcha darslarda tugash > boshlanish');

  console.log(`\nDARS JADVALI SINOV: ${passed} ta tekshiruv muvaffaqiyatli o'tdi`);
}

main().catch((err) => { console.error(err); process.exit(1); });
