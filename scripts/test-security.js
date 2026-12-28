// ELITE EDUCATION — xavfsizlik sinovlari (faqat sun'iy foydalanuvchilar va izolyatsiya qilingan DB)
const path = require('path');
const { spawnSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const { USERS, NEW_PASSWORD, NEW_PASSWORD_2, NEW_PASSWORD_3, assertIsolatedDbPath } = require('./test-fixtures');

const BASE = process.env.SECURITY_BASE || 'http://localhost:3007';
const DB_PATH = assertIsolatedDbPath(process.env.ELITE_DB_PATH || path.join(__dirname, '..', 'data', 'backups', '_security-test.db'));
let passed = 0;

function assert(cond, label) {
  if (!cond) throw new Error('XATO: ' + label);
  passed++;
  console.log('OK:', label);
}

async function req(urlPath, cookie, options) {
  const res = await fetch(BASE + urlPath, Object.assign({
    redirect: 'manual',
    headers: Object.assign({ 'Content-Type': 'application/json' }, cookie ? { Cookie: cookie } : {}),
  }, options || {}));
  const text = await res.text();
  let body = {};
  try { body = JSON.parse(text); } catch { body = text; }
  return { status: res.status, body, text, cookie: (res.headers.get('set-cookie') || '').split(';')[0], headers: res.headers };
}
const get = (p, c) => req(p, c);
const post = (p, c, b) => req(p, c, { method: 'POST', body: JSON.stringify(b) });
const put = (p, c, b) => req(p, c, { method: 'PUT', body: JSON.stringify(b) });
const del = (p, c, b) => req(p, c, { method: 'DELETE' });

async function login(role, username, password, label) {
  const r = await post('/api/login', null, { role, username, password });
  assert(r.status === 200, label || `login ${username}`);
  return r.cookie;
}

function noSecrets(text, label) {
  const secrets = Object.values(USERS).map((u) => u.password)
    .concat([NEW_PASSWORD, NEW_PASSWORD_2, NEW_PASSWORD_3]);
  assert(!/"password"\s*:|password_hash|plain_password_enc|\$2[aby]\$\d{2}\$/.test(text)
    && !secrets.some((s) => text.includes(s)), label);
}

function startWithoutEnv(overrides) {
  const env = Object.assign({}, process.env, { ELITE_DOTENV_FILE: path.join(__dirname, '..', 'data', 'backups', '__no-env-file__') }, overrides);
  for (const k of Object.keys(overrides)) {
    if (overrides[k] === null) delete env[k];
  }
  return spawnSync(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env,
    encoding: 'utf8',
    timeout: 15000,
  });
}

