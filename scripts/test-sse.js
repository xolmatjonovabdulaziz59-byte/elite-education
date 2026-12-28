// Ikki alohida sessiyada SSE real-vaqt chat sinovi (o'qituvchi va ota-ona)
const BASE = process.env.SSE_BASE || 'http://localhost:3002';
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
async function login(role, username, password) {
  const r = await post('/api/login', null, { role, username, password });
  assert(r.status === 200, `login ${role} ${username}`);
  return r.cookie;
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function openStream(cookie, label) {
  const controller = new AbortController();
  const res = await fetch(BASE + '/api/events', {
    headers: { Cookie: cookie, Accept: 'text/event-stream' },
    signal: controller.signal,
  });
  assert(res.status === 200, label + ': SSE HTTP 200');
  assert((res.headers.get('content-type') || '').includes('text/event-stream'), label + ': SSE content-type');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const events = [];
  const waiters = [];
  let buffer = '';
  (async () => {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buffer.indexOf('\n\n')) !== -1) {
          const block = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          let name = null;
          let data = '';
          for (const line of block.split('\n')) {
            if (line.startsWith('event: ')) name = line.slice(7);
            else if (line.startsWith('data: ')) data += line.slice(6);
          }
          if (name && data) {
            const evt = { event: name, data: JSON.parse(data), at: Date.now() };
            events.push(evt);
            waiters.splice(0).forEach((w) => w(evt));
          }
        }
      }
    } catch (err) { /* stream aborted */ }
  })();
  return {
    label,
    events,
    next(name, timeoutMs = 1000) {
      const found = events.find((e) => e.event === name);
      if (found) return Promise.resolve(found);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const i = waiters.indexOf(onEvent);
          if (i >= 0) waiters.splice(i, 1);
          reject(new Error(`${label}: "${name}" hodisasi ${timeoutMs}ms ichida kelmadi`));
        }, timeoutMs);
        function onEvent(evt) {
          if (evt.event !== name) { waiters.push(onEvent); return; }
          clearTimeout(timer);
          resolve(evt);
        }
        waiters.push(onEvent);
      });
    },
    clear() { events.length = 0; },
    close() { controller.abort(); },
  };
}

