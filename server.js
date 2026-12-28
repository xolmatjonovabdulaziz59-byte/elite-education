const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

// Muhit o'zgaruvchilari: mahalliy .env faylidan (faqat mavjud bo'lsa, muhitni bosmaydi)
function loadDotEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!m || process.env[m[1]] !== undefined) continue;
    let value = m[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[m[1]] = value;
  }
}
loadDotEnv(process.env.ELITE_DOTENV_FILE || path.join(__dirname, '.env'));

const PORT = process.env.PORT || 3000;
const isHosted = Boolean(process.env.RENDER || process.env.NODE_ENV === 'production');
const WEAK_SECRETS = new Set([
  'elite-education-secret-change-me', 'replace-with-at-least-32-random-characters',
  'change-me', 'secret', 'changeme',
]);
const sessionSecret = String(process.env.SESSION_SECRET || '');
if (sessionSecret.length < 32 || WEAK_SECRETS.has(sessionSecret.toLowerCase())) {
  throw new Error("SESSION_SECRET muhit o'zgaruvchisida belgilanishi shart (kamida 32 belgi, zaif standart kalitlar taqiqlanadi).");
}

const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const { loginBlockSeconds, recordFailedLogin, resetLoginFailures } = require('./security');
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
  getAuthVersion,
  getStats,
  getStudentTrend,
  getRecentStudents,
  getTeacherByUserId,
  getStudentByUserId,
  getStudentsByTeacherId,
} = require('./db');
const { initExtendedDb } = require('./db-extended');
const { registerExtendedRoutes } = require('./routes-extended');
const { initFeaturesDb } = require('./features-db');
const { registerFeatureRoutes } = require('./routes-features');
const SSE = require('./sse-hub');
const { initAvatars, avatarVersion, registerAvatarRoutes } = require('./avatar-db');

const app = express();
if (isHosted) app.set('trust proxy', 1);

initDb();
initExtendedDb();
initFeaturesDb();
initAvatars();
const managedCredentials = require("./managed-credentials");
managedCredentials.initManagedCredentials();

