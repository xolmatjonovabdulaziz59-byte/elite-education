const path = require('path');
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const {
  initDb,
  getUserByUsername,
  getUserById,
  listTeachers,
  getTeacherById,
  createTeacher,
  updateTeacher,
  deleteTeacher,
  listStudents,
  getStudentById,
  createStudent,
  updateStudent,
  deleteStudent,
  updateUserPassword,
  getStats,
  getStudentTrend,
  getRecentStudents,
  getTeacherByUserId,
  getStudentByUserId,
  getStudentsByTeacherName,
} = require('./db');
const { initExtendedDb } = require('./db-extended');
const { registerExtendedRoutes } = require('./routes-extended');

const app = express();
const PORT = process.env.PORT || 3000;
const isHosted = Boolean(process.env.RENDER);
if (isHosted && (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32)) {
  throw new Error('Set a strong SESSION_SECRET (at least 32 characters) on Render.');
}
if (isHosted) app.set('trust proxy', 1);

initDb();
initExtendedDb();

app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(
  session({
    secret: process.env.SESSION_SECRET || 'elite-education-secret-change-me',
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: isHosted,
      sameSite: 'lax',
      maxAge: 1000 * 60 * 60 * 8,
    },
  })
);

app.use('/style.css', express.static(path.join(__dirname, 'public', 'style.css')));
app.use('/js', express.static(path.join(__dirname, 'public', 'js')));

function safeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    role: user.role,
    username: user.username,
    full_name: user.full_name,
  };
}

function roleHome(role) {
  if (role === 'admin') return '/admin';
  if (role === 'teacher') return '/teacher';
  if (role === 'student') return '/student';
  if (role === 'parent') return '/parent';
  return '/';
}

function requireAuth(req, res, next) {
  if (req.session && req.session.user) return next();
  if (req.path.startsWith('/api/')) {
    return res.status(401).json({ error: 'Avval tizimga kiring.' });
  }
  return res.redirect('/');
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.session || !req.session.user) {
      if (req.path.startsWith('/api/')) {
        return res.status(401).json({ error: 'Avval tizimga kiring.' });
      }
      return res.redirect('/');
    }
    if (req.session.user.role !== role) {
      if (req.path.startsWith('/api/')) {
        return res.status(403).json({ error: "Sizda bu bo'limga ruxsat yo'q." });
      }
      return res.redirect(roleHome(req.session.user.role));
    }
    return next();
  };
}

function requireAnyRole(roles) {
  return (req, res, next) => {
    if (!req.session || !req.session.user) {
      if (req.path.startsWith('/api/')) {
        return res.status(401).json({ error: 'Avval tizimga kiring.' });
      }
      return res.redirect('/');
    }
    if (!roles.includes(req.session.user.role)) {
      if (req.path.startsWith('/api/')) {
        return res.status(403).json({ error: "Sizda bu bo'limga ruxsat yo'q." });
      }
      return res.redirect(roleHome(req.session.user.role));
    }
    return next();
  };
}

function sendView(res, fileName) {
  return res.sendFile(path.join(__dirname, 'views', fileName));
}

function validateRequired(fields, body) {
  for (const field of fields) {
    if (body[field] === undefined || body[field] === null || String(body[field]).trim() === '') {
      return `${field} maydoni to'ldirilishi shart.`;
    }
  }
  return null;
}

function handleDbError(res, err, fallbackMessage) {
  if (err && err.status && err.message) {
    return res.status(err.status).json({ error: err.message });
  }
  var isUnique = err && (
    err.code === 'SQLITE_CONSTRAINT_UNIQUE' ||
    err.errcode === 2067 ||
    (err.message && err.message.indexOf('UNIQUE constraint failed') !== -1)
  );
  if (isUnique) {
    return res.status(400).json({ error: 'Bu ID yoki foydalanuvchi nomi allaqachon mavjud.' });
  }
  var isCheck = err && (
    err.code === 'SQLITE_CONSTRAINT_CHECK' ||
    (err.message && err.message.indexOf('CHECK constraint failed') !== -1)
  );
  if (isCheck) {
    return res.status(400).json({ error: 'Kiritilgan ma\'lumotlar talablarga mos emas.' });
  }
  console.error(err);
  return res.status(500).json({ error: fallbackMessage || 'Server xatoligi yuz berdi.' });
}

