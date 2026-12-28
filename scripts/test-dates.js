// ELITE Education — sana va oy tekshiruvlari (alohida _dates-test.db)
const { DatabaseSync } = require('node:sqlite');
const { execFileSync } = require('node:child_process');
const path = require('path');
const D = require('../date-utils');

const BASE = process.env.DATES_BASE || 'http://localhost:3006';
const { USERS, assertIsolatedDbPath } = require('./test-fixtures');
const DB_PATH = assertIsolatedDbPath(process.env.ELITE_DB_PATH || path.join(__dirname, '..', 'data', 'backups', '_dates-test.db'));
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

function query(sql, ...params) {
  const d = new DatabaseSync(DB_PATH);
  const rows = d.prepare(sql).all(...params);
  d.close();
  return rows;
}
const errMsg = (r) => String(r.body.error || '');
const expectsDateError = (r, label) => assert(r.status === 400 && /YYYY-MM-DD/.test(errMsg(r)) && /noto'g'ri|shart/.test(errMsg(r)),
  `${label} -> ${errMsg(r).slice(0, 120)}`);
const expectsMonthError = (r, label) => assert(r.status === 400 && /YYYY-MM/.test(errMsg(r)) && /01–12/.test(errMsg(r)),
  `${label} -> ${errMsg(r).slice(0, 120)}`);

