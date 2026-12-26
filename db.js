const { DatabaseSync } = require('node:sqlite');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');

const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = process.env.ELITE_DB_PATH || path.join(dataDir, 'elite.db');
const db = new DatabaseSync(dbPath);

const passwordKey = crypto
  .createHash('sha256')
  .update(process.env.ELITE_PASSWORD_KEY || process.env.SESSION_SECRET || 'elite-education-secret-change-me')
  .digest();

function encryptPlainPassword(password) {
  if (!password) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', passwordKey, iv);
  const encrypted = Buffer.concat([cipher.update(String(password), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString('base64'), tag.toString('base64'), encrypted.toString('base64')].join(':');
}

function decryptPlainPassword(enc) {
  if (!enc) return '';
  try {
    const [iv, tag, data] = String(enc).split(':');
    const decipher = crypto.createDecipheriv('aes-256-gcm', passwordKey, Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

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
      plain_password_enc TEXT,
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
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );
  `);

  // Eski bazada role CHECK ga 'parent' qo'shish (ma'lumotlar saqlanadi)
  const usersTable = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").get();
  if (usersTable && usersTable.sql && usersTable.sql.indexOf("'parent'") === -1) {
    db.exec('PRAGMA foreign_keys = OFF');
    db.exec(`
      CREATE TABLE users_migrated (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        role TEXT NOT NULL CHECK (role IN ('admin', 'teacher', 'student', 'parent')),
        username TEXT NOT NULL UNIQUE,
        full_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        plain_password_enc TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO users_migrated (id, role, username, full_name, password_hash, plain_password_enc, created_at)
      SELECT id, role, username, full_name, password_hash, plain_password_enc, created_at FROM users;
      DROP TABLE users;
      ALTER TABLE users_migrated RENAME TO users;
    `);
    db.exec('PRAGMA foreign_keys = ON');
  }

  const admin = db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get();
  if (!admin) {
    const adminPassword = process.env.ELITE_ADMIN_PASSWORD || (process.env.RENDER ? '' : 'admin123');
    if (!adminPassword || (process.env.RENDER && adminPassword.length < 12)) {
      throw new Error('Set ELITE_ADMIN_PASSWORD (at least 12 characters) for hosted deployment.');
    }
    const passwordHash = bcrypt.hashSync(adminPassword, 10);
    db.prepare(`
      INSERT INTO users (role, username, full_name, password_hash, plain_password_enc)
      VALUES ('admin', 'admin01', 'Administrator', ?, ?)
    `).run(passwordHash, encryptPlainPassword(adminPassword));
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
  return db.prepare('SELECT id, role, username, full_name, created_at FROM users WHERE id = ?').get(id);
}

function createUser({ role, username, fullName, password }) {
  const passwordHash = bcrypt.hashSync(password, 10);
  const plainEnc = encryptPlainPassword(password);
  const stmt = db.prepare(`
    INSERT INTO users (role, username, full_name, password_hash, plain_password_enc)
    VALUES (?, ?, ?, ?, ?)
  `);
  const result = stmt.run(role, username, fullName, passwordHash, plainEnc);
  return result.lastInsertRowid;
}

function updateUserPassword(userId, password) {
  const passwordHash = bcrypt.hashSync(password, 10);
  db.prepare('UPDATE users SET password_hash = ?, plain_password_enc = ? WHERE id = ?')
    .run(passwordHash, encryptPlainPassword(password), userId);
}

function updateUserName(userId, fullName, username) {
  db.prepare('UPDATE users SET full_name = ?, username = ? WHERE id = ?').run(fullName, username, userId);
}

function deleteUser(userId) {
  db.prepare('DELETE FROM users WHERE id = ?').run(userId);
}

function listTeachers() {
  return db.prepare(`
    SELECT t.*, u.username, u.plain_password_enc
    FROM teachers t
    LEFT JOIN users u ON u.id = t.user_id
    ORDER BY t.id DESC
  `).all().map((row) => ({ ...row, password: decryptPlainPassword(row.plain_password_enc) }));
}

function getTeacherById(id) {
  const row = db.prepare(`
    SELECT t.*, u.username, u.plain_password_enc
    FROM teachers t
    LEFT JOIN users u ON u.id = t.user_id
    WHERE t.id = ?
  `).get(id);
  return row ? { ...row, password: decryptPlainPassword(row.plain_password_enc) } : undefined;
}

function getTeacherByUserId(userId) {
  const row = db.prepare(`
    SELECT t.*, u.username, u.full_name, u.plain_password_enc
    FROM teachers t
    LEFT JOIN users u ON u.id = t.user_id
    WHERE t.user_id = ?
  `).get(userId);
  return row ? { ...row, password: decryptPlainPassword(row.plain_password_enc) } : undefined;
}

function createTeacher(data) {
  return withTransaction(() => {
    const fullName = `${data.first_name} ${data.last_name}`.trim();
    const userId = createUser({
      role: 'teacher',
      username: data.teacher_code,
      fullName,
      password: data.password,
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
        password: data.password || 'teacher123',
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

    const oldFullName = `${existing.first_name} ${existing.last_name}`.trim();
    if (oldFullName && oldFullName !== fullName) {
      db.prepare('UPDATE students SET teacher_name = ? WHERE teacher_name = ?').run(fullName, oldFullName);
    }

    return getTeacherById(id);
  });
}

function deleteTeacher(id) {
  return withTransaction(() => {
    const existing = getTeacherById(id);
    if (!existing) return false;
    const fullName = `${existing.first_name} ${existing.last_name}`.trim();
    db.prepare('DELETE FROM teachers WHERE id = ?').run(id);
    if (fullName) db.prepare("UPDATE students SET teacher_name = '' WHERE teacher_name = ?").run(fullName);
    if (existing.user_id) deleteUser(existing.user_id);
    return true;
  });
}

function listStudents() {
  return db.prepare(`
    SELECT s.*, u.username, u.plain_password_enc
    FROM students s
    LEFT JOIN users u ON u.id = s.user_id
    ORDER BY s.id DESC
  `).all().map((row) => ({ ...row, password: decryptPlainPassword(row.plain_password_enc) }));
}

function getStudentById(id) {
  const row = db.prepare(`
    SELECT s.*, u.username, u.plain_password_enc
    FROM students s
    LEFT JOIN users u ON u.id = s.user_id
    WHERE s.id = ?
  `).get(id);
  return row ? { ...row, password: decryptPlainPassword(row.plain_password_enc) } : undefined;
}

function getStudentByUserId(userId) {
  const row = db.prepare(`
    SELECT s.*, u.username, u.full_name, u.plain_password_enc
    FROM students s
    LEFT JOIN users u ON u.id = s.user_id
    WHERE s.user_id = ?
  `).get(userId);
  return row ? { ...row, password: decryptPlainPassword(row.plain_password_enc) } : undefined;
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
    const fullName = `${data.first_name} ${data.last_name}`.trim();
    const userId = createUser({
      role: 'student',
      username: data.student_code,
      fullName,
      password: data.password,
    });
    const info = db.prepare(`
      INSERT INTO students (user_id, first_name, last_name, student_code, group_name, teacher_name)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      userId,
      data.first_name,
      data.last_name,
      data.student_code,
      data.group_name || '',
      data.teacher_name || ''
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
    const fullName = `${data.first_name} ${data.last_name}`.trim();

    if (existing.user_id) {
      updateUserName(existing.user_id, fullName, data.student_code);
      if (data.password) updateUserPassword(existing.user_id, data.password);
    } else {
      const userId = createUser({
        role: 'student',
        username: data.student_code,
        fullName,
        password: data.password || 'student123',
      });
      existing.user_id = Number(userId);
    }

    db.prepare(`
      UPDATE students
      SET first_name = ?, last_name = ?, student_code = ?, group_name = ?, teacher_name = ?, user_id = ?
      WHERE id = ?
    `).run(
      data.first_name,
      data.last_name,
      data.student_code,
      data.group_name || '',
      data.teacher_name !== undefined ? data.teacher_name : (existing.teacher_name || ''),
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

  var today = new Date();
  var result = [];
  for (var i = count - 1; i >= 0; i--) {
    var d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i));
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

function getStudentsByTeacherName(teacherName) {
  return db.prepare(`
    SELECT id, first_name, last_name, student_code, group_name, teacher_name, created_at
    FROM students
    WHERE teacher_name = ?
    ORDER BY id DESC
  `).all(teacherName);
}

module.exports = {
  db,
  initDb,
  withTransaction,
  getUserByUsername,
  getUserById,
  createUser,
  encryptPlainPassword,
  decryptPlainPassword,
  updateUserPassword,
  updateUserName,
  deleteUser,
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
  getStudentsByTeacherName,
};