// ---------- Pages ----------
app.get('/', (req, res) => {
  if (req.session && req.session.user) {
    return res.redirect(roleHome(req.session.user.role));
  }
  return sendView(res, 'login.html');
});

app.get('/admin', requireRole('admin'), (req, res) => sendView(res, 'admin-dashboard.html'));
app.get('/admin/students', requireRole('admin'), (req, res) => sendView(res, 'admin-students.html'));
app.get('/admin/teachers', requireRole('admin'), (req, res) => sendView(res, 'admin-teachers.html'));
app.get('/teacher', requireRole('teacher'), (req, res) => sendView(res, 'teacher-panel.html'));
app.get('/student', requireRole('student'), (req, res) => sendView(res, 'student-panel.html'));

// Yangi bo'limlar (rol bo'yicha)
app.get('/admin/groups', requireRole('admin'), (req, res) => sendView(res, 'admin-groups.html'));
app.get('/admin/schedule', requireRole('admin'), (req, res) => sendView(res, 'admin-schedule.html'));
app.get('/admin/results', requireRole('admin'), (req, res) => sendView(res, 'admin-results.html'));
app.get('/admin/parents', requireRole('admin'), (req, res) => sendView(res, 'admin-parents.html'));
app.get('/admin/payments', requireRole('admin'), (req, res) => sendView(res, 'admin-payments.html'));
app.get('/admin/profile', requireRole('admin'), (req, res) => sendView(res, 'admin-profile.html'));
app.get('/admin/settings', requireRole('admin'), (req, res) => sendView(res, 'admin-settings.html'));

app.get('/teacher/attendance', requireRole('teacher'), (req, res) => sendView(res, 'teacher-attendance.html'));
app.get('/teacher/grades', requireRole('teacher'), (req, res) => sendView(res, 'teacher-grades.html'));
app.get('/teacher/schedule', requireRole('teacher'), (req, res) => sendView(res, 'teacher-schedule.html'));
app.get('/teacher/profile', requireRole('teacher'), (req, res) => sendView(res, 'teacher-profile.html'));
app.get('/teacher/settings', requireRole('teacher'), (req, res) => sendView(res, 'teacher-settings.html'));

app.get('/student/grades', requireRole('student'), (req, res) => sendView(res, 'student-grades.html'));
app.get('/student/attendance', requireRole('student'), (req, res) => sendView(res, 'student-attendance.html'));
app.get('/student/schedule', requireRole('student'), (req, res) => sendView(res, 'student-schedule.html'));
app.get('/student/payments', requireRole('student'), (req, res) => sendView(res, 'student-payments.html'));
app.get('/student/profile', requireRole('student'), (req, res) => sendView(res, 'student-profile.html'));
app.get('/student/settings', requireRole('student'), (req, res) => sendView(res, 'student-settings.html'));

app.get('/parent', requireRole('parent'), (req, res) => sendView(res, 'parent-dashboard.html'));
app.get('/parent/grades', requireRole('parent'), (req, res) => sendView(res, 'parent-grades.html'));
app.get('/parent/attendance', requireRole('parent'), (req, res) => sendView(res, 'parent-attendance.html'));
app.get('/parent/schedule', requireRole('parent'), (req, res) => sendView(res, 'parent-schedule.html'));
app.get('/parent/payments', requireRole('parent'), (req, res) => sendView(res, 'parent-payments.html'));
app.get('/parent/profile', requireRole('parent'), (req, res) => sendView(res, 'parent-profile.html'));
app.get('/parent/settings', requireRole('parent'), (req, res) => sendView(res, 'parent-settings.html'));