async function main() {
  // ---------- 1) date-utils: haqiqiy kalendar sanalari va kabisa yili ----------
  const validDates = [
    '2024-02-29', '2000-02-29', '2026-02-28', '2026-12-31', '2026-01-01',
    '2026-04-30', '2026-06-30', '2026-09-30', '2026-11-30', '0001-01-01', ' 2026-02-28 '
  ];
  for (const v of validDates) assert(D.isValidCalendarDate(v), `1) haqiqiy sana qabul qilindi: ${JSON.stringify(v)}`);
  const invalidDates = [
    '2026-02-31', '2026-02-29', '1900-02-29', '2100-02-29', '2026-13-01', '2026-00-10',
    '2026-01-00', '2026-01-32', '2026-04-31', '2026-06-31', '2026-09-31', '2026-11-31',
    '2026-1-01', '26-02-28', '2026/02/28', '2026-02-28T00:00:00Z', '0000-01-01',
    '', 'abc', 'NaN', 'Infinity', -100, null, undefined, [], {}, true
  ];
  for (const v of invalidDates) assert(!D.isValidCalendarDate(v), `1) noto'g'ri sana rad etildi: ${JSON.stringify(v)}`);

  assert(D.isLeapYear(2024) && D.isLeapYear(2000) && D.isLeapYear(2026) === false && D.isLeapYear(1900) === false && D.isLeapYear(2100) === false,
    '1) kabisa yili qoidasi: 4 ga bo\'linadi, 100 ga bo\'linsa 400 ga ham bo\'linishi shart');
  assert(D.daysInMonth(2024, 2) === 29 && D.daysInMonth(2026, 2) === 28 && D.daysInMonth(1900, 2) === 28 && D.daysInMonth(2000, 2) === 29,
    '1) fevral kunlari soni to\'g\'ri');

  for (let m = 1; m <= 12; m++) assert(D.isValidYearMonth('2026-' + String(m).padStart(2, '0')), `3) oy qabul qilindi: 2026-${String(m).padStart(2, '0')}`);
  for (const v of ['2026-00', '2026-13', '2026-1', '0000-01', '26-01', '2026/01', '', 'abc', null, [], {}]) {
    assert(!D.isValidYearMonth(v), `3) noto'g'ri oy rad etildi: ${JSON.stringify(v)}`);
  }
  assert(D.checkDate('', 'Sana', false) === '' && D.checkDate(undefined, 'Sana', false) === '',
    '3) ixtiyoriy sana bo\'sh qolishi mumkin');
  assert(D.checkDate('2024-02-29', 'Sana', false) === '2024-02-29', '3) ixtiyoriy haqiqiy sana o\'zgarishsiz saqlanadi');
  assert(D.checkMonth('2026-02', 'Oy') === '2026-02', '3) haqiqiy oy o\'zgarishsiz saqlanadi');

  // 4) Vaqt zonasi: Toshkent (UTC+5) da bir kunga siljimaslik
  assert(D.today(Date.UTC(2026, 11, 27, 19, 0)) === '2026-12-28',
    '4) Toshkent 00:00 (UTC 19:00) da sana 2026-12-28, kecha emas');
  assert(D.today(Date.UTC(2026, 11, 27, 18, 59)) === '2026-12-27',
    '4) Toshkent 23:59 (UTC 18:59) da sana 2026-12-27');
  assert(D.currentMonth(Date.UTC(2026, 11, 31, 19, 0)) === '2027-01',
    '4) oy ham Toshkent vaqti bo\'yicha hisoblanadi');
  const tzCheck = execFileSync(process.execPath, ['-e',
    'const D=require("./date-utils"); console.log(D.today(Date.UTC(2026,11,27,19,0)));'],
    { cwd: path.join(__dirname, '..'), env: Object.assign({}, process.env, { TZ: 'America/Los_Angeles' }), encoding: 'utf8' }).trim();
  assert(tzCheck === '2026-12-28', `4) boshqa TZ (America/Los_Angeles) da ham sana siljimaydi: ${tzCheck}`);

  // ---------- Asosiy ma'lumotlar va login ----------
  const baseline = {
    students: query('SELECT * FROM students ORDER BY id'),
    groups: query('SELECT * FROM groups ORDER BY id'),
    schedule: query('SELECT * FROM schedule ORDER BY id'),
    messages: query('SELECT * FROM messages ORDER BY id'),
    payment1: query('SELECT * FROM payments WHERE id = 1')[0],
    attendance: query('SELECT * FROM attendance ORDER BY id'),
    grades: query('SELECT * FROM grades ORDER BY id'),
    homework: query('SELECT * FROM homework ORDER BY id'),
  };
  const admin = (await post('/api/login', null, USERS.admin)).cookie;
  const teacher4 = (await post('/api/login', null, USERS.teacher4)).cookie;
  const student3 = (await post('/api/login', null, USERS.student3)).cookie;
  assert(admin && teacher4 && student3, 'tizimga kirish muvaffaqiyatli');

  // ---------- 2) Davomat sanasi ----------
  for (const v of ['2026-02-31', '2026-13-01', '2026-02-29', '1900-02-29', '2026-04-31', '2026-1-01', '2026/02/28', 'abc']) {
    expectsDateError(await get('/api/attendance?date=' + encodeURIComponent(v), teacher4), `2) GET davomat noto'g'ri sana: ${v}`);
    expectsDateError(await post('/api/attendance', teacher4, { student_id: 3, date: v, status: 'keldi' }),
      `2) POST davomat noto'g'ri sana: ${v}`);
  }
  expectsDateError(await post('/api/attendance', teacher4, { student_id: 3, date: '', status: 'keldi' }),
    "2) POST davomat bo'sh sana rad etildi");
  expectsDateError(await post('/api/attendance', teacher4, { student_id: 3, status: 'keldi' }),
    '2) POST davomat sanasiz rad etildi');
  assert(query('SELECT * FROM attendance').length === baseline.attendance.length,
    '2) noto\'g\'ri davomat sanalarida hech qanday yozuv qo\'shilmadi');

  assert((await get('/api/attendance?date=2026-02-28', teacher4)).status === 200,
    '2) GET davomat haqiqiy sana (2026-02-28) qabul qilindi');
  assert((await get('/api/attendance?date=2024-02-29', teacher4)).status === 200,
    '2) GET davomat kabisa kuni (2024-02-29) qabul qilindi');
  assert((await post('/api/attendance', teacher4, { student_id: 3, date: '2024-02-29', status: 'keldi', note: 'Kabisa' })).status === 200,
    '2) POST davomat kabisa kuni saqlandi');
  assert((await post('/api/attendance', teacher4, { student_id: 3, date: '2026-02-28', status: 'kelmadi' })).status === 200,
    '2) POST davomat 2026-02-28 saqlandi');
  const attRows = query('SELECT date, status FROM attendance ORDER BY id');
  assert(attRows.slice(-2).map((r) => r.date).join(',') === '2024-02-29,2026-02-28',
    '4) davomat sanalari bazada aynan saqlandi (bir kunga siljimadi)');
  assert(JSON.stringify(query('SELECT * FROM attendance WHERE id <= ? ORDER BY id', baseline.attendance.length ? baseline.attendance[baseline.attendance.length - 1].id : 0)) ===
    JSON.stringify(baseline.attendance), '6) avvalgi davomat yozuvlari o\'zgarmadi');

  // ---------- 2) Baholar sanasi ----------
  for (const v of ['2026-02-31', '2026-13-01', '2026-02-29', '1900-02-29', '2026-04-31', '2026/01/01', 'abc', 123, {}, [], true]) {
    expectsDateError(await post('/api/grades', teacher4, { student_id: 3, subject: 'Algebra', grade: 5, date: v }),
      `2) POST baho noto'g'ri sana: ${JSON.stringify(v)}`);
  }
  assert(query('SELECT * FROM grades').length === baseline.grades.length,
    '2) noto\'g\'ri baho sanalarida yozuv qo\'shilmadi (avvalgi "today" ga almashtirilmadi)');
  const gradeLeap = await post('/api/grades', teacher4, { student_id: 3, subject: 'Algebra', grade: 5, date: '2024-02-29' });
  assert(gradeLeap.status === 201 && gradeLeap.body.grade.date === '2024-02-29',
    '2) POST baho kabisa kuni saqlandi');
  const gradeEmpty = await post('/api/grades', teacher4, { student_id: 3, subject: 'Algebra', grade: 4, date: '' });
  assert(gradeEmpty.status === 201 && gradeEmpty.body.grade.date === D.today(),
    `4) ixtiyoriy bo'sh baho sanasi Toshkent bugungi kuni (${D.today()}) bilan to'ldirildi`);
  const gradeNull = await post('/api/grades', teacher4, { student_id: 3, subject: 'Algebra', grade: 3, date: null });
  assert(gradeNull.status === 201 && gradeNull.body.grade.date === D.today(),
    '4) ixtiyoriy null baho sanasi Toshkent bugungi kuni bilan to\'ldirildi');

  // ---------- 2,3) To'lov muddati va oyi ----------
  for (const v of ['2026-00', '2026-13', '2026-1', '0000-01', '2026/01', 'abc']) {
    expectsMonthError(await post('/api/admin/payments', admin, { student_id: 3, month: v, amount: 100000 }),
      `3) to'lov noto'g'ri oyi: ${v}`);
  }
  for (const v of ['2026-02-31', '2026-13-01', '2026-02-29', '1900-02-29', '2026-04-31', '2026-01-00', 'abc', '1e3']) {
    expectsDateError(await post('/api/admin/payments', admin,
      { student_id: 3, month: '2028-05', amount: 100000, due_date: v }),
      `2) to'lov noto'g'ri muddati: ${v}`);
    expectsDateError(await post('/api/admin/payments', admin,
      { student_id: 3, month: '2026-12', amount: 700000, paid_amount: 700000, due_date: v }),
      `2) mavjud to'lovni tahrirlashda noto'g'ri muddat: ${v}`);
  }
  assert(!query("SELECT * FROM payments WHERE month = '2028-05'").length,
    '2) noto\'g\'ri muddatda yangi to\'lov yaratilmadi');
  assert(query('SELECT * FROM payments WHERE id = 1')[0].due_date === baseline.payment1.due_date,
    '2) noto\'g\'ri muddatda id=1 to\'lov o\'zgarmadi');

  const payLeap = await post('/api/admin/payments', admin,
    { student_id: 3, month: '2028-05', amount: 100000, paid_amount: 20000, due_date: '2024-02-29' });
  assert(payLeap.status === 200 && payLeap.body.payment.due_date === '2024-02-29',
    '2) to\'lov muddati kabisa kuni (2024-02-29) saqlandi');
  const payEmpty = await post('/api/admin/payments', admin,
    { student_id: 3, month: '2028-06', amount: 100000, paid_amount: 0, due_date: '' });
  assert(payEmpty.status === 200 && payEmpty.body.payment.due_date === '',
    "3) to'lov muddati ixtiyoriy: bo'sh qoldirildi");
  const payOmitted = await post('/api/admin/payments', admin,
    { student_id: 3, month: '2028-07', amount: 100000, paid_amount: 0 });
  assert(payOmitted.status === 200 && payOmitted.body.payment.due_date === '',
    "3) to'lov muddati yuborilmasa ham qabul qilindi");
  assert((await post('/api/admin/payments', admin,
    { student_id: 3, month: '2028-12', amount: 100000, due_date: '2026-02-28' })).status === 200,
    '2) to\'lov muddati 2026-02-28 qabul qilindi');

  // ---------- 2) Uy vazifasi muddati ----------
  for (const v of ['2026-02-31', '2026-13-01', '2026-02-29', '1900-02-29', '2026-04-31', '', null, 'abc']) {
    expectsDateError(await post('/api/homework', teacher4, { group_id: 2, title: 'Sinov', due_date: v }),
      `2) uy vazifasi noto'g'ri muddati: ${JSON.stringify(v)}`);
  }
  assert(query('SELECT * FROM homework').length === baseline.homework.length,
    '2) noto\'g\'ri uy vazifasi muddatida vazifa yaratilmadi');
  const hwLeap = await post('/api/homework', teacher4, { group_id: 2, title: 'Kabisa vazifasi', due_date: '2024-02-29' });
  assert(hwLeap.status === 201 && hwLeap.body.homework.due_date === '2024-02-29',
    '2) uy vazifasi kabisa kuni saqlandi');
  const hwView = await get('/api/homework', student3);
  const hwItem = hwView.body.homework.find((h) => h.id === hwLeap.body.homework.id);
  assert(hwItem && hwItem.due_date === '2024-02-29' && hwItem.items.length === 1 &&
    hwItem.items[0].status === "Muddati o'tgan",
    "4) uy vazifasi holati sanani Toshkent bugungi kuni bilan to'g'ri solishtiradi");

  // ---------- 6) Mavjud ma'lumotlar va to'lov/jadval yaxlitligi ----------
  assert(JSON.stringify(query('SELECT * FROM students ORDER BY id')) === JSON.stringify(baseline.students),
    '6) o\'quvchilar o\'zgarmadi');
  assert(JSON.stringify(query('SELECT * FROM groups ORDER BY id')) === JSON.stringify(baseline.groups),
    '6) guruhlar o\'zgarmadi');
  assert(JSON.stringify(query('SELECT * FROM schedule ORDER BY id')) === JSON.stringify(baseline.schedule),
    '6) dars jadvali o\'zgarmadi');
  assert(JSON.stringify(query('SELECT * FROM messages ORDER BY id')) === JSON.stringify(baseline.messages),
    '6) xabarlar o\'zgarmadi');
  const p1 = query('SELECT * FROM payments WHERE id = 1')[0];
  assert(p1.amount === baseline.payment1.amount && p1.paid_amount === baseline.payment1.paid_amount &&
    p1.month === baseline.payment1.month && p1.due_date === baseline.payment1.due_date,
    '6) mavjud to\'lov (id=1) saqlanib qoldi');
  for (const p of query('SELECT * FROM payments ORDER BY id')) {
    const sum = query('SELECT COALESCE(SUM(amount),0) s FROM payment_history WHERE payment_id = ?', p.id)[0].s;
    assert(sum === Number(p.paid_amount), `3) to'lov ${p.id}: tarix jami = to'langan summa`);
  }
  assert((await get('/api/student/summary', student3)).status === 200,
    '5) o\'quvchi o\'z sanalari bilan xulosani ko\'radi');
  assert(query('PRAGMA integrity_check')[0].integrity_check === 'ok', '6) DB yaxlitligi ok');

  console.log(`\nSANA TEKSHIRUVLARI SINOV: ${passed} ta tekshiruv muvaffaqiyatli o'tdi`);
}
main().catch((err) => { console.error(err); process.exit(1); });