async function main() {
  // 1-sessiya: o'qituvchi, 2-sessiya: ota-ona + begona kuzatuvchilar
  const teacher = await login(USERS.teacher4.role, USERS.teacher4.username, USERS.teacher4.password);     // teacher id 4, user id 6
  const parent = await login(USERS.parent3.role, USERS.parent3.username, USERS.parent3.password);        // parent id 3, user id 12
  const student = await login(USERS.student3.role, USERS.student3.username, USERS.student3.password);    // user id 9 (ruxsatsiz)
  const otherTeacher = await login(USERS.teacher5.role, USERS.teacher5.username, USERS.teacher5.password); // teacher id 5, user id 7 (ruxsatsiz)

  assert((await get('/api/events', null)).status === 401, 'SSE tizimga kirmagan foydalanuvchiga yopiq');

  const sTeacher = await openStream(teacher, 'teacher');
  const sParent = await openStream(parent, 'parent');
  const sStudent = await openStream(student, 'student');
  const sOther = await openStream(otherTeacher, 'teacher5');

  await Promise.all([sTeacher.next('connected'), sParent.next('connected'), sStudent.next('connected'), sOther.next('connected')]);
  console.log('OK: 4 ta alohida SSE ulanishi o\'rnatildi');

  // O'qituvchi -> ota-ona (1 soniya ichida, F5 siz)
  const text1 = 'SSE real-vaqt xabari ' + Date.now();
  const sentAt1 = Date.now();
  let r = await post('/api/messages/4/3', teacher, { body: text1 });
  assert(r.status === 201, 'o\'qituvchi xabar yubordi');
  const evParent1 = await sParent.next('message', 1000);
  const dt1 = evParent1.at - sentAt1;
  assert(dt1 < 1000 && evParent1.data.body === text1, `ota-ona xabarni ${dt1}ms da ko'rdi (<1000ms)`);
  assert(Number(evParent1.data.teacher_id) === 4 && Number(evParent1.data.parent_id) === 3, 'xabar faqat 4–3 chatga tegishli');
  assert((await sParent.next('notification', 1000)).data.type === 'message', 'ota-onaga bildirishnoma ham real-vaqtda keldi');
  assert((await get('/api/messages/unread', parent)).body.unread >= 1, 'ota-onada o\'qilmagan xabar soni yangilandi');
  assert((await get('/api/messages/unread', teacher)).body.unread === 0, 'o\'qituvchida o\'qilmagan xabar yo\'q');
  await sleep(250);
  assert(!sStudent.events.some((e) => e.event === 'message'), 'o\'quvchiga begona xabar yetib bormadi');
  assert(!sOther.events.some((e) => e.event === 'message'), 'boshqa guruh o\'qituvchisiga begona xabar yetib bormadi');

  // Ota-ona -> o'qituvchi
  sTeacher.clear();
  const text2 = 'Ota-ona javobi ' + Date.now();
  const sentAt2 = Date.now();
  r = await post('/api/messages/4/3', parent, { body: text2 });
  assert(r.status === 201, 'ota-ona javob yubordi');
  const evTeacher2 = await sTeacher.next('message', 1000);
  const dt2 = evTeacher2.at - sentAt2;
  assert(dt2 < 1000 && evTeacher2.data.body === text2, `o'qituvchi javobni ${dt2}ms da ko'rdi (<1000ms)`);
  assert((await sTeacher.next('notification', 1000)).data.type === 'message', 'o\'qituvchiga bildirishnoma ham real-vaqtda keldi');
  assert((await get('/api/messages/unread', teacher)).body.unread >= 1, 'o\'qituvchida o\'qilmagan xabar soni yangilandi');
  await sleep(200);
  assert(!sStudent.events.some((e) => e.event === 'message'), 'o\'quvchiga javob ham yetib bormadi');

  // Chat ochilganda o'qilgan belgisi va qarama-qarshi tomonning unread badge yangilanishi
  r = await get('/api/messages/4/3', parent);
  assert(r.status === 200, 'ota-ona chat tarixini ochdi');
  await sTeacher.next('messages-read', 1000);
  assert((await get('/api/messages/unread', parent)).body.unread === 0, 'ota-onaning unread soni 0 bo\'ldi');
  r = await get('/api/messages/4/3', teacher);
  assert(r.status === 200, 'o\'qituvchi chat tarixini ochdi');
  await sParent.next('messages-read', 1000);
  assert((await get('/api/messages/unread', teacher)).body.unread === 0, 'o\'qituvchining unread soni 0 bo\'ldi');

  // Internet uzilishi / ulanish tiklanishi
  sParent.clear();
  sParent.close();
  await sleep(150);
  const sParentReconnected = await openStream(parent, 'parent-reconnect');
  await sParentReconnected.next('connected', 1000);
  const text3 = 'Ulanish tiklangandan keyin ' + Date.now();
  const sentAt3 = Date.now();
  r = await post('/api/messages/4/3', teacher, { body: text3 });
  assert(r.status === 201, 'qayta ulanishdan keyin xabar yuborildi');
  const evReconnected = await sParentReconnected.next('message', 1000);
  assert(evReconnected.at - sentAt3 < 1000 && evReconnected.data.body === text3,
    `uzilishdan keyin yangi ulanish xabarni ${evReconnected.at - sentAt3}ms da oldi`);
  assert((await get('/api/messages/unread', parent)).body.unread >= 1, 'qayta ulanishdan keyin unread hisobi to\'g\'ri');

  // Boshqa hodisalar (baho) ham bildirishnomani real-vaqtda yangilaydi
  sStudent.clear();
  sParentReconnected.clear();
  r = await post('/api/grades', teacher, { student_id: 3, subject: 'SSE Algebra', grade: 5, date: '2026-12-28' });
  assert(r.status === 201, 'yangi baho qo\'yildi');
  assert((await sStudent.next('notification', 1000)).data.type === 'grade', 'o\'quvchiga baho bildirishnomasi real-vaqtda keldi');
  assert((await sParentReconnected.next('notification', 1000)).data.type === 'grade', 'ota-onaga baho bildirishnomasi real-vaqtda keldi');

  // Sozlamalar: notifications o'chirilganda SSE bildirishnoma yuborilmaydi
  assert((await put('/api/settings', student, { theme: 'dark', notifications: false })).status === 200, 'o\'quvchi bildirishnomalarni o\'chirdi');
  sStudent.clear();
  await post('/api/grades', teacher, { student_id: 3, subject: 'SSE Fizika', grade: 4, date: '2026-12-27' });
  await sleep(300);
  assert(!sStudent.events.some((e) => e.event === 'notification'), 'sozlama o\'chirilganda SSE bildirishnoma yuborilmaydi');
  assert((await put('/api/settings', student, { theme: 'dark', notifications: true })).status === 200, 'sozlama qayta tiklandi');

  // Ulanishlar tozalanadi
  sTeacher.close(); sStudent.close(); sOther.close(); sParentReconnected.close();
  await sleep(150);
  console.log(`\nSSE SINOV: ${passed} ta tekshiruv muvaffaqiyatli o'tdi`);
}

main().catch((e) => { console.error(e); process.exit(1); });
