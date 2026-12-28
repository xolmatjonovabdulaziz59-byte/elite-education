// ELITE EDUCATION — kengaytirilgan API (barcha ruxsatlar server tomonida tekshiriladi)
const {
  getTeacherStudentIds,
  canTeacherAccessStudent,
  canParentAccessStudent,
  accessibleGroupIds,
  getStudentSummary,
  listAttendance,
  upsertAttendance,
  listGrades,
  createGrade,
  deleteGrade,
  getAllResults,
  listParents,
  createParent,
  updateParent,
  deleteParent,
  getParentChildren,
  listGroups,
  createGroup,
  updateGroup,
  deleteGroup,
  listSchedule,
  createSchedule,
  updateSchedule,
  deleteSchedule,
  listPayments,
  upsertPayment,
  addPayment,
  getProfile,
  updateProfile,
  getSettings,
  saveSettings,
  changePassword,
} = require('./db-extended');
const { db } = require('./db');
const { onGradeCreated, onAttendanceUpserted, onScheduleChanged, onPaymentChanged } = require('./features-db');
const {
  isValidCalendarDate: validDate,
  isValidYearMonth: validMonth,
  dateError,
  monthError,
  checkDate,
  today,
  currentMonth,
} = require('./date-utils');

const DAYS = ["Yakshanba", "Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba"];

function reqUser(req) {
  return req.session.user;
}

