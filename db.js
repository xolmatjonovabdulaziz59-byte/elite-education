const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const SSE = require('./sse-hub');

const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = process.env.ELITE_DB_PATH || path.join(dataDir, 'elite.db');
const pgUrl = process.env.ELITE_DATABASE_URL;
const pgTestPath = process.env.ELITE_PGLITE_PATH;
if (process.env.ELITE_REQUIRE_POSTGRES === '1' && !pgUrl) throw Error('ELITE_DATABASE_URL is required; SQLite fallback disabled');
if (pgTestPath && (process.env.RENDER || process.env.NODE_ENV === 'production' || !path.resolve(pgTestPath).startsWith(path.join(dataDir, 'backups') + path.sep) || !path.basename(pgTestPath).startsWith('_pgtest-'))) {
  throw new Error('PGlite is allowed only for isolated local tests');
}
if (pgUrl && pgTestPath) throw new Error('Choose only one PostgreSQL source');
const db = pgUrl || pgTestPath
  ? new (require('./postgres-sync').PostgresSync)({connectionString:pgUrl,testPath:pgTestPath})
  : new DatabaseSync(dbPath);

function initDb() {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role TEXT NOT NULL CHECK (role IN ('admin', 'teacher', 'student', 'parent')),
      username TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      auth_version INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS teachers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER UNIQUE,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      teacher_code TEXT NOT NULL UNIQUE,
      salary INTEGER NOT NULL DEFAULT 0,
      students_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Faol',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER UNIQUE,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      student_code TEXT NOT NULL UNIQUE,
      group_name TEXT NOT NULL DEFAULT '',
      teacher_name TEXT NOT NULL DEFAULT '',
      teacher_id INTEGER,
      teacher_review INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );
  `);

  // Eski bazada role CHECK ga 'parent' qo'shish va plain_password_enc ni xavfsiz olib tashlash
  if (db.dialect !== 'postgres') {
  const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  const usersTable = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").get();
  const needsParentRole = usersTable && usersTable.sql && usersTable.sql.indexOf("'parent'") === -1;
  if (needsParentRole || userCols.includes('plain_password_enc') || !userCols.includes('auth_version')) {
    db.exec('PRAGMA foreign_keys = OFF');
    db.exec(`
      CREATE TABLE users_migrated (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        role TEXT NOT NULL CHECK (role IN ('admin', 'teacher', 'student', 'parent')),
        username TEXT NOT NULL UNIQUE,
        full_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        auth_version INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO users_migrated (id, role, username, full_name, password_hash, auth_version, created_at)
      SELECT id, role, username, full_name, password_hash,
             ${userCols.includes('auth_version') ? 'COALESCE(auth_version, 0)' : '0'},
             created_at
      FROM users;
      DROP TABLE users;
      ALTER TABLE users_migrated RENAME TO users;
    `);
    db.exec('PRAGMA foreign_keys = ON');
    if (userCols.includes('plain_password_enc')) {
      console.log('[db] plain_password_enc ustuni xavfsiz olib tashlandi (password_hash saqlandi).');
    }
  }

  }

  // O'quvchilarga yagona teacher_id va noaniq bog'lanish belgisini qo'shish
  const studentCols = db.prepare('PRAGMA table_info(students)').all().map((c) => c.name);
  let needsLinkBackfill = false;
  if (!studentCols.includes('teacher_id')) {
    db.exec('ALTER TABLE students ADD COLUMN teacher_id INTEGER');
    needsLinkBackfill = true;
  }
  if (!studentCols.includes('teacher_review')) {
    db.exec('ALTER TABLE students ADD COLUMN teacher_review INTEGER NOT NULL DEFAULT 0');
    needsLinkBackfill = true;
  }
  if (needsLinkBackfill) {
    // Faqat bir marta: ism-familiya bo'yicha noyob moslikni ID ga o'tkazish,
    // 0 yoki bir nechta moslik bo'lsa admin tasdiqlashi uchun belgilash
    const rows = db.prepare('SELECT id, teacher_name FROM students WHERE teacher_id IS NULL AND teacher_review = 0').all();
    const teachers = db.prepare("SELECT id, TRIM(first_name || ' ' || last_name) AS full_name FROM teachers").all();
    const byName = new Map();
    teachers.forEach((t) => {
      if (!t.full_name) return;
      if (!byName.has(t.full_name)) byName.set(t.full_name, []);
      byName.get(t.full_name).push(t.id);
    });
    db.exec('BEGIN');
    try {
      rows.forEach((s) => {
        const matches = byName.get(String(s.teacher_name || '').trim()) || [];
        if (matches.length === 1) {
          db.prepare('UPDATE students SET teacher_id = ?, teacher_review = 0 WHERE id = ?').run(matches[0], s.id);
        } else {
          db.prepare('UPDATE students SET teacher_id = NULL, teacher_review = 1 WHERE id = ?').run(s.id);
        }
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  const admin = db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get();
  if (!admin) {
    // Boshlang'ich admin paroli faqat muhit o'zgaruvchisidan olinadi; zaif standart parol yo'q
    const adminPassword = String(process.env.ELITE_ADMIN_PASSWORD || '');
    if (adminPassword.length < 12 || Buffer.byteLength(adminPassword, 'utf8') > 72 || /^(?:admin123|replace-with-strong-initial-admin-password|password1234|changeme1234)$/i.test(adminPassword)) {
      throw new Error("ELITE_ADMIN_PASSWORD muhit o'zgaruvchisida belgilanishi shart (kamida 12 belgi, zaif standart parollar taqiqlanadi).");
    }
    const passwordHash = bcrypt.hashSync(adminPassword, 10);
    db.prepare(`
      INSERT INTO users (role, username, full_name, password_hash)
      VALUES ('admin', 'admin01', 'Administrator', ?)
    `).run(passwordHash);
    console.log('[db] Initial admin created: admin01');
  }
}

// node:sqlite (DatabaseSync) has no .transaction() helper — use explicit BEGIN/COMMIT/ROLLBACK
function withTransaction(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function getUserByUsername(username) {
  return db.prepare('SELECT * FROM users WHERE username = ?').get(username);
}

function getUserById(id) {
  return db.prepare('SELECT id, role, username, full_name, auth_version, created_at FROM users WHERE id = ?').get(id);
}

function getAuthVersion(userId) {
  const row = db.prepare('SELECT auth_version FROM users WHERE id = ?').get(userId);
  return row ? Number(row.auth_version) : null;
}

function bumpAuthVersion(userId) {
  db.prepare('UPDATE users SET auth_version = COALESCE(auth_version, 0) + 1 WHERE id = ?').run(userId);
  SSE.closeUserConnections(userId, 'auth-version-changed');
}

// Eski hisobsiz yozuvga hisob yaratilganda zaif standart parol ishlatilmaydi
function randomPassword() {
  return crypto.randomBytes(12).toString('base64url');
}

function createUser({ role, username, fullName, password, managed = false }) {
  const passwordHash = bcrypt.hashSync(String(password), 10);
  const result = db.prepare(`
    INSERT INTO users (role, username, full_name, password_hash)
    VALUES (?, ?, ?, ?)
  `).run(role, username, fullName, passwordHash);
  if (managed) require("./managed-credentials").saveIssued(Number(result.lastInsertRowid), String(password), username);
  return result.lastInsertRowid;
}

function updateUserPassword(userId, password) {
  const passwordHash = bcrypt.hashSync(String(password), 10);
  db.prepare('UPDATE users SET password_hash = ?, auth_version = COALESCE(auth_version, 0) + 1 WHERE id = ?')
    .run(passwordHash, userId);
  SSE.closeUserConnections(userId, 'auth-version-changed');
}

function updateUserName(userId, fullName, username) {
  db.prepare('UPDATE users SET full_name = ?, username = ? WHERE id = ?').run(fullName, username, userId);
}

function deleteUser(userId) {
  db.prepare('DELETE FROM users WHERE id = ?').run(userId);
}

function teacherFullNameById(teacherId) {
  if (!teacherId) return '';
  const row = db.prepare("SELECT TRIM(first_name || ' ' || last_name) AS full_name FROM teachers WHERE id = ?").get(Number(teacherId));
  return row ? row.full_name : '';
}

function listTeachers() {
  return db.prepare(`
    SELECT t.*, u.username
    FROM teachers t
    LEFT JOIN users u ON u.id = t.user_id
    ORDER BY t.id DESC
  `).all();
}

function getTeacherById(id) {
  return db.prepare(`
    SELECT t.*, u.username
    FROM teachers t
    LEFT JOIN users u ON u.id = t.user_id
    WHERE t.id = ?
  `).get(id);
}

function getTeacherByUserId(userId) {
  return db.prepare(`
    SELECT t.*, u.username, u.full_name
    FROM teachers t
    LEFT JOIN users u ON u.id = t.user_id
    WHERE t.user_id = ?
  `).get(userId);
}

function createTeacher(data) {
  return withTransaction(() => {
    const fullName = `${data.first_name} ${data.last_name}`.trim();
    const userId = createUser({
      role: 'teacher',
      username: data.teacher_code,
      fullName,
      password: data.password,
      managed: data.managed === true,
    });
    const info = db.prepare(`
      INSERT INTO teachers (user_id, first_name, last_name, phone, teacher_code, salary, students_count, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      userId,
      data.first_name,
      data.last_name,
      data.phone || '',
      data.teacher_code,
      Number(data.salary || 0),
      Number(data.students_count || 0),
      data.status || 'Faol'
    );
    return { id: Number(info.lastInsertRowid), userId: Number(userId) };
  });
}