app.use(express.json({ limit: '12mb' }));
app.use(express.urlencoded({ extended: false }));
app.use(
  session({
    secret: sessionSecret,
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

// Sessiya bekor qilinganda (chiqish, parol almashish, foydalanuvchi o'chirilishi)
// shu sessiyaga tegishli SSE ulanishi darhol yopiladi
app.use((req, res, next) => {
  if (req.session && typeof req.session.destroy === 'function') {
    const sessionId = req.sessionID;
    const origDestroy = req.session.destroy.bind(req.session);
    req.session.destroy = function (cb) {
      SSE.closeSessionConnections(sessionId, 'session-destroyed');
      return origDestroy(cb);
    };
  }
  next();
});

// Parol yangilanganda barcha eski sessiyalar bekor qilinadi va SSE oqimlari yopiladi
app.use((req, res, next) => {
  if (!req.session || !req.session.user) return next();
  const version = getAuthVersion(req.session.user.id);
  if (version === null || version !== Number(req.session.user.authVersion || 0)) {
    SSE.closeUserConnections(req.session.user.id, 'auth-version-changed');
    return req.session.destroy(() => {
      res.clearCookie('connect.sid');
      if (req.path.startsWith('/api/')) {
        return res.status(401).json({ error: 'Sessiya tugagan. Qayta tizimga kiring.' });
      }
      return res.redirect('/');
    });
  }
  return next();
});

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

app.use('/style.css', express.static(path.join(__dirname, 'public', 'style.css')));
app.use('/js', express.static(path.join(__dirname, 'public', 'js')));

function safeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    role: user.role,
    username: user.username,
    full_name: user.full_name,
    avatar_version: avatarVersion(user.id),
  };
}

function sessionUser(user) {
  if (!user) return null;
  return Object.assign(safeUser(user), { authVersion: Number(user.auth_version || 0) });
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

function validPassword(value) {
  return typeof value === 'string' && value.length >= 8 && value.length <= 128;
}

function publicTeacher(t) {
  return {
    id: t.id,
    user_id: t.user_id || null,
    first_name: t.first_name,
    last_name: t.last_name,
    phone: t.phone,
    teacher_code: t.teacher_code,
    username: t.username,
    salary: t.salary,
    students_count: t.students_count,
    status: t.status,
  };
}

function publicStudent(s) {
  return {
    id: s.id,
    user_id: s.user_id || null,
    first_name: s.first_name,
    last_name: s.last_name,
    student_code: s.student_code,
    username: s.username,
    group_name: s.group_name,
    teacher_name: s.teacher_name,
    teacher_id: s.teacher_id || null,
    teacher_review: Number(s.teacher_review || 0),
  };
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

// Yangi bo'limlar (vazifalar, testlar, xabarlar, reyting)
app.get('/admin/homework', requireRole('admin'), (req, res) => sendView(res, 'admin-homework.html'));
app.get('/admin/tests', requireRole('admin'), (req, res) => sendView(res, 'admin-tests.html'));
app.get('/admin/messages', requireRole('admin'), (req, res) => sendView(res, 'admin-messages.html'));
app.get('/admin/rating', requireRole('admin'), (req, res) => sendView(res, 'admin-rating.html'));
app.get('/teacher/homework', requireRole('teacher'), (req, res) => sendView(res, 'teacher-homework.html'));
app.get('/teacher/tests', requireRole('teacher'), (req, res) => sendView(res, 'teacher-tests.html'));
app.get('/teacher/messages', requireRole('teacher'), (req, res) => sendView(res, 'teacher-messages.html'));
app.get('/teacher/rating', requireRole('teacher'), (req, res) => sendView(res, 'teacher-rating.html'));
app.get('/student/homework', requireRole('student'), (req, res) => sendView(res, 'student-homework.html'));
app.get('/student/tests', requireRole('student'), (req, res) => sendView(res, 'student-tests.html'));
app.get('/student/rating', requireRole('student'), (req, res) => sendView(res, 'student-rating.html'));
app.get('/parent/homework', requireRole('parent'), (req, res) => sendView(res, 'parent-homework.html'));
app.get('/parent/tests', requireRole('parent'), (req, res) => sendView(res, 'parent-tests.html'));
app.get('/parent/messages', requireRole('parent'), (req, res) => sendView(res, 'parent-messages.html'));
app.get('/parent/rating', requireRole('parent'), (req, res) => sendView(res, 'parent-rating.html'));

// ---------- Auth ----------
// Mavjud bo'lmagan foydalanuvchida ham vaqt farqi orqali ID ni aniqlash imkoni bo'lmasligi uchun
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(crypto.randomBytes(24).toString('hex'), 10);

app.post('/api/login', (req, res) => {
  const { role, username, password } = req.body || {};
  const allowedRoles = ['admin', 'teacher', 'student', 'parent'];

  if (typeof role !== 'string' || typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password || username.length > 128 || password.length > 256) {
    return res.status(400).json({ error: "Rol, ID va parolni kiriting." });
  }
  if (!allowedRoles.includes(role)) {
    return res.status(400).json({ error: "Noto'g'ri foydalanuvchi turi." });
  }

  const id = String(username).trim();
  const retryAfter = loginBlockSeconds(req, id);
  if (retryAfter > 0) {
    res.setHeader('Retry-After', String(retryAfter));
    return res.status(429).json({ error: `Juda ko'p noto'g'ri login urinishi. ${Math.max(1, Math.ceil(retryAfter / 60))} daqiqadan keyin qayta urinib ko'ring.` });
  }

  const user = getUserByUsername(id);
  const roleMatches = Boolean(user && user.role === role);
  const ok = roleMatches ? bcrypt.compareSync(String(password), user.password_hash) : false;
  if (!roleMatches) bcrypt.compareSync(String(password), DUMMY_PASSWORD_HASH);
  if (!ok) {
    recordFailedLogin(req, id);
    return res.status(401).json({ error: "ID, parol yoki foydalanuvchi turi noto'g'ri." });
  }

  resetLoginFailures(req, id);
  // Sessiya fixatsiyasining oldini olish uchun har login yangi sessiya ID si yaratiladi
  return req.session.regenerate((err) => {
    if (err) return res.status(500).json({ error: 'Sessiya yaratishda xatolik.' });
    req.session.user = sessionUser(user);
    return res.json({ ok: true, redirect: roleHome(user.role), user: safeUser(user) });
  });
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('connect.sid');
    res.json({ ok: true, redirect: '/' });
  });
});

registerAvatarRoutes(app, requireAuth);

app.get('/api/me', requireAuth, (req, res) => {
  const fresh = getUserById(req.session.user.id);
  if (!fresh) {
    return req.session.destroy(() => {
      res.status(401).json({ error: 'Sessiya tugagan.' });
    });
  }
  req.session.user = sessionUser(fresh);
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
// Optional on create; an omitted or blank value on edit preserves the stored count.
function optionalTeacherStudentCount(value, fallback = 0) {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) return fallback;
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value.trim()))) return null;
  const count = Number(value);
  return Number.isInteger(count) && count >= 0 && count <= 2147483647 ? count : null;
}
app.get('/api/admin/teachers', requireRole('admin'), (req, res) => {
  try {
    res.json({ teachers: listTeachers().map(publicTeacher) });
  } catch (err) {
    handleDbError(res, err, "O'qituvchilar ro'yxatini olishda xatolik.");
  }
});

