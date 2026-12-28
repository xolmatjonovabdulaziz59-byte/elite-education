// Sinov bazasida (ELITE_DB_PATH) xavfsizlik, bir martalik parol va ruxsatlar tekshiriladi
const BASE = process.env.TEST_BASE || 'http://localhost:3001';
const { USERS, SYNTHETIC_NAMES, assertIsolatedDbPath } = require('./test-fixtures');

function assert(cond, label) {
  if (!cond) throw new Error('XATO: ' + label);
  console.log('OK:', label);
}

async function req(path, cookie, options) {
  const res = await fetch(BASE + path, Object.assign({
    headers: Object.assign({ 'Content-Type': 'application/json' }, cookie ? { Cookie: cookie } : {}),
  }, options || {}));
  const text = await res.text();
  let body = {};
  try { body = JSON.parse(text); } catch { body = text; }
  return { status: res.status, body, cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
}

function post(path, cookie, body) {
  return req(path, cookie, { method: 'POST', body: JSON.stringify(body) });
}
function put(path, cookie, body) {
  return req(path, cookie, { method: 'PUT', body: JSON.stringify(body) });
}
function del(path, cookie) {
  return req(path, cookie, { method: 'DELETE' });
}
function get(path, cookie) { return req(path, cookie); }

function noPasswords(obj, label) {
  const text = JSON.stringify(obj);
  assert(!/"password"\s*:|plain_password_enc|password_hash|\$2[aby]\$/.test(text), label);
}

async function login(role, username, password, label) {
  const r = await post('/api/login', null, { role, username, password });
  assert(r.status === 200, label || `login ${role} ${username}`);
  return r.cookie;
}

async function main() {
  // ---------- 0. Faqat sun'iy sinov hisoblari (izolyatsiya qilingan DB) ----------
  const admin = await login(USERS.admin.role, USERS.admin.username, USERS.admin.password);
  const teacher4 = await login(USERS.teacher4.role, USERS.teacher4.username, USERS.teacher4.password);
  const teacher5 = await login(USERS.teacher5.role, USERS.teacher5.username, USERS.teacher5.password);
  const student2 = await login(USERS.student2.role, USERS.student2.username, USERS.student2.password);
  const student3 = await login(USERS.student3.role, USERS.student3.username, USERS.student3.password);
  const parent3 = await login(USERS.parent3.role, USERS.parent3.username, USERS.parent3.password);

  // ---------- 1. Parollar faqat bcrypt hash, API/eksport javoblarida yo'q ----------
  const { DatabaseSync } = require('node:sqlite');
  const path = require('path');
  const db = new DatabaseSync(assertIsolatedDbPath(process.env.ELITE_DB_PATH || path.join(__dirname, '..', 'data', 'backups', '_api-test.db')), { readOnly: true });
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  assert(!cols.includes('plain_password_enc'), 'plain_password_enc ustuni bazadan olib tashlangan');
  assert(cols.includes('auth_version'), 'auth_version ustuni mavjud');
  const hashes = db.prepare('SELECT password_hash FROM users').all();
  assert(hashes.length >= 6 && hashes.every((h) => /^\$2[aby]\$\d{2}\$/.test(h.password_hash)), 'barcha parollar bcrypt hash');

  let r = await get('/api/admin/students', admin);
  assert(r.status === 200 && r.body.students.length >= 2, 'admin o\'quvchilar ro\'yxati');
  noPasswords(r.body, 'admin students API parol qaytarmaydi');
  r = await get('/api/admin/teachers', admin);
  assert(r.status === 200 && r.body.teachers.length >= 2, 'admin o\'qituvchilar ro\'yxati');
  noPasswords(r.body, 'admin teachers API parol qaytarmaydi');
  r = await get('/api/admin/parents', admin);
  assert(r.status === 200 && r.body.parents.length >= 1, 'admin ota-onalar ro\'yxati');
  noPasswords(r.body, 'admin parents API parol qaytarmaydi');
  r = await get('/api/teacher/me', teacher4);
  noPasswords(r.body, 'teacher/me parol qaytarmaydi');
  r = await get('/api/profile', student2);
  noPasswords(r.body, 'profile parol qaytarmaydi');
  r = await get('/api/me', student3);
  noPasswords(r.body, 'me parol qaytarmaydi');

  // ---------- 2. teacher_id asosidagi ruxsatlar (ismga bog'liq emas) ----------
  const t4 = await get('/api/teacher/me', teacher4);
  const t5 = await get('/api/teacher/me', teacher5);
  assert(t4.body.students.length === 1 && t4.body.students[0].id === 3, 'sun\'iy o\'qituvchi (id=4) faqat o\'z o\'quvchisini (id=3) ko\'radi');
  assert(t5.body.students.length === 1 && t5.body.students[0].id === 2, 'sun\'iy o\'qituvchi (id=5) faqat o\'z o\'quvchisini (id=2) ko\'radi');
  assert((await post('/api/attendance', teacher4, { student_id: 2, date: '2026-12-26', status: 'keldi' })).status === 403,
    'begona o\'quvchiga davomat qo\'yish bloklanadi (teacher_id)');
  assert((await post('/api/grades', teacher5, { student_id: 3, grade: 5 })).status === 403,
    'begona o\'quvchiga baho qo\'yish bloklanadi (teacher_id)');
  assert((await get('/api/grades?student_id=3', teacher5)).body.grades.every((g) => g.student_id === 2),
    'URL orqali begona baholarni ko\'rish bloklanadi');
  assert((await get('/api/attendance?group_id=1', teacher4)).body.attendance.every((a) => a.student_id === 3),
    'URL orqali begona davomatni ko\'rish bloklanadi');
  assert((await get('/api/admin/students', teacher4)).status === 403, 'teacher admin API bloklanadi');
  assert((await get('/api/results', teacher5)).status === 403, 'teacher natijalar API bloklanadi');
  assert((await post('/api/admin/schedule', teacher4, {})).status === 403, 'teacher jadval yaratish bloklanadi');
  assert((await get('/api/groups', student2)).body.groups.every((g) => g.id === 1), 'student faqat o\'z guruhini ko\'radi');
  assert((await get('/api/groups', parent3)).body.groups.every((g) => g.id === 2), 'parent faqat farzand guruhini ko\'radi');
  assert((await get('/api/groups', teacher4)).body.groups.every((g) => g.id === 2), 'teacher faqat o\'z guruhini ko\'radi');
  assert((await get('/api/children/2/summary', parent3)).status === 403, 'parent begona farzand ma\'lumotini ko\'ra olmaydi');
  assert((await get('/api/children/3/summary', parent3)).status === 200, 'parent o\'z farzandi ma\'lumotini ko\'radi');
  assert((await get('/api/payments', student3)).body.payments.every((p) => p.student_id === 3), 'student faqat o\'z to\'lovini ko\'radi');
  assert((await get('/api/payments', parent3)).body.payments.every((p) => p.student_id === 3), 'parent faqat farzand to\'lovini ko\'radi');
  assert((await post('/api/admin/students/2/password', student3, { password: 'notadmin' })).status === 403,
    'student admin parol yangilash API sini chaqira olmaydi');
  assert((await put('/api/admin/students/2', student3, { first_name: 'Hack' })).status === 403,
    'student boshqa o\'quvchini tahrirlay olmaydi');

  // ---------- 3. Yangi hisob yaratish: parol faqat bir marta ----------
  r = await post('/api/admin/teachers', admin, {
    first_name: 'Sinov', last_name: 'Oqituvchi', phone: '+998900000001',
    teacher_code: 'TCHTEST', password: 'parol123', salary: 1000000, students_count: 0, status: 'Faol'
  });
  assert(r.status === 201 && /^[A-Za-z2-9]{12}$/.test(r.body.password) && /^TC[A-Z2-9]{6}$/.test(r.body.teacher.username), 'avtomatik teacher login va parol');
  const teacherLogin=r.body.teacher.username, teacherPass=r.body.password;
  const teacherId = r.body.teacher.id;
  noPasswords(r.body.teacher, 'yaratilgan teacher obyektida parol yo\'q');

  r = await post('/api/admin/students', admin, {
    first_name: 'Sinov', last_name: 'Oquvchi', student_code: 'STUTEST',
    password: 'parol123', group_name: 'Sinov Guruhi', teacher_id: teacherId,
    teacher_name: 'Noto\'g\'ri Ism' // ism orqali ruxsat olishga urinish
  });
  assert(r.status === 201 && /^[A-Za-z2-9]{12}$/.test(r.body.password) && /^ST[A-Z2-9]{6}$/.test(r.body.student.username), 'avtomatik student login va parol');
  const studentLogin=r.body.student.username, studentPass=r.body.password;
  const studentId = r.body.student.id;
  assert(r.body.student.teacher_id === teacherId, 'yangi o\'quvchi teacher_id bilan bog\'landi');
  noPasswords(r.body.student, 'yaratilgan student obyektida parol yo\'q');

  r = await post('/api/admin/parents', admin, {
    first_name: 'Sinov', last_name: 'Otaona', phone: '+998900000002',
    username: 'PRNTEST', password: 'parol123', student_ids: [studentId]
  });
  assert(r.status === 201 && /^[A-Za-z2-9]{12}$/.test(r.body.password) && /^PR[A-Z2-9]{6}$/.test(r.body.parent.username), 'avtomatik parent login va parol');
  const parentLogin=r.body.parent.username, parentPass=r.body.password;
  const parentId = r.body.parent.id;
  noPasswords(r.body.parent, 'yaratilgan parent obyektida parol yo\'q');

  const teacher = await login('teacher', teacherLogin, teacherPass);
  const student = await login('student', studentLogin, studentPass);
  const parent = await login('parent', parentLogin, parentPass);

  // Yaratishdan keyin ro'yxatlarda parol yo'q
  noPasswords((await get('/api/admin/students', admin)).body, 'yaratishdan keyin students API parol qaytarmaydi');
  noPasswords((await get('/api/admin/teachers', admin)).body, 'yaratishdan keyin teachers API parol qaytarmaydi');
  noPasswords((await get('/api/admin/parents', admin)).body, 'yaratishdan keyin parents API parol qaytarmaydi');

  // Yangi o'qituvchi faqat o'z teacher_id o'quvchisini ko'radi (ism noto'g'ri bo'lsa ham)
  assert((await get('/api/teacher/me', teacher)).body.students.length === 1, 'yangi teacher o\'z o\'quvchisini teacher_id orqali ko\'radi');
  assert((await post('/api/attendance', teacher, { student_id: 2, date: '2026-12-26', status: 'keldi' })).status === 403,
    'yangi teacher eski o\'quvchiga ruxsat olmaydi');

  // ---------- 4. Davomat, baholar, guruhlar, jadval, to'lovlar ----------
  assert((await post('/api/attendance', teacher, { student_id: studentId, date: '2026-12-26', status: 'keldi' })).status === 200, 'teacher davomat keldi');
  assert((await post('/api/attendance', teacher, { student_id: studentId, date: '2026-12-25', status: 'kechikdi' })).status === 200, 'teacher davomat kechikdi');
  assert((await post('/api/attendance', teacher, { student_id: studentId, date: '2026-12-24', status: 'kelmadi' })).status === 200, 'teacher davomat kelmadi');
  assert((await post('/api/attendance', teacher, { student_id: studentId, date: '2026-12-24', status: 'keldi' })).status === 200, 'davomat yangilanadi (UPSERT)');

  assert((await post('/api/grades', teacher, { student_id: studentId, subject: 'Matematika', grade: 5, comment: 'A\'lo', date: '2026-12-26' })).status === 201, 'teacher baho 5');
  assert((await post('/api/grades', teacher, { student_id: studentId, subject: 'Fizika', grade: 3, comment: 'O\'rtacha', date: '2026-12-25' })).status === 201, 'teacher baho 3');
  assert((await post('/api/grades', teacher, { student_id: studentId, subject: 'Fizika', grade: 6 })).status === 400, 'baho 1-5 chegarasi');

  const sSum = await get('/api/student/summary', student);
  assert(sSum.status === 200 && sSum.body.averageGrade === 4, 'o\'quvchi o\'rtacha baho = 4');
  assert(sSum.body.attendanceStats.percent === 100, 'o\'quvchi davomat foizi = 100');
  const pSum = await get(`/api/children/${studentId}/summary`, parent);
  assert(pSum.status === 200 && pSum.body.averageGrade === 4, 'ota-ona farzand baholarini ko\'radi');
  assert((await get('/api/results', admin)).body.results.some((x) => x.id === studentId), 'admin barcha natijalarni ko\'radi');

  r = await post('/api/admin/groups', admin, {
    name: 'Yangi Sinov Guruhi', teacher_id: teacherId, student_ids: [studentId]
  });
  assert(r.status === 201, 'admin guruh yaratish');
  const groupId = r.body.group.id;
  r = await post('/api/admin/schedule', admin, {
    group_id: groupId, day_of_week: 1, start_time: '10:00', end_time: '11:30',
    subject: 'Matematika', room: '201'
  });
  assert(r.status === 201, 'admin dars jadvali yaratish');
  const lessonId = r.body.lesson.id;
  assert((await get('/api/schedule', teacher)).body.schedule.some((x) => x.id === lessonId), 'teacher o\'z jadvalini ko\'radi');
  assert((await get('/api/schedule', student)).body.schedule.some((x) => x.id === lessonId), 'student o\'z jadvalini ko\'radi');
  assert((await get('/api/schedule', parent)).body.schedule.some((x) => x.id === lessonId), 'parent farzand jadvalini ko\'radi');
  assert(!(await get('/api/schedule', teacher4)).body.schedule.some((x) => x.id === lessonId), 'boshqa teacher begona jadvalni ko\'rmaydi');
  assert((await put(`/api/admin/schedule/${lessonId}`, admin, {
    group_id: groupId, day_of_week: 2, start_time: '12:00', end_time: '13:30', subject: 'Fizika', room: '202'
  })).status === 200, 'darsni tahrirlash');

  r = await post('/api/admin/payments', admin, {
    student_id: studentId, month: '2026-12', amount: 500000, paid_amount: 200000, due_date: '2026-12-20'
  });
  assert(r.status === 200, 'admin oylik to\'lov yaratish');
  const paymentId = r.body.payment.id;
  assert((await post(`/api/admin/payments/${paymentId}/pay`, admin, { amount: 100000, note: 'Naqd' })).status === 200, 'qisman to\'lov qo\'shish');
  const payStudent = await get('/api/payments', student);
  assert(payStudent.status === 200 && payStudent.body.payments.length === 1 && payStudent.body.payments[0].debt === 200000, 'o\'quvchi faqat o\'z to\'lovi va qarzdorligini ko\'radi');
  const payParent = await get('/api/payments', parent);
  assert(payParent.status === 200 && payParent.body.payments.length === 1, 'ota-ona farzand to\'lovini ko\'radi');

  // ---------- 5. Parol yangilash: eski parol va eski sessiyalar bekor ----------
  const studentOldSession = await login('student', studentLogin, studentPass, 'qo\'shimcha sessiya (student)');
  const teacherOldSession = await login('teacher', teacherLogin, teacherPass, 'qo\'shimcha sessiya (teacher)');
  const parentOldSession = await login('parent', parentLogin, parentPass, 'qo\'shimcha sessiya (parent)');

  r = await post(`/api/admin/students/${studentId}/password`, admin, { password: 'yangi123' });
  assert(r.status === 200 && r.body.password !== studentPass && r.body.password.length === 12, 'admin student parolini yangiladi (bir marta qaytarildi)');
  const studentReset=r.body.password;
  assert((await post('/api/login', null, { role: 'student', username: studentLogin, password: studentPass })).status === 401, 'student eski paroli ishlamaydi');
  assert((await get('/api/me', studentOldSession)).status === 401, 'student eski sessiyasi bekor qilindi');
  assert((await get('/api/me', student)).status === 401, 'student joriy sessiyasi ham bekor qilindi');
  const studentNew = await login('student', studentLogin, studentReset, 'student yangi parol bilan login');

  r = await post(`/api/admin/teachers/${teacherId}/password`, admin, { password: 'yangi456' });
  assert(r.status === 200 && r.body.password !== teacherPass && r.body.password.length === 12, 'admin teacher parolini yangiladi');
  const teacherReset=r.body.password;
  assert((await post('/api/login', null, { role: 'teacher', username: teacherLogin, password: teacherPass })).status === 401, 'teacher eski paroli ishlamaydi');
  assert((await get('/api/me', teacherOldSession)).status === 401, 'teacher eski sessiyasi bekor qilindi');
  const teacherNew = await login('teacher', teacherLogin, teacherReset, 'teacher yangi parol bilan login');

  r = await post(`/api/admin/parents/${parentId}/password`, admin, { password: 'yangi789' });
  assert(r.status === 200 && r.body.password !== parentPass && r.body.password.length === 12, 'admin parent parolini yangiladi');
  const parentReset=r.body.password;
  assert((await post('/api/login', null, { role: 'parent', username: parentLogin, password: parentPass })).status === 401, 'parent eski paroli ishlamaydi');
  assert((await get('/api/me', parentOldSession)).status === 401, 'parent eski sessiyasi bekor qilindi');
  const parentNew = await login('parent', parentLogin, parentReset, 'parent yangi parol bilan login');

  // Managed accounts cannot change their own passwords.
  const studentSecondSession=await login('student',studentLogin,studentReset,'student ikkinchi sessiya');
  assert((await post('/api/settings/password',studentNew,{current_password:studentReset,new_password:'oxirgi123'})).status===403,'student parolni o‘zgartira olmaydi');
  assert((await get('/api/me',studentSecondSession)).status===200,'rad etilgan urinish sessiyani bekor qilmaydi');
  const studentFinal=studentNew;
  assert((await get('/api/student/summary',studentFinal)).status===200,'student sessiyasi ishlaydi');

  // ---------- 6. Profil, sozlamalar va tozalash ----------
  assert((await put('/api/profile', studentFinal, { first_name: 'Sinov', last_name: 'Oquvchi2' })).status === 200, 'o\'quvchi profilini tahrirlash');
  assert((await put('/api/profile', parentNew, { first_name: 'Sinov', last_name: 'Otaona2', phone: '+998900000009' })).status === 200, 'ota-ona profilini tahrirlash');
  assert((await put('/api/settings', teacherNew, { theme: 'light', notifications: false })).status === 200, 'sozlamalarni saqlash');
  const st = await get('/api/settings', teacherNew);
  assert(st.body.theme === 'light' && st.body.notifications === false, 'sozlamalar bazada saqlanadi');

  await del(`/api/admin/schedule/${lessonId}`, admin);
  await del(`/api/admin/groups/${groupId}`, admin);
  await del(`/api/admin/parents/${parentId}`, admin);
  await del(`/api/admin/students/${studentId}`, admin);
  await del(`/api/admin/teachers/${teacherId}`, admin);

  console.log('\nBARCHA BOSQICHLAR MUVAFFAQIYATLI O\'TDI');
}

main().catch((e) => { console.error(e); process.exit(1); });