function updateTeacher(id, data) {
  return withTransaction(() => {
    const existing = getTeacherById(id);
    if (!existing) return null;
    const fullName = `${data.first_name} ${data.last_name}`.trim();

    if (existing.user_id) {
      updateUserName(existing.user_id, fullName, data.teacher_code);
      if (data.password) updateUserPassword(existing.user_id, data.password);
    } else {
      const userId = createUser({
        role: 'teacher',
        username: data.teacher_code,
        fullName,
        password: data.password || randomPassword(),
        managed: data.managed === true,
      });
      existing.user_id = Number(userId);
    }

    db.prepare(`
      UPDATE teachers
      SET first_name = ?, last_name = ?, phone = ?, teacher_code = ?, salary = ?, students_count = ?, status = ?, user_id = ?
      WHERE id = ?
    `).run(
      data.first_name,
      data.last_name,
      data.phone || '',
      data.teacher_code,
      Number(data.salary || 0),
      Number(data.students_count || 0),
      data.status || 'Faol',
      existing.user_id,
      id
    );

    return getTeacherById(id);
  });
}

function deleteTeacher(id) {
  return withTransaction(() => {
    const existing = getTeacherById(id);
    if (!existing) return false;
    // ID bog'lanishi uziladi: hech bir o'qituvchi bu o'quvchilarga ruxsat olmaydi
    db.prepare('UPDATE students SET teacher_id = NULL, teacher_review = 1 WHERE teacher_id = ?').run(id);
    db.prepare('DELETE FROM teachers WHERE id = ?').run(id);
    if (existing.user_id) deleteUser(existing.user_id);
    return true;
  });
}

