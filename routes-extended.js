// ELITE EDUCATION — kengaytirilgan API (barcha ruxsatlar server tomonida tekshiriladi)
const {
  getTeacherStudentIds,
  canTeacherAccessStudent,
  canParentAccessStudent,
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

const DAYS = ["Yakshanba", "Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba"];

function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
}

function validMonth(value) {
  return /^\d{4}-\d{2}$/.test(String(value || ''));
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function currentMonth() {
  return today().slice(0, 7);
}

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
      res.json({ profile, days: DAYS });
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
      if (fresh) req.session.user = { id: fresh.id, role: fresh.role, username: fresh.username, full_name: fresh.full_name };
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
    if (String(new_password).length < 4) {
      return res.status(400).json({ error: 'Yangi parol kamida 4 belgidan iborat bo\'lsin.' });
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
      const date = req.query.date ? String(req.query.date) : '';
      if (date && !validDate(date)) return res.status(400).json({ error: 'Sana noto\'g\'ri formatda.' });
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
    if (!b.student_id || !validDate(b.date) || !['keldi', 'kelmadi', 'kechikdi'].includes(status)) {
      return res.status(400).json({ error: 'O\'quvchi, sana va holat (keldi/kelmadi/kechikdi) to\'g\'ri kiriting.' });
    }
    try {
      const row = upsertAttendance({
        teacherUserId: reqUser(req).id,
        studentId: Number(b.student_id),
        date: String(b.date),
        status,
        note: String(b.note || '').slice(0, 300),
      });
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
    const date = validDate(b.date) ? String(b.date) : today();
    try {
      const row = createGrade({
        teacherUserId: reqUser(req).id,
        studentId: Number(b.student_id),
        subject: String(b.subject || 'Umumiy').trim() || 'Umumiy',
        grade,
        comment: String(b.comment || '').slice(0, 500),
        date,
      });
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
    try {
      const parent = createParent(b);
      res.status(201).json({ ok: true, parent });
    } catch (err) {
      handleDbError(res, err, 'Ota-onani saqlashda xatolik.');
    }
  });

  app.put('/api/admin/parents/:id', requireRole('admin'), (req, res) => {
    const b = req.body || {};
    if (!String(b.first_name || '').trim() || !String(b.last_name || '').trim()) {
      return res.status(400).json({ error: 'Ism va familiyani kiriting.' });
    }
    try {
      const parent = updateParent(Number(req.params.id), b);
      if (!parent) return res.status(404).json({ error: 'Ota-ona topilmadi.' });
      res.json({ ok: true, parent });
    } catch (err) {
      handleDbError(res, err, 'Ota-onani yangilashda xatolik.');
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
      res.json({ groups: listGroups() });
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

  app.post('/api/admin/schedule', requireRole('admin'), (req, res) => {
    const b = req.body || {};
    const day = Number(b.day_of_week);
    if (!b.group_id || !Number.isInteger(day) || day < 1 || day > 7 ||
        !b.start_time || !b.end_time || !String(b.subject || '').trim()) {
      return res.status(400).json({ error: 'Guruh, kuni, vaqti va fanini to\'ldiring.' });
    }
    try {
      res.status(201).json({ ok: true, lesson: createSchedule(b) });
    } catch (err) {
      handleDbError(res, err, 'Darsni saqlashda xatolik.');
    }
  });

  app.put('/api/admin/schedule/:id', requireRole('admin'), (req, res) => {
    const b = req.body || {};
    const day = Number(b.day_of_week);
    if (!b.group_id || !Number.isInteger(day) || day < 1 || day > 7 ||
        !b.start_time || !b.end_time || !String(b.subject || '').trim()) {
      return res.status(400).json({ error: 'Guruh, kuni, vaqti va fanini to\'ldiring.' });
    }
    try {
      const lesson = updateSchedule(Number(req.params.id), b);
      if (!lesson) return res.status(404).json({ error: 'Dars topilmadi.' });
      res.json({ ok: true, lesson });
    } catch (err) {
      handleDbError(res, err, 'Darsni yangilashda xatolik.');
    }
  });

  app.delete('/api/admin/schedule/:id', requireRole('admin'), (req, res) => {
    try {
      const ok = deleteSchedule(Number(req.params.id));
      if (!ok) return res.status(404).json({ error: 'Dars topilmadi.' });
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

  app.post('/api/admin/payments', requireRole('admin'), (req, res) => {
    const b = req.body || {};
    const month = b.month || currentMonth();
    if (!b.student_id || !validMonth(month) || b.amount === undefined || b.amount === '') {
      return res.status(400).json({ error: "O'quvchi, oy (YYYY-MM) va summani kiriting." });
    }
    try {
      res.json({ ok: true, payment: upsertPayment({ ...b, month }) });
    } catch (err) {
      handleDbError(res, err, "To'lovni saqlashda xatolik.");
    }
  });

  app.post('/api/admin/payments/:id/pay', requireRole('admin'), (req, res) => {
    const amount = Number((req.body || {}).amount);
    if (!amount || amount <= 0) {
      return res.status(400).json({ error: "To'lov summasi noto'g'ri." });
    }
    try {
      const payment = addPayment(Number(req.params.id), amount, (req.body || {}).note);
      if (!payment) return res.status(404).json({ error: "To'lov yozuvi topilmadi." });
      res.json({ ok: true, payment });
    } catch (err) {
      handleDbError(res, err, "To'lovni qo'shishda xatolik.");
    }
  });
}

module.exports = { registerExtendedRoutes, DAYS, today, currentMonth };
