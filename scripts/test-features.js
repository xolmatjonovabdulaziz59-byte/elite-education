// Yangi 5 funksiya bo'yicha alohida test bazasida to'liq sinov (4 rol + ruxsatlar)
const BASE = process.env.TEST_BASE || 'http://localhost:3001';
const { USERS } = require('./test-fixtures');
let passed = 0;

function assert(cond, label) {
  if (!cond) throw new Error('XATO: ' + label);
  passed++;
  console.log('OK:', label);
}
async function req(path, cookie, options) {
  const res = await fetch(BASE + path, Object.assign({
    redirect: 'manual',
    headers: Object.assign({ 'Content-Type': 'application/json' }, cookie ? { Cookie: cookie } : {}),
  }, options || {}));
  const text = await res.text();
  let body = {};
  try { body = JSON.parse(text); } catch { body = text; }
  return { status: res.status, body, cookie: (res.headers.get('set-cookie') || '').split(';')[0], headers: res.headers };
}
const get = (p, c) => req(p, c);
const post = (p, c, b) => req(p, c, { method: 'POST', body: JSON.stringify(b) });
const put = (p, c, b) => req(p, c, { method: 'PUT', body: JSON.stringify(b) });
const del = (p, c) => req(p, c, { method: 'DELETE' });
async function login(role, username, password) {
  const r = await post('/api/login', null, { role, username, password });
  assert(r.status === 200, `login ${role} ${username}`);
  return r.cookie;
}
const sampleFile = (name, content) => ({
  filename: name,
  data_base64: Buffer.from(content).toString('base64'),
});