// ---------- Auth ----------
app.post('/api/login', (req, res) => {
  const { role, username, password } = req.body || {};
  const allowedRoles = ['admin', 'teacher', 'student', 'parent'];

  if (!role || !username || !password) {
    return res.status(400).json({ error: "Rol, ID va parolni kiriting." });
  }
  if (!allowedRoles.includes(role)) {
    return res.status(400).json({ error: "Noto'g'ri foydalanuvchi turi." });
  }

  const user = getUserByUsername(String(username).trim());
  if (!user || user.role !== role) {
    return res.status(401).json({ error: "ID, parol yoki foydalanuvchi turi noto'g'ri." });
  }

  const ok = bcrypt.compareSync(String(password), user.password_hash);
  if (!ok) {
    return res.status(401).json({ error: "ID, parol yoki foydalanuvchi turi noto'g'ri." });
  }

  req.session.user = safeUser(user);
  return res.json({ ok: true, redirect: roleHome(user.role), user: safeUser(user) });
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('connect.sid');
    res.json({ ok: true, redirect: '/' });
  });
});

app.get('/api/me', requireAuth, (req, res) => {
  const fresh = getUserById(req.session.user.id);
  if (!fresh) {
    return req.session.destroy(() => {
      res.status(401).json({ error: 'Sessiya tugagan.' });
    });
  }
  req.session.user = safeUser(fresh);
  res.json({ user: safeUser(fresh) });
});

// ---------- Admin: stats ----------
app.get('/api/admin/stats', requireRole('admin'), (req, res) => {
  try {
    res.json(getStats());
  } catch (err) {
    handleDbError(res, err, 'Statistikani olishda xatolik.');
  }
});

app.get('/api/admin/activity', requireRole('admin'), (req, res) => {
  try {
    res.json({
      trend: getStudentTrend(7),
      recentStudents: getRecentStudents(6),
    });
  } catch (err) {
    handleDbError(res, err, 'Dinamika ma\'lumotlarini olishda xatolik.');
  }
});

// ---------- Admin: teachers ----------
app.get('/api/admin/teachers', requireRole('admin'), (req, res) => {
  try {
    const teachers = listTeachers().map((t) => ({
      id: t.id,
      user_id: t.user_id || null,
      first_name: t.first_name,
      last_name: t.last_name,
      phone: t.phone,
      teacher_code: t.teacher_code,
      username: t.username,
      password: t.password,
      salary: t.salary,
      students_count: t.students_count,
      status: t.status,
    }));
    res.json({ teachers });
  } catch (err) {
    handleDbError(res, err, "O'qituvchilar ro'yxatini olishda xatolik.");
  }
});

app.post('/api/admin/teachers', requireRole('admin'), (req, res) => {
  const errMsg = validateRequired(['first_name', 'last_name', 'phone', 'teacher_code', 'password', 'salary', 'students_count'], req.body || {});
  if (errMsg) return res.status(400).json({ error: "Barcha maydonlarni to'ldiring." });
  try {
    const created = createTeacher(req.body);
    res.status(201).json({ ok: true, teacher: getTeacherById(created.id) });
  } catch (err) {
    handleDbError(res, err, "O'qituvchini saqlashda xatolik.");
  }
});

app.put('/api/admin/teachers/:id', requireRole('admin'), (req, res) => {
  const errMsg = validateRequired(['first_name', 'last_name', 'phone', 'teacher_code', 'salary', 'students_count'], req.body || {});
  if (errMsg) return res.status(400).json({ error: "Barcha maydonlarni to'ldiring." });
  try {
    const updated = updateTeacher(Number(req.params.id), req.body);
    if (!updated) return res.status(404).json({ error: "O'qituvchi topilmadi." });
    res.json({ ok: true, teacher: updated });
  } catch (err) {
    handleDbError(res, err, "O'qituvchini yangilashda xatolik.");
  }
});

app.delete('/api/admin/teachers/:id', requireRole('admin'), (req, res) => {
  try {
    const ok = deleteTeacher(Number(req.params.id));
    if (!ok) return res.status(404).json({ error: "O'qituvchi topilmadi." });
    res.json({ ok: true });
  } catch (err) {
    handleDbError(res, err, "O'qituvchini o'chirishda xatolik.");
  }
});

