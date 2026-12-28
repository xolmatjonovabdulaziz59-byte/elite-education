// ELITE Education — to'lov tizimi sinovlari (alohida _payments-test.db)
const { DatabaseSync } = require('node:sqlite');
const path = require('path');

const BASE = process.env.PAYMENTS_BASE || 'http://localhost:3005';
const { USERS, assertIsolatedDbPath } = require('./test-fixtures');
const DB_PATH = assertIsolatedDbPath(process.env.ELITE_DB_PATH || path.join(__dirname, '..', 'data', 'backups', '_payments-test.db'));
let passed = 0;

function assert(cond, label) {
  if (!cond) throw new Error('XATO: ' + label);
  passed++;
  console.log('OK:', label);
}
async function req(method, p, cookie, body, key) {
  const headers = Object.assign({ 'Content-Type': 'application/json' }, cookie ? { Cookie: cookie } : {});
  if (key !== undefined) headers['Idempotency-Key'] = key;
  const res = await fetch(BASE + p, {
    method,
    redirect: 'manual',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json, cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
}
const get = (p, c) => req('GET', p, c);
const post = (p, c, b, key) => req('POST', p, c, b, key);

function query(sql, ...params) {
  const d = new DatabaseSync(DB_PATH);
  const rows = d.prepare(sql).all(...params);
  d.close();
  return rows;
}
const payments = () => query('SELECT * FROM payments ORDER BY id');
const history = (id) => query('SELECT * FROM payment_history WHERE payment_id = ? ORDER BY id', id);
const sumHistory = (id) => history(id).reduce((s, h) => s + Number(h.amount), 0);
const byId = (id) => payments().find((p) => p.id === id);

async function main() {
  const initialPayments = payments();
  const initialRow = initialPayments.find((p) => p.id === 1);
  const initialHistory = history(1);
  const initialStudents = query('SELECT * FROM students ORDER BY id');
  const initialGroups = query('SELECT * FROM groups ORDER BY id');
  const initialSchedule = query('SELECT * FROM schedule ORDER BY id');
  assert(initialRow && initialRow.amount === 700000 && initialRow.paid_amount === 650000, 'boshlang\'ich id=1 to\'lov bor');
  assert(initialHistory.length === 1 && initialHistory[0].amount === 650000 && sumHistory(1) === 650000,
    'boshlang\'ich to\'lov tarixi bilan mos');

  const admin = (await post('/api/login', null, USERS.admin)).cookie;
  const student3 = (await post('/api/login', null, USERS.student3)).cookie;
  const student2 = (await post('/api/login', null, USERS.student2)).cookie;
  const parent3 = (await post('/api/login', null, USERS.parent3)).cookie;
  const teacher4 = (await post('/api/login', null, USERS.teacher4)).cookie;
  assert(admin && student3 && student2 && parent3 && teacher4, 'barcha rollar tizimga kirdi');

  // 5) Rollar bo'yicha cheklash
  const ownStudent = await get('/api/payments', student3);
  assert(ownStudent.status === 200 && ownStudent.body.payments.length === 1 && ownStudent.body.payments[0].student_id === 3 &&
    ownStudent.body.payments[0].debt === 50000, "5) o'quvchi faqat o'z to'lovi va qarzdorligini ko'radi");
  const ownParent = await get('/api/payments', parent3);
  assert(ownParent.status === 200 && ownParent.body.payments.length === 1 && ownParent.body.payments[0].student_id === 3,
    "5) ota-ona faqat farzand to'lovini ko'radi");
  const otherStudent = await get('/api/payments', student2);
  assert(otherStudent.status === 200 && otherStudent.body.payments.every((p) => p.student_id !== 3),
    "5) boshqa o'quvchi student 3 ma'lumotini ko'rmaydi");
  assert((await get('/api/payments', teacher4)).status === 403, "5) o'qituvchi to'lovlar API siga kira olmaydi");
  assert((await post('/api/admin/payments', student3, { student_id: 2, month: '2027-05', amount: 100000 })).status === 403,
    "5) o'quvchi admin to'lov yaratish huquqiga ega emas");
  const errText = (r) => String(r.body.error || '');

  // 1) Manfiy, NaN, Infinity, kasr va noto'g'ri summalar rad etiladi
  const badValues = [-100, -1, '-500', NaN, 'NaN', Infinity, 'Infinity', 1.5, '12.5', 'abc', '', null, undefined, [], {}, true, false, '1e309'];
  for (const v of badValues) {
    const r = await post('/api/admin/payments', admin, { student_id: 3, month: '2027-03', amount: v, paid_amount: 0 });
    assert(r.status === 400 && /butun musbat son|to'g'ri son/i.test(errText(r)),
      `1) oylik miqdor rad etildi: ${JSON.stringify(v)} -> ${errText(r).slice(0, 70)}`);
  }
  for (const v of [-5000, NaN, Infinity, 3.7, 'abc', {}, [], true]) {
    const r = await post('/api/admin/payments', admin, { student_id: 3, month: '2027-03', amount: 500000, paid_amount: v });
    assert(r.status === 400 && /butun musbat son|to'g'ri son/i.test(errText(r)),
      `1) dastlabki to'lov rad etildi: ${JSON.stringify(v)}`);
  }
  assert(!payments().some((p) => p.month === '2027-03'), '1) noto\'g\'ri qiymatlarda yozuv yaratilmadi');

  // 2) To'langan summa oylikdan oshmasin (yashirincha kamaytirilmasin)
  const overInitial = await post('/api/admin/payments', admin, { student_id: 3, month: '2027-03', amount: 500000, paid_amount: 600000 });
  assert(overInitial.status === 400 && /oshib ketdi/.test(errText(overInitial)) && /600000/.test(errText(overInitial)),
    `2) dastlabki to'lov oylikdan oshgani uchun bloklandi: ${errText(overInitial)}`);
  assert(!payments().some((p) => p.month === '2027-03'), '2) bloklangan yozuv bazaga qo\'shilmadi');

  // Qisman dastlabki to'lov bilan yaratish
  const created = await post('/api/admin/payments', admin, {
    student_id: 3, month: '2027-03', amount: 500000, paid_amount: 100000, due_date: '2027-03-10'
  });
  assert(created.status === 200 && created.body.payment.amount === 500000 && created.body.payment.paid_amount === 100000,
    '1) qisman dastlabki to\'lov bilan yozuv yaratildi');
  const newId = created.body.payment.id;
  assert(history(newId).length === 1 && sumHistory(newId) === 100000, '3) dastlabki to\'lov tarixga to\'g\'ri yozildi');

  // 4) Bir xil o'quvchi + oy uchun takroriy qarzdorlik yaratilmaydi
  const dup = await post('/api/admin/payments', admin, {
    student_id: 3, month: '2027-03', amount: 600000, paid_amount: 100000
  });
  assert(dup.status === 200 && dup.body.payment.id === newId, '4) takroriy oy yangi yozuv yaratmaydi, mavjudini yangilaydi');
  assert(payments().filter((p) => p.student_id === 3 && p.month === '2027-03').length === 1, '4) student+oy unikal');
  assert(byId(newId).amount === 600000 && byId(newId).paid_amount === 100000 && sumHistory(newId) === 100000,
    '3) qayta yozishda to\'lov va tarix mos');

  // 1) Qo'shimcha to'lov summalarini tekshirish (id=1, qarz 50000)
  for (const v of badValues) {
    const r = await post(`/api/admin/payments/1/pay`, admin, { amount: v });
    assert(r.status === 400 && /butun musbat son|to'g'ri son|0 dan katta/i.test(errText(r)),
      `1) qo'shimcha to'lov rad etildi: ${JSON.stringify(v)}`);
  }

  // 2) Qarzdan ortiq to'lov yashirincha kamaytirilmaydi
  for (const v of [50001, 100000, 999999]) {
    const r = await post('/api/admin/payments/1/pay', admin, { amount: v });
    assert(r.status === 400 && /qarzdorlikdan.*oshib ketdi/.test(errText(r)) && /50000/.test(errText(r)),
      `2) qarzdan ortiq ${v} rad etildi: ${errText(r)}`);
  }
  assert(byId(1).paid_amount === 650000 && history(1).length === 1, "2) ortiq to'lovda hech narsa o'zgarmadi");

  // 3) Qisman va to'liq to'lovlar, qarzdorlik va tarix jami mosligi
  const part = await post('/api/admin/payments/1/pay', admin, { amount: 20000, note: 'Naqd' });
  assert(part.status === 200 && part.body.payment.paid_amount === 670000, '3) qisman to\'lov qo\'shildi');
  assert(history(1).length === 2 && sumHistory(1) === 670000 &&
    history(1)[history(1).length - 1].amount === 20000 && history(1)[history(1).length - 1].note === 'Naqd',
    '3) qisman to\'lov tarixda saqlandi');
  const full = await post('/api/admin/payments/1/pay', admin, { amount: 30000, note: 'Karta' });
  assert(full.status === 200 && full.body.payment.paid_amount === 700000, '3) qarz to\'liq yopildi');
  assert(history(1).length === 3 && sumHistory(1) === 700000, '3) to\'liq to\'lovdan keyin tarix jami mos');
  const loaded1 = (await get('/api/payments', student3)).body.payments.find((p) => p.id === 1);
  assert(loaded1.debt === 0 && loaded1.history.length === 3, '3) API qarzdorlik 0 va to\'liq tarixni qaytaradi');
  const noDebt = await post('/api/admin/payments/1/pay', admin, { amount: 1000 });
  assert(noDebt.status === 400 && /qarz yo'q/.test(errText(noDebt)), '2) qarz yo\'q bo\'lganda qo\'shimcha to\'lov rad etildi');
  assert(history(1).length === 3, '2) rad etilgan to\'lov tarixga qo\'shilmadi');

  // 3) Oylik hisob tahrirlanganda avvalgi to'lovlar yo'qotilmaydi; noto'g'ri o'zgarish bloklanadi
  const reducePaid = await post('/api/admin/payments', admin, { student_id: 3, month: '2026-12', amount: 700000, paid_amount: 650000 });
  assert(reducePaid.status === 400 && /Oldingi to'lovlar/.test(errText(reducePaid)), '3) to\'langan summani kamaytirish bloklandi');
  const reduceAmount = await post('/api/admin/payments', admin, { student_id: 3, month: '2026-12', amount: 600000, paid_amount: 700000 });
  assert(reduceAmount.status === 400 && /kamaytirib bo'lmaydi/.test(errText(reduceAmount)), '3) oylik miqdorni to\'langanidan kamaytirish bloklandi');
  const overEdit = await post('/api/admin/payments', admin, { student_id: 3, month: '2026-12', amount: 700000, paid_amount: 750000 });
  assert(overEdit.status === 400 && /oshib ketdi/.test(errText(overEdit)), '3) tahrirda oylikdan ortiq to\'lov bloklandi');
  assert(byId(1).amount === 700000 && byId(1).paid_amount === 700000 && history(1).length === 3 && sumHistory(1) === 700000,
    '3) bloklangan tahrirlardan keyin ma\'lumotlar o\'zgarmadi');

  const raiseAmount = await post('/api/admin/payments', admin, { student_id: 3, month: '2026-12', amount: 800000, paid_amount: 700000 });
  assert(raiseAmount.status === 200 && byId(1).amount === 800000 && byId(1).paid_amount === 700000 &&
    history(1).length === 3 && sumHistory(1) === 700000, '3) oylik miqdor oshirildi, avvalgi to\'lov tarixi saqlandi');
  assert((await post('/api/admin/payments/1/pay', admin, { amount: 40000 })).status === 200 &&
    (await post('/api/admin/payments/1/pay', admin, { amount: 60000 })).status === 200,
    '3) yangi qarzga qisman va to\'liq to\'lovlar qo\'shildi');
  assert(byId(1).paid_amount === 800000 && history(1).length === 5 && sumHistory(1) === 800000,
    '3) 5 ta tarix yozuvi jami to\'langan summaga teng');

  // Tahrir orqali to'langan summani oshirish (tarixga delta yoziladi)
  const editWithDelta = await post('/api/admin/payments', admin, { student_id: 3, month: '2026-12', amount: 900000, paid_amount: 820000 });
  assert(editWithDelta.status === 200 && byId(1).paid_amount === 820000 && history(1).length === 6 && sumHistory(1) === 820000,
    '3) tahrirda qo\'shimcha to\'lov tarixga yozildi va jami mos');
  const editNoPaid = await post('/api/admin/payments', admin, { student_id: 3, month: '2026-12', amount: 950000 });
  assert(editNoPaid.status === 200 && byId(1).amount === 950000 && byId(1).paid_amount === 820000 &&
    history(1).length === 6 && sumHistory(1) === 820000,
    '3) paid_amount yuborilmaganda avvalgi to\'lovlar saqlanadi');
  assert(history(1)[0].amount === 650000 && history(1)[0].id === initialHistory[0].id,
    "6) id=1 ning dastlabki tarix yozuvi saqlanib qoldi");

  // 4) Ikki marta bosish / qayta yuborish (Idempotency-Key)
  const createKey = 'test-create-student2';
  const firstCreate = await post('/api/admin/payments', admin, { student_id: 2, month: '2027-04', amount: 400000, paid_amount: 0 }, createKey);
  assert(firstCreate.status === 200 && !firstCreate.body.replayed, '4) yangi oy birinchi marta yaratildi');
  const s2Id = firstCreate.body.payment.id;
  const replayCreate = await post('/api/admin/payments', admin, { student_id: 2, month: '2027-04', amount: 400000, paid_amount: 0 }, createKey);
  assert(replayCreate.status === 200 && replayCreate.body.replayed === true && replayCreate.body.payment.id === s2Id,
    '4) bir xil kalit bilan qayta yuborishda oy qayta yaratilmadi');
  assert(payments().filter((p) => p.student_id === 2 && p.month === '2027-04').length === 1, '4) takroriy yozuv yo\'q');

  const wrongScope = await post(`/api/admin/payments/${s2Id}/pay`, admin, { amount: 100000 }, createKey);
  assert(wrongScope.status === 400 && /boshqa to'lov amali/.test(errText(wrongScope)), '4) kalit boshqa amalda ishlatilsa bloklanadi');

  const payKey = 'test-pay-student2';
  const firstPay = await post(`/api/admin/payments/${s2Id}/pay`, admin, { amount: 150000 }, payKey);
  assert(firstPay.status === 200 && !firstPay.body.replayed && firstPay.body.payment.paid_amount === 150000, '4) birinchi qo\'shimcha to\'lov yozildi');
  const replayPay = await post(`/api/admin/payments/${s2Id}/pay`, admin, { amount: 150000 }, payKey);
  assert(replayPay.status === 200 && replayPay.body.replayed === true && replayPay.body.payment.paid_amount === 150000 &&
    history(s2Id).length === 1 && sumHistory(s2Id) === 150000, '4) ikki marta bosishda to\'lov takroran qayd etilmadi');
  const secondPay = await post(`/api/admin/payments/${s2Id}/pay`, admin, { amount: 150000 }, 'test-pay-student2-2');
  assert(secondPay.status === 200 && secondPay.body.payment.paid_amount === 300000 && history(s2Id).length === 2,
    '4) yangi kalit bilan haqiqiy ikkinchi to\'lov qabul qilindi');
  assert((await post('/api/admin/payments', admin, { student_id: 2, month: '2027-04', amount: 400000, paid_amount: 0 }, 'bad key!')).status === 400,
    '4) noto\'g\'ri formatdagi kalit rad etildi');

  // Umumiy yaxlitlik tekshiruvi
  const all = payments();
  for (const p of all) {
    assert(p.paid_amount <= p.amount && p.paid_amount >= 0, `3) ${p.id}-to'lov: 0 <= to'langan <= oylik`);
    assert(sumHistory(p.id) === Number(p.paid_amount), `3) ${p.id}-to'lov: tarix jami = to'langan summa`);
  }
  const apiAll = (await get('/api/payments', admin)).body.payments;
  assert(apiAll.length === all.length && apiAll.every((p) => p.debt === Number(p.amount) - Number(p.paid_amount)),
    '3) API qarzdorliklari barcha yozuvlarda oylik - to\'langan ga teng');
  assert(JSON.stringify(query('SELECT * FROM students ORDER BY id')) === JSON.stringify(initialStudents),
    "6) o'quvchilar ma'lumotlari o'zgarmadi");
  assert(JSON.stringify(query('SELECT * FROM groups ORDER BY id')) === JSON.stringify(initialGroups),
    '6) guruhlar o\'zgarmadi');
  assert(JSON.stringify(query('SELECT * FROM schedule ORDER BY id')) === JSON.stringify(initialSchedule),
    '6) dars jadvali o\'zgarmadi');

  console.log(`\nTO'LOV TIZIMI SINOV: ${passed} ta tekshiruv muvaffaqiyatli o'tdi`);
}

main().catch((err) => { console.error(err); process.exit(1); });