function registerExtendedRoutes(app, deps) {
  const { requireRole, requireAnyRole, requireAuth, handleDbError } = deps;

  // ---------- Profil va sozlamalar (barcha rollar) ----------
  app.get('/api/profile', requireAuth, (req, res) => {
    try {
      const profile = getProfile(reqUser(req).role, reqUser(req).id);
      if (!profile) return res.status(404).json({ error: 'Profil topilmadi.' });
      res.json({ profile: { ...profile, avatar_version: require('./avatar-db').avatarVersion(reqUser(req).id) }, days: DAYS });
    } catch (err) {
      handleDbError(res, err, 'Profilni olishda xatolik.');
    }
  });

  app.put('/api/profile', requireAuth, (req, res) => {
    const b = req.body || {};
    const user = reqUser(req);
    try {
      if (user.role === 'admin') {
        if (!String(b.full_name || '').trim() || !String(b.username || '').trim()) {
          return res.status(400).json({ error: 'Ism va ID maydonlari to\'ldirilishi shart.' });
        }
      } else if (!String(b.first_name || '').trim() || !String(b.last_name || '').trim()) {
        return res.status(400).json({ error: 'Ism va familiya to\'ldirilishi shart.' });
      }
      const profile = updateProfile(user.role, user.id, b);
      if (!profile) return res.status(404).json({ error: 'Profil topilmadi.' });
      const fresh = require('./db').getUserById(user.id);
      if (fresh) req.session.user = Object.assign({}, req.session.user, {
        username: fresh.username,
        full_name: fresh.full_name,
      });
      res.json({ ok: true, profile });
    } catch (err) {
      handleDbError(res, err, 'Profilni yangilashda xatolik.');
    }
  });

  app.get('/api/settings', requireAuth, (req, res) => {
    try {
      res.json(getSettings(reqUser(req).id));
    } catch (err) {
      handleDbError(res, err, 'Sozlamalarni olishda xatolik.');
    }
  });

  app.put('/api/settings', requireAuth, (req, res) => {
    try {
      res.json({ ok: true, settings: saveSettings(reqUser(req).id, req.body || {}) });
    } catch (err) {
      handleDbError(res, err, 'Sozlamalarni saqlashda xatolik.');
    }
  });

  app.post('/api/settings/password', requireAuth, (req, res) => {
    const { current_password, new_password, confirm_password } = req.body || {};
    if (!current_password || !new_password) {
      return res.status(400).json({ error: 'Joriy va yangi parolni kiriting.' });
    }
    if (String(new_password).length < 8 || String(new_password).length > 128) {
      return res.status(400).json({ error: 'Yangi parol kamida 8 belgidan iborat bo\'lsin.' });
    }
    if (confirm_password !== undefined && new_password !== confirm_password) {
      return res.status(400).json({ error: 'Yangi parollar mos kelmadi.' });
    }
    try {
      if (!changePassword(reqUser(req).id, current_password, new_password)) {
        return res.status(400).json({ error: 'Joriy parol noto\'g\'ri.' });
      }
      res.json({ ok: true });
    } catch (err) {
      handleDbError(res, err, 'Parolni o\'zgartirishda xatolik.');
    }
  });

  // ---------- 1-bosqich: Davomat va baholar ----------
  app.get('/api/teacher/students', requireRole('teacher'), (req, res) => {
    try {
      const ids = getTeacherStudentIds(reqUser(req).id);
      if (!ids.length) return res.json({ students: [] });
      const students = db.prepare(`
        SELECT s.id, (s.first_name || ' ' || s.last_name) AS full_name,
               s.first_name, s.last_name, s.student_code, s.group_name, s.teacher_name
        FROM students s WHERE s.id IN (${ids.map(() => '?').join(',')})
        ORDER BY s.group_name, s.first_name, s.last_name
      `).all(...ids);
      res.json({ students });
    } catch (err) {
      handleDbError(res, err, 'O\'quvchilarni olishda xatolik.');
    }
  });

  app.get('/api/attendance', requireAnyRole(['teacher', 'admin']), (req, res) => {
    try {
      const date = req.query.date !== undefined && req.query.date !== null ? String(req.query.date).trim() : '';
      if (date && !validDate(date)) return res.status(400).json({ error: dateError(date, 'Sana', false).message });
      res.json({
        attendance: listAttendance({
          teacherUserId: reqUser(req).id,
          admin: reqUser(req).role === 'admin',
          date,
          groupId: req.query.group_id || null,
        }),
      });
    } catch (err) {
      handleDbError(res, err, 'Davomatni olishda xatolik.');
    }
  });

  app.post('/api/attendance', requireRole('teacher'), (req, res) => {
    const b = req.body || {};
    const status = String(b.status || '');
    let date;
    try { date = checkDate(b.date, 'Sana', true); }
    catch (err) { return res.status(err.status || 400).json({ error: err.message }); }
    if (!b.student_id || !['keldi', 'kelmadi', 'kechikdi'].includes(status)) {
      return res.status(400).json({ error: 'O\'quvchi va holat (keldi/kelmadi/kechikdi) to\'g\'ri kiriting.' });
    }
    try {
      const row = upsertAttendance({
        teacherUserId: reqUser(req).id,
        studentId: Number(b.student_id),
        date,
        status,
        note: String(b.note || '').slice(0, 300),
      });
      onAttendanceUpserted(row);
      res.json({ ok: true, attendance: row });
    } catch (err) {
      if (err.status === 403) return res.status(403).json({ error: err.message });
      handleDbError(res, err, 'Davomatni saqlashda xatolik.');
    }
  });

  app.get('/api/grades', requireAnyRole(['teacher', 'admin']), (req, res) => {
    try {
      res.json({
        grades: listGrades({
          studentId: req.query.student_id ? Number(req.query.student_id) : null,
          teacherUserId: reqUser(req).id,
          admin: reqUser(req).role === 'admin',
        }),
      });
    } catch (err) {
      handleDbError(res, err, 'Baholarni olishda xatolik.');
    }
  });

  app.post('/api/grades', requireRole('teacher'), (req, res) => {
    const b = req.body || {};
    const grade = Number(b.grade);
    if (!b.student_id || !Number.isInteger(grade) || grade < 1 || grade > 5) {
      return res.status(400).json({ error: 'O\'quvchi va 1–5 oralig\'idagi bahoni kiriting.' });
    }
    let date;
    try { date = checkDate(b.date, 'Sana', false, today()); }
    catch (err) { return res.status(err.status || 400).json({ error: err.message }); }
    try {
      const row = createGrade({
        teacherUserId: reqUser(req).id,
        studentId: Number(b.student_id),
        subject: String(b.subject || 'Umumiy').trim() || 'Umumiy',
        grade,
        comment: String(b.comment || '').slice(0, 500),
        date,
      });
      onGradeCreated(row, reqUser(req).id);
      res.status(201).json({ ok: true, grade: row });
    } catch (err) {
      if (err.status === 403) return res.status(403).json({ error: err.message });
      handleDbError(res, err, 'Bahoni saqlashda xatolik.');
    }
  });

  app.delete('/api/grades/:id', requireRole('teacher'), (req, res) => {
    try {
      const ok = deleteGrade(Number(req.params.id), reqUser(req).id);
      if (!ok) return res.status(404).json({ error: 'Baho topilmadi.' });
      res.json({ ok: true });
    } catch (err) {
      if (err.status === 403) return res.status(403).json({ error: err.message });
      handleDbError(res, err, 'Bahoni o\'chirishda xatolik.');
    }
  });

  app.get('/api/results', requireRole('admin'), (req, res) => {
    try {
      res.json({ results: getAllResults(), groups: listGroups() });
    } catch (err) {
      handleDbError(res, err, 'Natijalarni olishda xatolik.');
    }
  });

  app.get('/api/student/summary', requireRole('student'), (req, res) => {
    try {
      const student = require('./db-extended').studentRowByUserId(reqUser(req).id);
      if (!student) return res.status(404).json({ error: 'O\'quvchi profili topilmadi.' });
      res.json(getStudentSummary(student.id));
    } catch (err) {
      handleDbError(res, err, 'Ma\'lumotlarni olishda xatolik.');
    }
  });

  app.get('/api/children/:studentId/summary', requireRole('parent'), (req, res) => {
    const studentId = Number(req.params.studentId);
    if (!canParentAccessStudent(reqUser(req).id, studentId)) {
      return res.status(403).json({ error: 'Bu o\'quvchi sizning farzandingiz emas.' });
    }
    try {
      res.json(getStudentSummary(studentId));
    } catch (err) {
      handleDbError(res, err, 'Ma\'lumotlarni olishda xatolik.');
    }
  });

  // ---------- 2-bosqich: Ota-onalar ----------
  app.get('/api/admin/parents', requireRole('admin'), (req, res) => {
    try {
      res.json({ parents: listParents() });
    } catch (err) {
      handleDbError(res, err, 'Ota-onalarni olishda xatolik.');
    }
  });

  app.post('/api/admin/parents', requireRole('admin'), (req, res) => {
    const b = req.body || {};
    if (!String(b.first_name || '').trim() || !String(b.last_name || '').trim() ||
        !String(b.username || '').trim() || !String(b.password || '')) {
      return res.status(400).json({ error: 'Ism, familiya, ID va parolni to\'ldiring.' });
    }
    if (typeof b.password !== 'string' || b.password.length < 8 || b.password.length > 128) {
      return res.status(400).json({ error: "Parol kamida 8 belgidan iborat bo'lsin." });
    }
    try {
      const parent = createParent(b);
      res.status(201).json({ ok: true, parent, password: String(b.password) });
    } catch (err) {
      handleDbError(res, err, 'Ota-onani saqlashda xatolik.');
    }
  });

  app.put('/api/admin/parents/:id', requireRole('admin'), (req, res) => {
    const b = req.body || {};
    if (!String(b.first_name || '').trim() || !String(b.last_name || '').trim()) {
      return res.status(400).json({ error: 'Ism va familiyani kiriting.' });
    }
    if (b.password !== undefined && b.password !== '' && (typeof b.password !== 'string' || b.password.length < 8 || b.password.length > 128)) {
      return res.status(400).json({ error: "Parol kamida 8 belgidan iborat bo'lsin." });
    }
    try {
      const parent = updateParent(Number(req.params.id), b);
      if (!parent) return res.status(404).json({ error: 'Ota-ona topilmadi.' });
      const body = { ok: true, parent };
      if (b.password) body.password = String(b.password);
      res.json(body);
    } catch (err) {
      handleDbError(res, err, 'Ota-onani yangilashda xatolik.');
    }
  });

  app.post('/api/admin/parents/:id/password', requireRole('admin'), (req, res) => {
    const password = (req.body || {}).password;
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: "Parol kamida 8 belgidan iborat bo'lsin." });
    }
    try {
      const parent = listParents().find((p) => Number(p.id) === Number(req.params.id));
      if (!parent) return res.status(404).json({ error: 'Ota-ona topilmadi.' });
      if (!parent.user_id) return res.status(400).json({ error: "Bu ota-onaga tizimga kirish hisobi biriktirilmagan." });
      require('./db').updateUserPassword(parent.user_id, password);
      res.json({ ok: true, password });
    } catch (err) {
      handleDbError(res, err, 'Parolni yangilashda xatolik.');
    }
  });

  app.delete('/api/admin/parents/:id', requireRole('admin'), (req, res) => {
    try {
      const ok = deleteParent(Number(req.params.id));
      if (!ok) return res.status(404).json({ error: 'Ota-ona topilmadi.' });
      res.json({ ok: true });
    } catch (err) {
      handleDbError(res, err, 'Ota-onani o\'chirishda xatolik.');
    }
  });

  app.get('/api/parent/me', requireRole('parent'), (req, res) => {
    try {
      const profile = getProfile('parent', reqUser(req).id);
      const children = getParentChildren(reqUser(req).id).map((child) => ({
        ...child,
        ...getStudentSummary(child.id),
      }));
      res.json({ profile, children });
    } catch (err) {
      handleDbError(res, err, 'Ota-ona ma\'lumotlarini olishda xatolik.');
    }
  });

  // ---------- 3-bosqich: Guruhlar va dars jadvali ----------
  app.get('/api/groups', requireAuth, (req, res) => {
    try {
      const ids = accessibleGroupIds(reqUser(req).role, reqUser(req).id);
      const groups = ids === null ? listGroups() : (ids.length ? listGroups().filter((g) => ids.includes(Number(g.id))) : []);
      res.json({ groups });
    } catch (err) {
      handleDbError(res, err, 'Guruhlarni olishda xatolik.');
    }
  });

  app.get('/api/admin/groups', requireRole('admin'), (req, res) => {
    try {
      const groups = listGroups().map((g) => ({
        ...g,
        students: db.prepare(`
          SELECT s.id, (s.first_name || ' ' || s.last_name) AS full_name, s.student_code
          FROM group_students gs JOIN students s ON s.id = gs.student_id
          WHERE gs.group_id = ? ORDER BY s.first_name, s.last_name
        `).all(g.id),
      }));
      res.json({ groups });
    } catch (err) {
      handleDbError(res, err, 'Guruhlarni olishda xatolik.');
    }
  });

  app.post('/api/admin/groups', requireRole('admin'), (req, res) => {
    const b = req.body || {};
    if (!String(b.name || '').trim()) return res.status(400).json({ error: 'Guruh nomini kiriting.' });
    try {
      res.status(201).json({ ok: true, group: createGroup({ ...b, name: String(b.name).trim() }) });
    } catch (err) {
      handleDbError(res, err, 'Guruhni saqlashda xatolik.');
    }
  });

  app.put('/api/admin/groups/:id', requireRole('admin'), (req, res) => {
    const b = req.body || {};
    if (!String(b.name || '').trim()) return res.status(400).json({ error: 'Guruh nomini kiriting.' });
    try {
      const group = updateGroup(Number(req.params.id), { ...b, name: String(b.name).trim() });
      if (!group) return res.status(404).json({ error: 'Guruh topilmadi.' });
      res.json({ ok: true, group });
    } catch (err) {
      handleDbError(res, err, 'Guruhni yangilashda xatolik.');
    }
  });

  app.delete('/api/admin/groups/:id', requireRole('admin'), (req, res) => {
    try {
      const ok = deleteGroup(Number(req.params.id));
      if (!ok) return res.status(404).json({ error: 'Guruh topilmadi.' });
      res.json({ ok: true });
    } catch (err) {
      handleDbError(res, err, 'Guruhni o\'chirishda xatolik.');
    }
  });

  app.get('/api/schedule', requireAuth, (req, res) => {
    try {
      res.json({
        schedule: listSchedule(reqUser(req).role, reqUser(req).id, req.query.group_id || null),
        days: DAYS,
      });
    } catch (err) {
      handleDbError(res, err, 'Dars jadvalini olishda xatolik.');
    }
  });

  function schedulePayloadError(b) {
    const day = Number(b.day_of_week);
    if (!b.group_id || !Number.isInteger(day) || day < 1 || day > 7 ||
        !b.start_time || !b.end_time || !String(b.subject || '').trim()) {
      return "Guruh, dars kuni, boshlanish va tugash vaqti (HH:MM) hamda fanini to'ldiring.";
    }
    return null;
  }

  app.post('/api/admin/schedule', requireRole('admin'), (req, res) => {
    const b = req.body || {};
    const payloadError = schedulePayloadError(b);
    if (payloadError) return res.status(400).json({ error: payloadError });
    try {
      // Vaqt tartibi va guruh/o'qituvchi/xona to'qnashuvlari db-extended.js da tekshiriladi
      const lesson = createSchedule(b);
      onScheduleChanged('create', lesson, b.subject);
      res.status(201).json({ ok: true, lesson });
    } catch (err) {
      handleDbError(res, err, 'Darsni saqlashda xatolik.');
    }
  });

  app.put('/api/admin/schedule/:id', requireRole('admin'), (req, res) => {
    const b = req.body || {};
    const payloadError = schedulePayloadError(b);
    if (payloadError) return res.status(400).json({ error: payloadError });
    try {
      // Tahrirlashda o'sha darsning o'zi to'qnashuv hisoblanmaydi
      const lesson = updateSchedule(Number(req.params.id), b);
      if (!lesson) return res.status(404).json({ error: 'Dars topilmadi.' });
      onScheduleChanged('update', lesson, b.subject);
      res.json({ ok: true, lesson });
    } catch (err) {
      handleDbError(res, err, 'Darsni yangilashda xatolik.');
    }
  });

  app.delete('/api/admin/schedule/:id', requireRole('admin'), (req, res) => {
    try {
      const old = db.prepare('SELECT * FROM schedule WHERE id = ?').get(Number(req.params.id));
      const ok = deleteSchedule(Number(req.params.id));
      if (!ok) return res.status(404).json({ error: 'Dars topilmadi.' });
      if (old) onScheduleChanged('delete', old, old.subject);
      res.json({ ok: true });
    } catch (err) {
      handleDbError(res, err, 'Darsni o\'chirishda xatolik.');
    }
  });

  // ---------- 4-bosqich: To'lovlar ----------
  app.get('/api/payments', requireAnyRole(['admin', 'student', 'parent']), (req, res) => {
    try {
      res.json({ payments: listPayments(reqUser(req).role, reqUser(req).id) });
    } catch (err) {
      handleDbError(res, err, 'To\'lovlarni olishda xatolik.');
    }
  });

  function paymentIdempotencyKey(req, res) {
    const raw = req.get('Idempotency-Key');
    if (raw === undefined || raw === null || String(raw).trim() === '') return null;
    const key = String(raw).trim();
    if (!/^[A-Za-z0-9._:-]{1,128}$/.test(key)) {
      res.status(400).json({ error: "So'rov kaliti (Idempotency-Key) noto'g'ri formatda." });
      return undefined;
    }
    return key;
  }

  app.post('/api/admin/payments', requireRole('admin'), (req, res) => {
    const key = paymentIdempotencyKey(req, res);
    if (key === undefined) return;
    const b = req.body || {};
    // Faqat month umuman yuborilmaganida joriy oy qo'llanadi; 0, false, '' kabi qiymatlar xato hisoblanadi
    const month = b.month === undefined ? currentMonth() : b.month;
    if (!validMonth(month)) {
      return res.status(400).json({ error: monthError(month, 'Oy').message });
    }
    if (!b.student_id || b.amount === undefined || b.amount === null) {
      return res.status(400).json({ error: "O'quvchi va oylik miqdorni to'g'ri son sifatida kiriting." });
    }
    try {
      // Summalar va kesishuvsiz qo'shimcha to'lovlar db-extended.js da tranzaksiya ichida tekshiriladi
      const result = upsertPayment({ ...b, month }, key);
      if (!result.replayed) {
        onPaymentChanged(result.payment, Number(result.payment.amount || 0) > Number(result.payment.paid_amount || 0));
      }
      res.json({ ok: true, payment: result.payment, replayed: result.replayed });
    } catch (err) {
      handleDbError(res, err, "To'lovni saqlashda xatolik.");
    }
  });

  app.post('/api/admin/payments/:id/pay', requireRole('admin'), (req, res) => {
    const key = paymentIdempotencyKey(req, res);
    if (key === undefined) return;
    const b = req.body || {};
    if (b.amount === undefined || b.amount === null) {
      return res.status(400).json({ error: "Qo'shimcha to'lov summasini to'g'ri son sifatida kiriting." });
    }
    try {
      const result = addPayment(Number(req.params.id), b.amount, b.note, key);
      if (!result) return res.status(404).json({ error: "To'lov yozuvi topilmadi." });
      if (!result.replayed) {
        onPaymentChanged(result.payment, Number(result.payment.amount || 0) > Number(result.payment.paid_amount || 0));
      }
      res.json({ ok: true, payment: result.payment, replayed: result.replayed });
    } catch (err) {
      handleDbError(res, err, "To'lovni qo'shishda xatolik.");
    }
  });
}

module.exports = { registerExtendedRoutes, DAYS, today, currentMonth };
