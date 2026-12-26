// Sinov bazasida (ELITE_DB_PATH) barcha bosqichlar va ruxsatlar tekshiriladi
const BASE = process.env.TEST_BASE || 'http://localhost:3001';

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

async function login(role, username, password) {
  const r = await post('/api/login', null, { role, username, password });
  assert(r.status === 200, `login ${role} ${username}`);
  return r.cookie;
}

async function main() {
  const admin = await login('admin', 'admin01', 'admin123');

  // Test o'qituvchi, o'quvchi va ota-ona yaratish (faqat sinov bazasida)
  let r = await post('/api/admin/teachers', admin, {
    first_name: 'Sinov', last_name: 'Oqituvchi', phone: '+998900000001',
    teacher_code: 'TCHTEST', password: 'parol123', salary: 1000000, students_count: 0, status: 'Faol'
  });
  assert(r.status === 201, 'admin teacher yaratish');
  const teacherId = r.body.teacher.id;

  r = await post('/api/admin/students', admin, {
    first_name: 'Sinov', last_name: 'Oquvchi', student_code: 'STUTEST',
    password: 'parol123', group_name: 'Sinov Guruhi', teacher_name: 'Sinov Oqituvchi'
  });
  assert(r.status === 201, 'admin student yaratish');
  const studentId = r.body.student.id;

  r = await post('/api/admin/parents', admin, {
    first_name: 'Sinov', last_name: 'Otaona', phone: '+998900000002',
    username: 'PRNTEST', password: 'parol123', student_ids: [studentId]
  });
  assert(r.status === 201, 'admin parent yaratish');
  const parentId = r.body.parent.id;

  const teacher = await login('teacher', 'TCHTEST', 'parol123');
  const student = await login('student', 'STUTEST', 'parol123');
  const parent = await login('parent', 'PRNTEST', 'parol123');

  // Ruxsatlar: boshqa rol API larini chaqira olmaslik
  assert((await get('/api/results', teacher)).status === 403, 'teacher /api/results taqiqlangan');
  assert((await get('/api/admin/parents', parent)).status === 403, 'parent admin API taqiqlangan');
  assert((await post('/api/grades', student, { student_id: studentId, grade: 5, subject: 'Math', date: '2026-12-26' })).status === 403, 'student baho qo\'ya olmaydi');

  // 1-bosqich: Davomat va baholar
  assert((await post('/api/attendance', teacher, { student_id: studentId, date: '2026-12-26', status: 'keldi' })).status === 200, 'teacher davomat keldi');
  assert((await post('/api/attendance', teacher, { student_id: studentId, date: '2026-12-25', status: 'kechikdi' })).status === 200, 'teacher davomat kechikdi');
  assert((await post('/api/attendance', teacher, { student_id: studentId, date: '2026-12-24', status: 'kelmadi' })).status === 200, 'teacher davomat kelmadi');
  assert((await post('/api/attendance', teacher, { student_id: studentId, date: '2026-12-24', status: 'keldi' })).status === 200, 'davomat yangilanadi (UPSERT)');
  assert((await post('/api/attendance', teacher, { student_id: 2, date: '2026-12-26', status: 'keldi' })).status === 403, 'begona o\'quvchiga davomat taqiqlangan');

  assert((await post('/api/grades', teacher, { student_id: studentId, subject: 'Matematika', grade: 5, comment: 'A\'lo', date: '2026-12-26' })).status === 201, 'teacher baho 5');
  assert((await post('/api/grades', teacher, { student_id: studentId, subject: 'Fizika', grade: 3, comment: 'O\'rtacha', date: '2026-12-25' })).status === 201, 'teacher baho 3');
  assert((await post('/api/grades', teacher, { student_id: studentId, subject: 'Fizika', grade: 6 })).status === 400, 'baho 1-5 chegarasi');
  assert((await post('/api/grades', teacher, { student_id: 2, grade: 5 })).status === 403, 'begona o\'quvchiga baho taqiqlangan');

  const sSum = await get('/api/student/summary', student);
  assert(sSum.status === 200 && sSum.body.averageGrade === 4, 'o\'quvchi o\'rtacha baho = 4');
  assert(sSum.body.attendanceStats.percent === 100, 'o\'quvchi davomat foizi (2 keldi+kechikdi / 2) = 100');
  const pSum = await get(`/api/children/${studentId}/summary`, parent);
  assert(pSum.status === 200 && pSum.body.averageGrade === 4, 'ota-ona farzand baholarini ko\'radi');
  assert((await get('/api/children/2/summary', parent)).status === 403, 'ota-ona begona farzandni ko\'ra olmaydi');
  assert((await get('/api/results', admin)).body.results.some(x => x.id === studentId), 'admin barcha natijalarni ko\'radi');

  // 3-bosqich: Guruhlar va jadval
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
  assert((await get('/api/schedule', teacher)).body.schedule.some(x => x.id === lessonId), 'teacher o\'z jadvalini ko\'radi');
  assert((await get('/api/schedule', student)).body.schedule.some(x => x.id === lessonId), 'student o\'z jadvalini ko\'radi');
  assert((await get('/api/schedule', parent)).body.schedule.some(x => x.id === lessonId), 'parent farzand jadvalini ko\'radi');
  assert((await put(`/api/admin/schedule/${lessonId}`, admin, {
    group_id: groupId, day_of_week: 2, start_time: '12:00', end_time: '13:30', subject: 'Fizika', room: '202'
  })).status === 200, 'darsni tahrirlash');

  // 4-bosqich: To'lovlar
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

  // 5-bosqich: Profil
  assert((await put('/api/profile', student, { first_name: 'Sinov', last_name: 'Oquvchi2' })).status === 200, 'o\'quvchi profilini tahrirlash');
  assert((await put('/api/profile', parent, { first_name: 'Sinov', last_name: 'Otaona2', phone: '+998900000009' })).status === 200, 'ota-ona profilini tahrirlash');

  // 6-bosqich: Sozlamalar
  assert((await put('/api/settings', teacher, { theme: 'light', notifications: false })).status === 200, 'sozlamalarni saqlash');
  const st = await get('/api/settings', teacher);
  assert(st.body.theme === 'light' && st.body.notifications === false, 'sozlamalar bazada saqlanadi');
  assert((await post('/api/settings/password', teacher, { current_password: 'notofri', new_password: 'yangiparol' })).status === 400, 'eski parol noto\'g\'ri rad etiladi');
  assert((await post('/api/settings/password', teacher, { current_password: 'parol123', new_password: 'yangiparol' })).status === 200, 'parol o\'zgartirish');
  const teacher2 = await login('teacher', 'TCHTEST', 'yangiparol');
  assert(!!teacher2, 'yangi parol bilan login ishlaydi');

  // Tozalash (sinov bazasida)
  await del(`/api/admin/schedule/${lessonId}`, admin);
  await del(`/api/admin/groups/${groupId}`, admin);
  await del(`/api/admin/parents/${parentId}`, admin);
  await del(`/api/admin/students/${studentId}`, admin);
  await del(`/api/admin/teachers/${teacherId}`, admin);

  console.log('\nBARCHA BOSQICHLAR MUVAFFAQIYATLI O\'TDI');
}

main().catch((e) => { console.error(e); process.exit(1); });