function listStudents() {
  return db.prepare(`
    SELECT s.*, u.username
    FROM students s
    LEFT JOIN users u ON u.id = s.user_id
    ORDER BY s.id DESC
  `).all();
}

function getStudentById(id) {
  return db.prepare(`
    SELECT s.*, u.username
    FROM students s
    LEFT JOIN users u ON u.id = s.user_id
    WHERE s.id = ?
  `).get(id);
}

function getStudentByUserId(userId) {
  return db.prepare(`
    SELECT s.*, u.username, u.full_name
    FROM students s
    LEFT JOIN users u ON u.id = s.user_id
    WHERE s.user_id = ?
  `).get(userId);
}

// O'quvchi group_name maydonini guruhlar jadvali bilan sinxronlash
function syncStudentGroup(studentId, groupName) {
  if (!groupName) return;
  const hasGroups = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'groups'").get();
  if (!hasGroups) return;
  db.prepare('DELETE FROM group_students WHERE student_id = ?').run(studentId);
  db.prepare('INSERT OR IGNORE INTO groups (name) VALUES (?)').run(groupName);
  const group = db.prepare('SELECT id FROM groups WHERE name = ?').get(groupName);
  if (group) {
    db.prepare('INSERT OR IGNORE INTO group_students (group_id, student_id) VALUES (?, ?)').run(group.id, studentId);
  }
}

function createStudent(data) {
  return withTransaction(() => {
    const teacherId = Number(data.teacher_id) || null;
    const teacherName = teacherFullNameById(teacherId);
    const fullName = `${data.first_name} ${data.last_name}`.trim();
    const userId = createUser({
      role: 'student',
      username: data.student_code,
      fullName,
      password: data.password,
      managed: data.managed === true,
    });
    const info = db.prepare(`
      INSERT INTO students (user_id, first_name, last_name, student_code, group_name, teacher_name, teacher_id, teacher_review)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0)
    `).run(
      userId,
      data.first_name,
      data.last_name,
      data.student_code,
      data.group_name || '',
      teacherName,
      teacherId
    );
    const studentId = Number(info.lastInsertRowid);
    syncStudentGroup(studentId, data.group_name || '');
    return { id: studentId, userId: Number(userId) };
  });
}