async function main() {
  const admin = await login(USERS.admin.role, USERS.admin.username, USERS.admin.password);
  const teacher4 = await login(USERS.teacher4.role, USERS.teacher4.username, USERS.teacher4.password);
  const teacher5 = await login(USERS.teacher5.role, USERS.teacher5.username, USERS.teacher5.password);
  const student3 = await login(USERS.student3.role, USERS.student3.username, USERS.student3.password);
  const student2 = await login(USERS.student2.role, USERS.student2.username, USERS.student2.password);
  const parent3 = await login(USERS.parent3.role, USERS.parent3.username, USERS.parent3.password);

  // =========================================================
  // 1. UYGA VAZIFALAR
  // =========================================================
  let r = await post('/api/homework', teacher5, {
    group_id: 2, title: 'Begona vazifa', due_date: '2027-01-10',
  });
  assert(r.status === 403, 'teacher5 boshqa guruhga vazifa bera olmaydi');

  r = await post('/api/homework', teacher4, {
    group_id: 2, title: 'Algebra 1-bob', description: '1–10 mashqlar',
    due_date: '2027-01-15', file: sampleFile('topshiriq.txt', 'Vazifa matni'),
  });
  assert(r.status === 201, 'teacher4 o\'z guruhiga fayl bilan vazifa yaratdi');
  const hw1 = r.body.homework;

  r = await post('/api/homework', teacher4, {
    group_id: 2, title: 'Muddati o\'tgan vazifa', due_date: '2020-01-01',
  });
  assert(r.status === 201, 'muddati o\'tgan vazifa yaratildi (holat sinovi)');
  const hwOverdue = r.body.homework;

  const hwStudent = (await get('/api/homework', student3)).body.homework;
  const hwItem1 = hwStudent.find((h) => h.id === hw1.id);
  const hwOver = hwStudent.find((h) => h.id === hwOverdue.id);
  assert(hwItem1 && hwItem1.items[0].status === 'Yangi', 'student3 vazifa holati: Yangi');
  assert(hwOver && hwOver.items[0].status === "Muddati o'tgan", 'student3 muddati o\'tgan holatini ko\'radi');
  assert(!(await get('/api/homework', student2)).body.homework.some((h) => h.id === hw1.id),
    'student2 boshqa guruh vazifasini ko\'rmaydi');

  // Fayl xavfsizligi
  assert((await get('/api/files/' + hw1.file_id, student3)).status === 200, 'student3 vazifa faylini ocha oladi');
  assert((await get('/api/files/' + hw1.file_id, teacher5)).status === 403, 'begona teacher faylni ocha olmaydi');
  assert((await get('/api/files/' + hw1.file_id, student2)).status === 403, 'begona student faylni ocha olmaydi');

  r = await post('/api/homework/' + hw1.id + '/submit', student3, {
    answer_text: 'Mening yechimim', file: sampleFile('javob.txt', 'Javob matni'),
  });
  assert(r.status === 200, 'student3 javob va fayl bilan topshirdi');
  const sub1 = r.body.submission;
  assert((await get('/api/homework', student3)).body.homework.find((h) => h.id === hw1.id).items[0].status === 'Topshirilgan',
    'holat: Topshirilgan');
  assert((await get('/api/files/' + sub1.file_id, teacher4)).status === 200, 'teacher4 topshirilgan faylni ko\'ra oladi');
  assert((await get('/api/files/' + sub1.file_id, student2)).status === 403, 'begona student topshirilgan faylni ocha olmaydi');
  assert((await get('/api/homework/' + hw1.id + '/submissions', teacher5)).status === 403,
    'teacher5 begona vazifa topshiriqlarini ko\'ra olmaydi');
  assert((await post('/api/homework/submissions/' + sub1.id + '/review', teacher5, { grade: 5 })).status === 403,
    'teacher5 begona topshiriqni baholay olmaydi');

  r = await post('/api/homework/submissions/' + sub1.id + '/review', teacher4, { grade: 5, comment: 'A\'lo bajarildi' });
  assert(r.status === 200 && r.body.submission.grade === 5, 'teacher4 baho va izoh qoldirdi');
  assert((await get('/api/homework', student3)).body.homework.find((h) => h.id === hw1.id).items[0].status === 'Tekshirilgan',
    'holat: Tekshirilgan');
  assert((await post('/api/homework/' + hw1.id + '/submit', student3, { answer_text: 'Qayta' })).status === 400,
    'tekshirilgan vazifani qayta topshirib bo\'lmaydi');

  const parentHw = (await get('/api/homework', parent3)).body.homework.find((h) => h.id === hw1.id);
  assert(parentHw && parentHw.items[0].status === 'Tekshirilgan' && parentHw.items[0].submission.grade === 5,
    'ota-ona farzandining vazifa holati va bahosini ko\'radi');

  r = await post('/api/homework', teacher4, {
    group_id: 2, title: 'Noto\'g\'ri fayl', due_date: '2027-02-01',
    file: sampleFile('virus.exe', 'MZ'),
  });
  assert(r.status === 400, 'ruxsat etilmagan fayl formati rad etiladi');
  r = await post('/api/homework', teacher4, {
    group_id: 2, title: 'Katta fayl', due_date: '2027-02-01',
    file: { filename: 'katta.pdf', data_base64: Buffer.alloc(6 * 1024 * 1024, 65).toString('base64') },
  });
  assert(r.status === 400, '5 MB dan katta fayl rad etiladi');

  // Ikkinchi vazifa (Faol o'quvchi nishoni uchun)
  r = await post('/api/homework', teacher4, {
    group_id: 2, title: 'Geometriya', due_date: '2027-01-20',
  });
  assert(r.status === 201, 'ikkinchi vazifa yaratildi');
  assert((await post('/api/homework/' + r.body.homework.id + '/submit', student3, { answer_text: 'Yechim' })).status === 200,
    'ikkinchi vazifa topshirildi');

  // =========================================================
  // 2. TEST VA IMTIHONLAR
  // =========================================================
  const questions = [
    { question: '2 + 2 = ?', options: ['3', '4', '5'], correct_index: 1, points: 5 },
    { question: 'Toshkent qaysi davlatda?', options: ['O\'zbekiston', 'Qozog\'iston'], correct_index: 0, points: 5 },
  ];
  r = await post('/api/tests', teacher5, { group_id: 2, title: 'Begona test', time_limit_min: 10, max_score: 10, questions });
  assert(r.status === 403, 'teacher5 boshqa guruhga test yaratolmaydi');

  r = await post('/api/tests', teacher4, {
    group_id: 2, title: 'Matematika testi', description: 'Sinov', time_limit_min: 10, max_score: 10, questions,
  });
  assert(r.status === 201, 'teacher4 test yaratdi');
  const testId = r.body.test.id;

  r = await get('/api/tests/' + testId, student3);
  assert(r.status === 200 && r.body.test.questions.length === 2 && !JSON.stringify(r.body.test.questions).includes('correct_index'),
    'test boshlanishidan oldin to\'g\'ri javoblar yuborilmaydi');
  assert((await get('/api/tests/' + testId, student2)).status === 403, 'student2 begona testni ko\'ra olmaydi');
  assert((await get('/api/tests/' + testId, parent3)).body.test.include_answers === false,
    'ota-onaga to\'g\'ri javob kaliti yuborilmaydi');

  r = await post('/api/tests/' + testId + '/start', student3);
  assert(r.status === 200 && !JSON.stringify(r.body.questions).includes('correct_index'),
    'test davomida ham to\'g\'ri javoblar yashiriladi');
  const attemptId = r.body.attempt.id;
  const qIds = r.body.questions.map((q) => q.id);
  const answers = {};
  answers[String(qIds[0])] = 1; // to'g'ri
  answers[String(qIds[1])] = 1; // noto'g'ri

  r = await post('/api/tests/attempts/' + attemptId + '/submit', student3, { answers });
  assert(r.status === 200 && r.body.score === 5 && r.body.max_score === 10 && r.body.percent === 50,
    'test avtomatik baholandi: 5 / 10');
  assert(r.body.details.some((d) => d.correct_index === 0), 'to\'g\'ri javoblar faqat test tugagandan keyin qaytarildi');
  assert((await post('/api/tests/attempts/' + attemptId + '/submit', student3, { answers })).status === 409,
    'tugatilgan testni qayta topshirib bo\'lmaydi');

  r = await get('/api/tests/' + testId, student3);
  assert(r.body.test.include_answers === true && r.body.test.attempt.score === 5, 'o\'quvchi tugagach natija va tahlilni ko\'radi');
  r = await get('/api/tests/' + testId, teacher4);
  assert(r.body.test.include_answers === true && r.body.test.attempts.length === 1, 'teacher javob kaliti va natijalarni ko\'radi');

  r = await get('/api/tests/results', admin);
  assert(r.status === 200 && r.body.results.some((x) => x.student_id === 3 && x.score === 5), 'admin umumiy test natijalarini ko\'radi');
  r = await get('/api/tests/results', parent3);
  assert(r.status === 200 && r.body.results.length > 0 && r.body.results.every((x) => x.student_id === 3),
    'ota-ona faqat farzandining test natijasini ko\'radi');

  // =========================================================
  // 3. BILDIRISHNOMALAR (barcha 6 tur)
  // =========================================================
  assert((await post('/api/grades', teacher4, { student_id: 3, subject: 'Algebra', grade: 5, date: '2026-12-27' })).status === 201,
    'yangi baho qo\'yildi (bildirishnoma sinovi)');
  assert((await post('/api/attendance', teacher4, { student_id: 3, date: '2026-12-27', status: 'keldi' })).status === 200,
    'davomat belgilandi (bildirishnoma sinovi)');
  assert((await post('/api/admin/schedule', admin, {
    group_id: 2, day_of_week: 2, start_time: '14:00', end_time: '15:00', subject: 'Geometriya', room: '101'
  })).status === 201, 'jadvalga dars qo\'shildi (bildirishnoma sinovi)');
  assert((await post('/api/admin/payments', admin, {
    student_id: 3, month: '2027-01', amount: 500000, paid_amount: 0, due_date: '2027-01-10'
  })).status === 200, 'qarzdorlik yaratildi (bildirishnoma sinovi)');

  r = await get('/api/notifications', student3);
  const typesStudent = new Set(r.body.notifications.map((n) => n.type));
  ['grade', 'homework', 'test', 'attendance', 'schedule', 'payment'].forEach((t) =>
    assert(typesStudent.has(t), `student3 uchun ${t} bildirishnomasi yaratildi`));
  r = await get('/api/notifications', parent3);
  const typesParent = new Set(r.body.notifications.map((n) => n.type));
  ['grade', 'homework', 'test', 'attendance', 'schedule', 'payment'].forEach((t) =>
    assert(typesParent.has(t), `parent3 uchun ${t} bildirishnomasi yaratildi`));

  const beforeUnread = r.body.unread;
  const firstId = r.body.notifications.find((n) => !n.is_read).id;
  assert((await post('/api/notifications/' + firstId + '/read', parent3)).status === 200, 'bitta bildirishnoma o\'qilgan belgilandi');
  assert((await get('/api/notifications', parent3)).body.unread === beforeUnread - 1, 'o\'qilmaganlar soni kamaydi');
  assert((await post('/api/notifications/read-all', parent3)).body.unread === 0, 'barcha bildirishnomalar o\'qilgan belgilandi');
  assert((await post('/api/notifications/' + firstId + '/read', student2)).status === 404,
    'boshqa foydalanuvchi bildirishnomasini o\'qilgan qilib bo\'lmaydi');

  // Sozlamalar: notifications = 0 bo'lsa yangi bildirishnoma yaratilmaydi
  await put('/api/settings', student3, { theme: 'dark', notifications: false });
  const cntBefore = (await get('/api/notifications', student3)).body.notifications.length;
  await post('/api/grades', teacher4, { student_id: 3, subject: 'Fizika', grade: 4, date: '2026-12-26' });
  assert((await get('/api/notifications', student3)).body.notifications.length === cntBefore,
    'sozlamada bildirishnomalar o\'chirilgan bo\'lsa yuborilmaydi');
  await put('/api/settings', student3, { theme: 'dark', notifications: true });

  // =========================================================
  // 4. XABARLAR
  // =========================================================
  r = await get('/api/messages/threads', teacher4);
  assert(r.status === 200 && r.body.my_teacher_id === 4 && r.body.threads.some((t) => t.parent_id === 3),
    'teacher4 biriktirilgan ota-ona chatini ko\'radi');
  r = await get('/api/messages/threads', parent3);
  assert(r.status === 200 && r.body.my_parent_id === 3 && r.body.threads.some((t) => t.teacher_id === 4),
    'parent3 farzandining o\'qituvchisi chatini ko\'radi');
  assert(!(await get('/api/messages/threads', teacher5)).body.threads.some((t) => t.parent_id === 3),
    'teacher5 boshqa guruh ota-onasi bilan chat ko\'rmaydi');
  assert((await get('/api/messages/threads', student3)).status === 403, 'student xabarlar bo\'limiga kira olmaydi');
  assert((await get('/api/messages/threads', admin)).status === 403, 'admin shaxsiy chatlarga kira olmaydi');

  r = await post('/api/messages/4/3', teacher4, { body: 'Assalomu alaykum, baholari yaxshi' });
  assert(r.status === 201, 'teacher4 ota-onaga xabar yubordi');
  assert((await get('/api/messages/unread', parent3)).body.unread >= 1, 'yangi xabar belgisi (unread) ishlaydi');
  assert((await get('/api/messages/threads', parent3)).body.threads[0].unread >= 1, 'chat ro\'yxatida o\'qilmagan xabar soni ko\'rinsin');
  r = await get('/api/messages/4/3', parent3);
  assert(r.status === 200 && r.body.messages.some((m) => m.body.includes('Assalomu alaykum')),
    'parent3 xabar tarixini ko\'radi');
  assert((await get('/api/messages/unread', parent3)).body.unread === 0, 'chat ochilgach xabarlar o\'qilgan bo\'ladi');
  assert((await post('/api/messages/4/3', parent3, { body: 'Rahmat, o\'qituvchi' })).status === 201,
    'parent3 javob yubordi');
  assert((await get('/api/messages/4/3', teacher4)).body.messages.some((m) => m.body.includes('Rahmat')),
    'teacher4 ota-ona javobini ko\'radi');

  // Ruxsatsiz chatga kirish / yozish
  assert((await get('/api/messages/4/3', teacher5)).status === 403, 'teacher5 begona chatni o\'qiy olmaydi');
  assert((await post('/api/messages/4/3', teacher5, { body: 'Hack' })).status === 403, 'teacher5 begona chatga yozolmaydi');
  assert((await get('/api/messages/5/3', parent3)).status === 403, 'parent3 begona teacher bilan chat ocholmaydi');
  assert((await post('/api/messages/5/3', parent3, { body: 'Hack' })).status === 403, 'parent3 begona chatga yozolmaydi');
  assert((await post('/api/messages/4/3', student3, { body: 'Hack' })).status === 403, 'student xabar yubora olmaydi');

  // =========================================================
  // 5. REYTING VA YUTUQLAR
  // =========================================================
  r = await get('/api/rating', student3);
  assert(r.status === 200 && r.body.personal === true && r.body.rows.length === 1, 'student3 faqat o\'z reytingini ko\'radi');
  const mine = r.body.rows[0];
  assert(mine.rank === 1 && mine.total > 0 && r.body.rules.text.length > 50,
    'student3 o\'rni, ballari va hisoblash qoidalari mavjud');
  assert(!JSON.stringify(r.body).includes('Abdulaziz'), 'boshqa o\'quvchining shaxsiy ma\'lumoti oshkor qilinmaydi');
  const badges = mine.badges.map((b) => b.key);
  assert(badges.includes('excellent'), "A'lochi nishoni berildi");
  assert(badges.includes('perfect-attendance'), '100% davomat nishoni berildi');
  assert(badges.includes('active'), "Faol o'quvchi nishoni berildi");

  r = await get('/api/rating', parent3);
  assert(r.status === 200 && r.body.personal === true && r.body.rows.length === 1 && r.body.rows[0].student_id === 3,
    'ota-ona faqat farzandining reytingini ko\'radi');
  assert(!JSON.stringify(r.body).includes('Abdulaziz'), 'ota-onaga boshqa o\'quvchi ma\'lumoti oshkor qilinmaydi');

  r = await get('/api/rating?group_id=2', teacher4);
  assert(r.status === 200 && !r.body.personal && r.body.rows.some((x) => x.student_id === 3),
    'teacher4 guruh reytingini ko\'radi');
  r = await get('/api/rating?group_id=2', admin);
  assert(r.status === 200 && !r.body.personal && r.body.rows.length >= 1, 'admin guruh reytingini ko\'radi');
  assert(!(await get('/api/rating?group_id=2', teacher5)).body.rows.length, 'teacher5 begona guruh reytingini ko\'rmaydi');

  // Top 3 nishoni: guruhda 2 o'quvchi bo'lganda
  r = await post('/api/admin/students', admin, {
    first_name: 'Reyting', last_name: 'Sinov', student_code: 'RTTEST', password: 'Synth-Rating-2026!',
    group_name: 'SYNTH-GURUH-2', teacher_id: 4,
  });
  assert(r.status === 201, 'Top 3 sinovi uchun ikkinchi o\'quvchi qo\'shildi');
  const extraStudent = r.body.student;
  r = await get('/api/rating?group_id=2', student3);
  assert(r.status === 200 && r.body.rows[0].badges.some((b) => b.key === 'top3'), 'Top 3 nishoni ishlaydi');
  await del('/api/admin/students/' + extraStudent.id, admin);

  // Sahifa marshrutlari (46 ta view, har bir rol o'z bo'limiga)
  const pageCases = [
    ['/admin/homework', admin, 200], ['/admin/tests', admin, 200], ['/admin/rating', admin, 200], ['/admin/messages', admin, 200],
    ['/teacher/homework', teacher4, 200], ['/teacher/tests', teacher4, 200], ['/teacher/messages', teacher4, 200], ['/teacher/rating', teacher4, 200],
    ['/student/homework', student3, 200], ['/student/tests', student3, 200], ['/student/rating', student3, 200],
    ['/parent/homework', parent3, 200], ['/parent/tests', parent3, 200], ['/parent/messages', parent3, 200], ['/parent/rating', parent3, 200],
    ['/student/messages', student3, 302], ['/teacher/rating', student2, 302], ['/admin/homework', teacher4, 302],
  ];
  for (const [url, cookie, expect] of pageCases) {
    const res = await req(url, cookie);
    assert(res.status === expect, `sahifa ruxsati ${url} → ${expect}`);
  }
  for (const sc of ['/js/features.js', '/style.css']) {
    assert((await get(sc, admin)).status === 200, 'statik fayl ' + sc);
  }

  console.log(`\nYANGI FUNKSIYALAR: ${passed} ta tekshiruv muvaffaqiyatli o'tdi`);
}

main().catch((e) => { console.error(e); process.exit(1); });