// ---------- Admin: students ----------
app.get('/api/admin/students', requireRole('admin'), (req, res) => {
  try {
    const students = listStudents().map((s) => ({
      id: s.id,
      user_id: s.user_id || null,
      first_name: s.first_name,
      last_name: s.last_name,
      student_code: s.student_code,
      username: s.username,
      password: s.password,
      group_name: s.group_name,
      teacher_name: s.teacher_name,
    }));
    res.json({ students });
  } catch (err) {
    handleDbError(res, err, "O'quvchilar ro'yxatini olishda xatolik.");
  }
});

app.post('/api/admin/students', requireRole('admin'), (req, res) => {
  const errMsg = validateRequired(['first_name', 'last_name', 'student_code', 'password', 'group_name'], req.body || {});
  if (errMsg) return res.status(400).json({ error: "Barcha maydonlarni to'ldiring." });
  try {
    const created = createStudent(req.body);
    res.status(201).json({ ok: true, student: getStudentById(created.id) });
  } catch (err) {
    handleDbError(res, err, "O'quvchini saqlashda xatolik.");
  }
});

app.put('/api/admin/students/:id', requireRole('admin'), (req, res) => {
  const errMsg = validateRequired(['first_name', 'last_name', 'student_code', 'group_name'], req.body || {});
  if (errMsg) return res.status(400).json({ error: "Barcha maydonlarni to'ldiring." });
  try {
    const updated = updateStudent(Number(req.params.id), req.body);
    if (!updated) return res.status(404).json({ error: "O'quvchi topilmadi." });
    res.json({ ok: true, student: updated });
  } catch (err) {
    handleDbError(res, err, "O'quvchini yangilashda xatolik.");
  }
});

app.delete('/api/admin/students/:id', requireRole('admin'), (req, res) => {
  try {
    const ok = deleteStudent(Number(req.params.id));
    if (!ok) return res.status(404).json({ error: "O'quvchi topilmadi." });
    res.json({ ok: true });
  } catch (err) {
    handleDbError(res, err, "O'quvchini o'chirishda xatolik.");
  }
});

// ---------- Teacher panel ----------
app.get('/api/teacher/me', requireRole('teacher'), (req, res) => {
  try {
    const teacher = getTeacherByUserId(req.session.user.id);
    if (!teacher) {
      return res.status(404).json({ error: "O'qituvchi profili topilmadi." });
    }
    const fullName = `${teacher.first_name} ${teacher.last_name}`.trim();
    const students = getStudentsByTeacherName(fullName);
    res.json({
      profile: {
        id: teacher.id,
        full_name: fullName,
        phone: teacher.phone,
        teacher_code: teacher.teacher_code,
        username: teacher.username,
        salary: teacher.salary,
        students_count: teacher.students_count,
        status: teacher.status,
      },
      students,
    });
  } catch (err) {
    handleDbError(res, err, "O'qituvchi ma'lumotlarini olishda xatolik.");
  }
});

// ---------- Student panel ----------
app.get('/api/student/me', requireRole('student'), (req, res) => {
  try {
    const student = getStudentByUserId(req.session.user.id);
    if (!student) {
      return res.status(404).json({ error: "O'quvchi profili topilmadi." });
    }
    res.json({
      profile: {
        id: student.id,
        full_name: `${student.first_name} ${student.last_name}`.trim(),
        student_code: student.student_code,
        username: student.username,
        group_name: student.group_name,
        teacher_name: student.teacher_name,
      },
    });
  } catch (err) {
    handleDbError(res, err, "O'quvchi ma'lumotlarini olishda xatolik.");
  }
});

// ---------- Kengaytirilgan bo'limlar ----------
registerExtendedRoutes(app, { requireRole, requireAnyRole, requireAuth, roleHome, handleDbError });

// ---------- Fallback ----------
app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'Topilmadi.' });
  }
  if (req.session && req.session.user) {
    return res.redirect(roleHome(req.session.user.role));
  }
  return res.redirect('/');
});

app.listen(PORT, () => {
  console.log(`Elite Education server running on http://localhost:${PORT}`);
});