app.post('/api/admin/teachers', requireRole('admin'), (req, res) => {
  const b = req.body || {};
  const errMsg = validateRequired(['first_name', 'last_name', 'phone', 'salary'], b);
  if (errMsg) return res.status(400).json({ error: "Barcha maydonlarni to‘ldiring." });
  try {
    const studentsCount = optionalTeacherStudentCount(b.students_count);
    if (studentsCount === null) return res.status(400).json({error:"O'quvchilar soni manfiy bo'lmagan butun son bo'lishi kerak."});
    const issued = managedCredentials.generate('teacher');
    const created = createTeacher({...b, students_count:studentsCount, teacher_code:issued.username, password:issued.password, managed:true});
    res.set('Cache-Control','no-store, private').status(201).json({ok:true,teacher:publicTeacher(getTeacherById(created.id)),password:issued.password});
  } catch (err) { handleDbError(res,err,'Hisob yaratishda xatolik.'); }
});

app.put('/api/admin/teachers/:id', requireRole('admin'), (req,res)=>{
  const b=req.body||{};
  if(validateRequired(['first_name', 'last_name', 'phone', 'salary'],b))return res.status(400).json({error:'Barcha maydonlarni to‘ldiring.'});
  try {
    const existing=getTeacherById(Number(req.params.id));
    if(!existing)return res.status(404).json({error:'Hisob topilmadi.'});
    const studentsCount = optionalTeacherStudentCount(b.students_count, existing.students_count);
    if (studentsCount === null) return res.status(400).json({error:"O'quvchilar soni manfiy bo'lmagan butun son bo'lishi kerak."});
    const issued=existing.user_id?null:managedCredentials.generate('teacher');
    const data={...b,students_count:studentsCount,teacher_code:issued?issued.username:existing.teacher_code,password:issued?issued.password:undefined,managed:!!issued};
    const updated=updateTeacher(Number(req.params.id),data);
    res.set('Cache-Control','no-store, private').json({ok:true,teacher:publicTeacher(updated),...(issued?{password:issued.password}:{})});
  }catch(err){handleDbError(res,err,'Hisob yangilashda xatolik.');}
});

app.post('/api/admin/teachers/:id/password',requireRole('admin'),(req,res)=>{
  try {
    const account=getTeacherById(Number(req.params.id));
    if(!account||!account.user_id)return res.status(404).json({error:'Hisob topilmadi.'});
    const password=managedCredentials.resetIssued(account.user_id);
    res.set('Cache-Control','no-store, private').json({ok:true,password});
  }catch(err){handleDbError(res,err,'Parol yangilashda xatolik.');}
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
    res.json({ students: listStudents().map(publicStudent) });
  } catch (err) {
    handleDbError(res, err, "O'quvchilar ro'yxatini olishda xatolik.");
  }
});

app.post('/api/admin/students', requireRole('admin'), (req, res) => {
  const b = req.body || {};
  const errMsg = validateRequired(['first_name', 'last_name', 'group_name'], b);
  if (errMsg) return res.status(400).json({ error: "Barcha maydonlarni to‘ldiring." });
  try {
    const issued = managedCredentials.generate('student');
    const created = createStudent({...b, student_code:issued.username, password:issued.password, managed:true});
    res.set('Cache-Control','no-store, private').status(201).json({ok:true,student:publicStudent(getStudentById(created.id)),password:issued.password});
  } catch (err) { handleDbError(res,err,'Hisob yaratishda xatolik.'); }
});

app.put('/api/admin/students/:id', requireRole('admin'), (req,res)=>{
  const b=req.body||{};
  if(validateRequired(['first_name', 'last_name', 'group_name'],b))return res.status(400).json({error:'Barcha maydonlarni to‘ldiring.'});
  try {
    const existing=getStudentById(Number(req.params.id));
    if(!existing)return res.status(404).json({error:'Hisob topilmadi.'});
    const issued=existing.user_id?null:managedCredentials.generate('student');
    const data={...b,student_code:issued?issued.username:existing.student_code,password:issued?issued.password:undefined,managed:!!issued};
    const updated=updateStudent(Number(req.params.id),data);
    res.set('Cache-Control','no-store, private').json({ok:true,student:publicStudent(updated),...(issued?{password:issued.password}:{})});
  }catch(err){handleDbError(res,err,'Hisob yangilashda xatolik.');}
});

app.post('/api/admin/students/:id/password',requireRole('admin'),(req,res)=>{
  try {
    const account=getStudentById(Number(req.params.id));
    if(!account||!account.user_id)return res.status(404).json({error:'Hisob topilmadi.'});
    const password=managedCredentials.resetIssued(account.user_id);
    res.set('Cache-Control','no-store, private').json({ok:true,password});
  }catch(err){handleDbError(res,err,'Parol yangilashda xatolik.');}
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
    const students = getStudentsByTeacherId(teacher.id);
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
managedCredentials.registerManagedRoutes(app, requireRole, handleDbError);
registerExtendedRoutes(app, { requireRole, requireAnyRole, requireAuth, roleHome, handleDbError });
registerFeatureRoutes(app, { requireRole, requireAnyRole, requireAuth, roleHome, handleDbError });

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