async function main() {
  // ---------- 1. Muhit o'zgaruvchilari va zaif standart kalitlarning yo'qligi ----------
  let r = startWithoutEnv({ SESSION_SECRET: null, PORT: '3097', ELITE_DB_PATH: DB_PATH });
  assert(r.status !== 0 && /SESSION_SECRET/.test(String(r.stdout) + String(r.stderr)),
    'SESSION_SECRET belgilanmasa server ishga tushmaydi');
  r = startWithoutEnv({ SESSION_SECRET: 'elite-education-secret-change-me', PORT: '3097', ELITE_DB_PATH: DB_PATH });
  assert(r.status !== 0 && /SESSION_SECRET/.test(String(r.stdout) + String(r.stderr)),
    'zaif standart SESSION_SECRET rad etiladi');
  r = startWithoutEnv({ SESSION_SECRET: 'short', PORT: '3097', ELITE_DB_PATH: DB_PATH });
  assert(r.status !== 0, 'qisqa SESSION_SECRET rad etiladi');
  r = startWithoutEnv({ SESSION_SECRET: 'replace-with-at-least-32-random-characters', PORT: '3097', ELITE_DB_PATH: DB_PATH });
  assert(r.status !== 0, '.env.example dagi namuna SESSION_SECRET rad etiladi');

  const emptyDb = path.join(__dirname, '..', 'data', 'backups', '_security-empty.db');
  for (const suffix of ['', '-wal', '-shm']) {
    const f = emptyDb + suffix;
    if (require('fs').existsSync(f)) require('fs').unlinkSync(f);
  }
  r = startWithoutEnv({ PORT: '3097', ELITE_DB_PATH: emptyDb, SESSION_SECRET: 'synthetic-test-session-secret-0123456789', ELITE_ADMIN_PASSWORD: null });
  assert(r.status !== 0 && /ELITE_ADMIN_PASSWORD/.test(String(r.stdout) + String(r.stderr)),
    'yangi bo\'sh bazada ELITE_ADMIN_PASSWORD bo\'lmasa server ishga tushmaydi');
  r = startWithoutEnv({ PORT: '3097', ELITE_DB_PATH: emptyDb, SESSION_SECRET: 'synthetic-test-session-secret-0123456789', ELITE_ADMIN_PASSWORD: 'admin123' });
  assert(r.status !== 0 && /ELITE_ADMIN_PASSWORD/.test(String(r.stdout) + String(r.stderr)),
    'zaif boshlang\'ich admin paroli (admin123) rad etiladi');
  for (const suffix of ['', '-wal', '-shm']) {
    const f = emptyDb + suffix;
    if (require('fs').existsSync(f)) require('fs').unlinkSync(f);
  }

  // ---------- 2. Parollar faqat bcrypt hash sifatida saqlanadi ----------
  const db = new DatabaseSync(DB_PATH);
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  assert(!cols.includes('plain_password_enc'), 'plain_password_enc ustuni yo\'q');
  const rows = db.prepare('SELECT username, password_hash FROM users').all();
  assert(rows.length >= 6 && rows.every((row) => /^\$2[aby]\$\d{2}\$/.test(row.password_hash)),
    'barcha hisoblarning paroli bcrypt hash');
  const allPasswords = Object.values(USERS).map((u) => u.password);
  const rawDump = JSON.stringify(db.prepare('SELECT * FROM users').all());
  assert(!allPasswords.some((p) => rawDump.includes(p)), 'bazada ochiq parollar yo\'q');
  db.close();

  // ---------- 3. Hech bir API javobi parol yoki hash qaytarmaydi ----------
  const admin = await login(USERS.admin.role, USERS.admin.username, USERS.admin.password);
  const teacher4 = await login(USERS.teacher4.role, USERS.teacher4.username, USERS.teacher4.password);
  const teacher5 = await login(USERS.teacher5.role, USERS.teacher5.username, USERS.teacher5.password);
  const student2 = await login(USERS.student2.role, USERS.student2.username, USERS.student2.password);
  const student3 = await login(USERS.student3.role, USERS.student3.username, USERS.student3.password);
  const parent3 = await login(USERS.parent3.role, USERS.parent3.username, USERS.parent3.password);

  const readCalls = [
    ['/api/admin/students', admin],
    ['/api/admin/teachers', admin],
    ['/api/admin/parents', admin],
    ['/api/admin/stats', admin],
    ['/api/admin/activity', admin],
    ['/api/admin/groups', admin],
    ['/api/results', admin],
    ['/api/schedule', admin],
    ['/api/payments', admin],
    ['/api/profile', admin],
    ['/api/me', admin],
    ['/api/teacher/me', teacher4],
    ['/api/teacher/students', teacher4],
    ['/api/student/me', student3],
    ['/api/student/summary', student3],
    ['/api/parent/me', parent3],
    ['/api/groups', student3],
    ['/api/schedule', student3],
    ['/api/payments', student3],
    ['/api/homework', student3],
    ['/api/tests', student3],
    ['/api/rating', student3],
    ['/api/notifications', student3],
    ['/api/messages/threads', teacher4],
    ['/api/messages/4/3', teacher4],
    ['/api/messages/4/3', parent3],
    ['/api/tests/results', parent3],
  ];
  for (const [urlPath, cookie] of readCalls) {
    const out = await get(urlPath, cookie);
    assert(out.status === 200, `GET ${urlPath} (200)`);
    noSecrets(out.text, `GET ${urlPath} parol yoki hash qaytarmaydi`);
  }

  // Yangi yaratish / parol yangilashda faqat bir marta ko'rsatiladi
  r = await post('/api/admin/teachers', admin, {
    first_name: 'Sun\'iy', last_name: 'Oqituvchi', phone: '+998000000099',
    teacher_code: 'SYNTH-NEW-TCH', password: NEW_PASSWORD, salary: 0, students_count: 0,
  });
  assert(r.status === 201 && r.body.password === NEW_PASSWORD, 'yangi o\'qituvchi paroli bir marta qaytariladi');
  const newTeacherId = r.body.teacher.id;
  noSecrets(JSON.stringify(r.body.teacher), 'yangi o\'qituvchi obyektida parol yo\'q');
  r = await get('/api/admin/teachers', admin);
  assert(!r.text.includes(NEW_PASSWORD), 'keyingi ro\'yxatda yangi parol ko\'rinmaydi');
  r = await post(`/api/admin/teachers/${newTeacherId}/password`, admin, { password: NEW_PASSWORD_2 });
  assert(r.status === 200 && r.body.password === NEW_PASSWORD_2, 'parol tiklashda yangi parol bir marta qaytariladi');
  assert(!r.text.includes(NEW_PASSWORD), 'parol tiklash javobida eski parol yo\'q');

  // ---------- 4. Rol va egasi bo'yicha server tekshiruvi (403) ----------
  const forbidden = [
    ['/api/admin/students', teacher4],
    ['/api/admin/teachers', student3],
    ['/api/admin/parents', parent3],
    ['/api/results', teacher4],
  ];
  for (const [urlPath, cookie] of forbidden) {
    const out = await get(urlPath, cookie);
    assert(out.status === 403, `rol tekshiruvi: GET ${urlPath} → 403`);
  }
  assert((await post('/api/admin/payments', student3, { student_id: 3, amount: 100000 })).status === 403,
    'rol tekshiruvi: POST /api/admin/payments → 403');
  assert((await post('/api/attendance', teacher4, { student_id: 2, date: '2026-12-26', status: 'keldi' })).status === 403,
    'o\'qituvchi begona o\'quvchiga davomat qo\'ya olmaydi');
  assert((await post('/api/grades', teacher5, { student_id: 3, grade: 5 })).status === 403,
    'o\'qituvchi begona o\'quvchiga baho qo\'ya olmaydi');
  assert((await get('/api/grades?student_id=3', teacher5)).body.grades.every((g) => g.student_id === 2),
    'o\'qituvchi URL orqali begona baholarni ko\'rmaydi');
  assert((await get('/api/attendance?group_id=1', teacher4)).body.attendance.every((a) => a.student_id === 3),
    'o\'qituvchi URL orqali begona davomatni ko\'rmaydi');
  assert((await get('/api/payments', student3)).body.payments.every((p) => p.student_id === 3),
    'o\'quvchi faqat o\'z to\'lovini ko\'radi');
  assert((await get('/api/payments', student2)).body.payments.every((p) => p.student_id === 2),
    'boshqa o\'quvchi faqat o\'z to\'lovini ko\'radi');
  assert((await get('/api/payments', parent3)).body.payments.every((p) => p.student_id === 3),
    'ota-ona faqat farzandi to\'lovini ko\'radi');
  assert((await get('/api/homework', student3)).body.groups.every((g) => g.id === 2),
    'o\'quvchi vazifalarda faqat o\'z guruhini ko\'radi');
  assert((await get('/api/homework', teacher4)).body.groups.every((g) => g.id === 2),
    'o\'qituvchi vazifalarda faqat o\'z guruhini ko\'radi');
  assert((await get('/api/tests', student3)).body.tests.every((t) => t.group_id === 2),
    'o\'quvchi faqat o\'z guruhidagi testlarni ko\'radi');
  assert((await get('/api/messages/5/3', parent3)).status === 403, 'ota-ona begona o\'qituvchi bilan chat ocholmaydi');
  assert((await get('/api/messages/4/3', teacher5)).status === 403, 'o\'qituvchi begona chatni o\'qiy olmaydi');
  assert((await post('/api/messages/4/3', student3, { body: 'Hack' })).status === 403,
    'o\'quvchi chatga yozolmaydi');
  assert((await get('/api/files/1', student2)).status === 403, 'begona fayl yuklab bo\'lmaydi');
  assert((await get('/api/children/2/summary', parent3)).status === 403,
    'ota-ona begona o\'quvchining xulosasini ko\'ra olmaydi');

  // ---------- 5. Parol almashish / tiklash barcha eski sessiyalarni bekor qiladi ----------
  const s1 = await login(USERS.student3.role, USERS.student3.username, USERS.student3.password, 'student 1-sessiya');
  const s2 = await login(USERS.student3.role, USERS.student3.username, USERS.student3.password, 'student 2-sessiya');
  assert((await get('/api/me', s1)).status === 200 && (await get('/api/me', s2)).status === 200,
    'ikkalasi ham faol sessiya');
  r = await post('/api/settings/password', s1, {
    current_password: USERS.student3.password, new_password: NEW_PASSWORD_3, confirm_password: NEW_PASSWORD_3,
  });
  assert(r.status === 200, 'o\'quvchi o\'z parolini almashtirdi');
  assert((await get('/api/me', s1)).status === 401, 'parol almashishdan keyin joriy sessiya bekor qilindi');
  assert((await get('/api/me', s2)).status === 401, 'parol almashishdan keyin boshqa sessiya ham bekor qilindi');
  assert((await post('/api/login', null, {
    role: 'student', username: USERS.student3.username, password: USERS.student3.password,
  })).status === 401, 'eski parol bilan login rad etiladi');
  await login('student', USERS.student3.username, NEW_PASSWORD_3, 'yangi parol bilan login ishlaydi');

  // Admin parol tiklaganda ham barcha sessiyalar tugaydi
  const tSession = await login(USERS.teacher5.role, USERS.teacher5.username, USERS.teacher5.password);
  r = await post('/api/admin/teachers/5/password', admin, { password: NEW_PASSWORD_2 });
  assert(r.status === 200, 'admin o\'qituvchi parolini tikladi');
  assert((await get('/api/me', tSession)).status === 401, 'admin tiklagan paroldan keyin eski sessiya bekor');
  const tNew = await login('teacher', USERS.teacher5.username, NEW_PASSWORD_2, 'yangi o\'qituvchi paroli bilan login');

  // SSE oqimi ham parol tiklanganda yopiladi
  const controller = new AbortController();
  const sseRes = await fetch(BASE + '/api/events', { headers: { Cookie: tNew }, signal: controller.signal });
  const reader = sseRes.body.getReader();
  const connectChunk = await reader.read();
  assert(new TextDecoder().decode(connectChunk.value).includes('event: connected'), 'SSE ulanishi ochildi');
  const sseRead = reader.read().then((v) => new TextDecoder().decode(v.value));
  r = await post('/api/admin/teachers/5/password', admin, { password: NEW_PASSWORD });
  assert(r.status === 200, 'admin SSE ulanishi bor paytda parolni qayta tikladi');
  const sseText = await Promise.race([sseRead, new Promise((res) => setTimeout(() => res(''), 3000))]);
  assert(sseText.includes('event: session-ended') && sseText.includes('auth-version-changed'),
    'parol tiklanganda SSE oqimi darhol yopiladi');
  controller.abort();

  // ---------- 6. Login urinishlarini cheklash (429) ----------
  for (let i = 0; i < 5; i++) {
    const bad = await post('/api/login', null, { role: 'student', username: 'SYNTH_THROTTLE_01', password: 'WrongPass-2026!' });
    assert(bad.status === 401, `noto'g'ri login #${i + 1} → 401`);
  }
  const blocked = await post('/api/login', null, { role: 'student', username: 'SYNTH_THROTTLE_01', password: 'WrongPass-2026!' });
  assert(blocked.status === 429 && Number(blocked.headers.get('retry-after')) > 0,
    '5 marta muvaffaqiyatsiz urinishdan keyin 429 + Retry-After');
  assert(/Juda ko'p noto'g'ri login urinishi/.test(blocked.body.error || ''), '429 uchun tushunarli uzbekcha xabar');
  const blockedCorrect = await post('/api/login', null, { role: 'admin', username: USERS.admin.username, password: USERS.admin.password });
  assert(blockedCorrect.status === 200, 'boshqa foydalanuvchiga blokirovka ta\'sir qilmaydi');

  console.log(`\nXAVFSIZLIK SINOVI: ${passed}/${passed} muvaffaqiyatli`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