function updateStudent(id, data) {
  return withTransaction(() => {
    const existing = getStudentById(id);
    if (!existing) return null;
    const teacherId = Number(data.teacher_id) || null;
    const teacherName = teacherFullNameById(teacherId);
    const fullName = `${data.first_name} ${data.last_name}`.trim();

    if (existing.user_id) {
      updateUserName(existing.user_id, fullName, data.student_code);
      if (data.password) updateUserPassword(existing.user_id, data.password);
    } else {
      const userId = createUser({
        role: 'student',
        username: data.student_code,
        fullName,
        password: data.password || randomPassword(),
        managed: data.managed === true,
      });
      existing.user_id = Number(userId);
    }

    db.prepare(`
      UPDATE students
      SET first_name = ?, last_name = ?, student_code = ?, group_name = ?, teacher_name = ?, teacher_id = ?, teacher_review = 0, user_id = ?
      WHERE id = ?
    `).run(
      data.first_name,
      data.last_name,
      data.student_code,
      data.group_name || '',
      teacherName,
      teacherId,
      existing.user_id,
      id
    );
    syncStudentGroup(id, data.group_name || '');

    return getStudentById(id);
  });
}

function deleteStudent(id) {
  return withTransaction(() => {
    const existing = getStudentById(id);
    if (!existing) return false;
    db.prepare('DELETE FROM students WHERE id = ?').run(id);
    if (existing.user_id) deleteUser(existing.user_id);
    return true;
  });
}

function getStats() {
  const students = db.prepare('SELECT COUNT(*) AS count FROM students').get().count;
  const teachers = db.prepare('SELECT COUNT(*) AS count FROM teachers').get().count;
  const groups = db.prepare("SELECT COUNT(DISTINCT group_name) AS count FROM students WHERE group_name IS NOT NULL AND group_name != ''").get().count;
  const teacherSalary = db.prepare('SELECT COALESCE(SUM(salary), 0) AS total FROM teachers').get().total;
  return {
    students,
    teachers,
    groups,
    teacherSalary,
  };
}

// So'nggi kunlar bo'yicha o'quvchilar soni dinamikasi (faqat bazadagi created_at asosida)
function getStudentTrend(days) {
  var count = Math.max(1, Math.min(30, Number(days) || 7));
  var rows = db.prepare(`
    SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS added
    FROM students
    GROUP BY day
    ORDER BY day
  `).all();

  var cumulativeByDay = [];
  var running = 0;
  rows.forEach(function (row) {
    if (!row.day) return;
    running += Number(row.added || 0);
    cumulativeByDay.push({ day: row.day, total: running });
  });

  var base = require('./date-utils').today();
  var by = Number(base.slice(0, 4));
  var bm = Number(base.slice(5, 7));
  var bd = Number(base.slice(8, 10));
  var result = [];
  for (var i = count - 1; i >= 0; i--) {
    var d = new Date(Date.UTC(by, bm - 1, bd - i));
    var key = d.toISOString().slice(0, 10);
    var total = 0;
    cumulativeByDay.forEach(function (item) {
      if (item.day <= key) total = item.total;
    });
    result.push({ date: key, count: total });
  }
  return result;
}

function getRecentStudents(limit) {
  var count = Math.max(1, Math.min(20, Number(limit) || 6));
  return db.prepare(`
    SELECT id, first_name, last_name, student_code, group_name, teacher_name, created_at
    FROM students
    ORDER BY created_at DESC, id DESC
    LIMIT ?
  `).all(count);
}

function getStudentsByTeacherId(teacherId) {
  return db.prepare(`
    SELECT id, first_name, last_name, student_code, group_name, teacher_name, teacher_id, teacher_review, created_at
    FROM students
    WHERE teacher_id = ? AND teacher_review = 0
    ORDER BY id DESC
  `).all(Number(teacherId));
}

module.exports = {
  db,
  initDb,
  withTransaction,
  getUserByUsername,
  getUserById,
  getAuthVersion,
  bumpAuthVersion,
  createUser,
  updateUserPassword,
  updateUserName,
  deleteUser,
  teacherFullNameById,
  listTeachers,
  getTeacherById,
  getTeacherByUserId,
  createTeacher,
  updateTeacher,
  deleteTeacher,
  listStudents,
  getStudentById,
  getStudentByUserId,
  createStudent,
  updateStudent,
  deleteStudent,
  getStats,
  getStudentTrend,
  getRecentStudents,
  getStudentsByTeacherId,
};
