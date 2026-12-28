// ELITE EDUCATION — qo'shimcha ma'lumotlar qatlami (davomat, baholar, guruhlar, ota-onalar, to'lovlar, profil, sozlamalar)
const bcrypt = require('bcryptjs');
const {
  db,
  withTransaction,
  getUserById,
  createUser,
  updateUserPassword,
  updateUserName,
  deleteUser,
} = require('./db');
const { checkDate, checkMonth } = require('./date-utils');

const DAYS_UZ = ["Yakshanba", "Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba"];
const ATTENDANCE_UZ = { keldi: 'keldi', kelmadi: 'kelmadi', kechikdi: 'kechikdi' };

function initExtendedDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS parents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER UNIQUE,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS parent_students (
      parent_id INTEGER NOT NULL,
      student_id INTEGER NOT NULL,
      PRIMARY KEY (parent_id, student_id),
      FOREIGN KEY (parent_id) REFERENCES parents(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      teacher_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (teacher_id) REFERENCES teachers(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS group_students (
      group_id INTEGER NOT NULL,
      student_id INTEGER NOT NULL,
      PRIMARY KEY (group_id, student_id),
      FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS schedule (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL,
      day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      subject TEXT NOT NULL,
      room TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      teacher_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('keldi', 'kelmadi', 'kechikdi')),
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(student_id, date),
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
      FOREIGN KEY (teacher_id) REFERENCES teachers(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS grades (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      teacher_id INTEGER NOT NULL,
      subject TEXT NOT NULL DEFAULT 'Umumiy',
      grade INTEGER NOT NULL CHECK (grade BETWEEN 1 AND 5),
      comment TEXT NOT NULL DEFAULT '',
      date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
      FOREIGN KEY (teacher_id) REFERENCES teachers(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      month TEXT NOT NULL,
      amount INTEGER NOT NULL DEFAULT 0 CHECK (amount >= 0),
      paid_amount INTEGER NOT NULL DEFAULT 0 CHECK (paid_amount >= 0 AND paid_amount <= amount),
      due_date TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(student_id, month),
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS payment_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payment_id INTEGER NOT NULL,
      amount INTEGER NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      paid_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (payment_id) REFERENCES payments(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS payment_idempotency (
      key TEXT PRIMARY KEY,
      scope TEXT NOT NULL,
      payment_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (payment_id) REFERENCES payments(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS settings (
      user_id INTEGER PRIMARY KEY,
      theme TEXT NOT NULL DEFAULT 'dark',
      notifications INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  // Mavjud o'quvchilarning group_name maydonidan haqiqiy guruhlarni sinxronlash (demo ma'lumot emas)
  withTransaction(() => {
    const existingGroups = db.prepare("SELECT DISTINCT group_name FROM students WHERE group_name IS NOT NULL AND group_name != ''").all();
    existingGroups.forEach((row) => {
      db.prepare('INSERT OR IGNORE INTO groups (name) VALUES (?)').run(row.group_name);
    });
    db.prepare(`
      INSERT OR IGNORE INTO group_students (group_id, student_id)
      SELECT g.id, s.id FROM students s JOIN groups g ON g.name = s.group_name
      WHERE s.group_name IS NOT NULL AND s.group_name != ''
    `).run();
    db.prepare(`UPDATE groups SET teacher_id = (
      SELECT s.teacher_id FROM students s
      JOIN group_students gs ON gs.student_id = s.id
      WHERE gs.group_id = groups.id AND s.teacher_id IS NOT NULL AND s.teacher_review = 0
      LIMIT 1
    ) WHERE teacher_id IS NULL`).run();
  });
}

// ---------- Ruxsat tekshiruvlari ----------

function teacherRowByUserId(userId) {
  return db.prepare('SELECT * FROM teachers WHERE user_id = ?').get(userId);
}

function parentRowByUserId(userId) {
  return db.prepare('SELECT * FROM parents WHERE user_id = ?').get(userId);
}

function studentRowByUserId(userId) {
  return db.prepare('SELECT * FROM students WHERE user_id = ?').get(userId);
}

function getTeacherStudentIds(userId) {
  const teacher = teacherRowByUserId(userId);
  if (!teacher) return [];
  const rows = db.prepare('SELECT id FROM students WHERE teacher_id = ? AND teacher_review = 0').all(teacher.id);
  return rows.map((r) => Number(r.id));
}

function canTeacherAccessStudent(userId, studentId) {
  return getTeacherStudentIds(userId).includes(Number(studentId));
}

function getParentStudentIds(userId) {
  const parent = parentRowByUserId(userId);
  if (!parent) return [];
  return db.prepare('SELECT student_id FROM parent_students WHERE parent_id = ?')
    .all(parent.id)
    .map((r) => Number(r.student_id));
}

function canParentAccessStudent(userId, studentId) {
  return getParentStudentIds(userId).includes(Number(studentId));
}

function getStudentName(studentId) {
  const s = db.prepare('SELECT first_name, last_name FROM students WHERE id = ?').get(studentId);
  return s ? `${s.first_name} ${s.last_name}`.trim() : '';
}

// ---------- Davomat va baholar ----------

function attendancePercent(studentId) {
  const row = db.prepare(`
    SELECT
      SUM(CASE WHEN status = 'keldi' THEN 1 ELSE 0 END) AS keldi,
      SUM(CASE WHEN status = 'kelmadi' THEN 1 ELSE 0 END) AS kelmadi,
      SUM(CASE WHEN status = 'kechikdi' THEN 1 ELSE 0 END) AS kechikdi,
      COUNT(*) AS total
    FROM attendance WHERE student_id = ?
  `).get(studentId);
  const total = Number(row.total || 0);
  const attended = Number(row.keldi || 0) + Number(row.kechikdi || 0);
  return {
    keldi: Number(row.keldi || 0),
    kelmadi: Number(row.kelmadi || 0),
    kechikdi: Number(row.kechikdi || 0),
    total,
    percent: total ? Math.round((attended / total) * 100) : null,
  };
}

function getStudentSummary(studentId) {
  const grades = db.prepare('SELECT * FROM grades WHERE student_id = ? ORDER BY date DESC, id DESC').all(studentId);
  const avg = grades.length
    ? Math.round((grades.reduce((sum, g) => sum + Number(g.grade), 0) / grades.length) * 100) / 100
    : null;
  const attendance = db.prepare('SELECT * FROM attendance WHERE student_id = ? ORDER BY date DESC').all(studentId);
  return {
    grades,
    averageGrade: avg,
    attendance,
    attendanceStats: attendancePercent(studentId),
  };
}

function listAttendance(options) {
  const { teacherUserId, admin, date, groupId } = options || {};
  let sql = `
    SELECT a.*, (s.first_name || ' ' || s.last_name) AS student_name,
           s.student_code, s.group_name,
           (t.first_name || ' ' || t.last_name) AS teacher_name
    FROM attendance a
    JOIN students s ON s.id = a.student_id
    JOIN teachers t ON t.id = a.teacher_id
    WHERE 1 = 1
  `;
  const params = [];
  if (!admin) {
    const ids = getTeacherStudentIds(teacherUserId);
    if (!ids.length) return [];
    sql += ` AND a.student_id IN (${ids.map(() => '?').join(',')})`;
    params.push(...ids);
  }
  if (date) { sql += ' AND a.date = ?'; params.push(date); }
  if (groupId) {
    sql += ' AND a.student_id IN (SELECT student_id FROM group_students WHERE group_id = ?)';
    params.push(groupId);
  }
  sql += ' ORDER BY a.date DESC, s.first_name, s.last_name';
  return db.prepare(sql).all(...params);
}

function upsertAttendance(data) {
  const date = checkDate(data.date, 'Sana', true);
  const teacher = teacherRowByUserId(data.teacherUserId);
  if (!teacher) throw new Error("O'qituvchi profili topilmadi.");
  if (!canTeacherAccessStudent(data.teacherUserId, data.studentId)) {
    throw Object.assign(new Error('Bu o\'quvchi sizga biriktirilmagan.'), { status: 403 });
  }
  return withTransaction(() => {
    db.prepare(`
      INSERT INTO attendance (student_id, teacher_id, date, status, note)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(student_id, date) DO UPDATE SET
        teacher_id = excluded.teacher_id,
        status = excluded.status,
        note = excluded.note
    `).run(data.studentId, teacher.id, date, data.status, data.note || '');
    return db.prepare('SELECT * FROM attendance WHERE student_id = ? AND date = ?').get(data.studentId, date);
  });
}

function listGrades(options) {
  const { studentId, teacherUserId, admin } = options || {};
  let sql = `
    SELECT gr.*, (s.first_name || ' ' || s.last_name) AS student_name,
           s.student_code, s.group_name,
           (t.first_name || ' ' || t.last_name) AS teacher_name
    FROM grades gr
    JOIN students s ON s.id = gr.student_id
    JOIN teachers t ON t.id = gr.teacher_id
    WHERE 1 = 1
  `;
  const params = [];
  if (studentId) { sql += ' AND gr.student_id = ?'; params.push(studentId); }
  if (!admin && teacherUserId) {
    const ids = getTeacherStudentIds(teacherUserId);
    if (!ids.length) return [];
    sql += ` AND gr.student_id IN (${ids.map(() => '?').join(',')})`;
    params.push(...ids);
  }
  sql += ' ORDER BY gr.date DESC, gr.id DESC';
  return db.prepare(sql).all(...params);
}

function createGrade(data) {
  const date = checkDate(data.date, 'Sana', true);
  const teacher = teacherRowByUserId(data.teacherUserId);
  if (!teacher) throw new Error("O'qituvchi profili topilmadi.");
  if (!canTeacherAccessStudent(data.teacherUserId, data.studentId)) {
    throw Object.assign(new Error('Bu o\'quvchi sizga biriktirilmagan.'), { status: 403 });
  }
  const info = db.prepare(`
    INSERT INTO grades (student_id, teacher_id, subject, grade, comment, date)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(data.studentId, teacher.id, data.subject || 'Umumiy', data.grade, data.comment || '', date);
  return db.prepare('SELECT * FROM grades WHERE id = ?').get(Number(info.lastInsertRowid));
}

function deleteGrade(id, teacherUserId) {
  const row = db.prepare('SELECT * FROM grades WHERE id = ?').get(id);
  if (!row) return false;
  if (!canTeacherAccessStudent(teacherUserId, row.student_id)) {
    throw Object.assign(new Error('Bu bahoni o\'chirishga ruxsat yo\'q.'), { status: 403 });
  }
  db.prepare('DELETE FROM grades WHERE id = ?').run(id);
  return true;
}

function getAllResults() {
  const students = db.prepare(`
    SELECT s.id, (s.first_name || ' ' || s.last_name) AS full_name,
           s.student_code, s.group_name, s.teacher_name
    FROM students s ORDER BY s.group_name, s.first_name, s.last_name
  `).all();
  return students.map((s) => {
    const summary = getStudentSummary(s.id);
    return {
      ...s,
      grade_count: summary.grades.length,
      average_grade: summary.averageGrade,
      attendance_percent: summary.attendanceStats.percent,
      attendance_counts: summary.attendanceStats,
    };
  });
}

// ---------- Ota-onalar ----------

function listParents() {
  const parents = db.prepare(`
    SELECT p.*, u.username
    FROM parents p LEFT JOIN users u ON u.id = p.user_id
    ORDER BY p.id DESC
  `).all();
  return parents.map((p) => ({
    id: p.id,
    user_id: p.user_id,
    first_name: p.first_name,
    last_name: p.last_name,
    full_name: `${p.first_name} ${p.last_name}`.trim(),
    phone: p.phone,
    username: p.username,
    children: db.prepare(`
      SELECT s.id, (s.first_name || ' ' || s.last_name) AS full_name, s.student_code, s.group_name
      FROM parent_students ps JOIN students s ON s.id = ps.student_id
      WHERE ps.parent_id = ? ORDER BY s.first_name
    `).all(p.id),
  }));
}

function createParent(data) {
  return withTransaction(() => {
    const fullName = `${data.first_name} ${data.last_name}`.trim();
    const userId = createUser({
      role: 'parent',
      username: data.username,
      fullName,
      password: data.password,
      managed: data.managed === true,
    });
    const info = db.prepare('INSERT INTO parents (user_id, first_name, last_name, phone) VALUES (?, ?, ?, ?)')
      .run(userId, data.first_name, data.last_name, data.phone || '');
    const parentId = Number(info.lastInsertRowid);
    (data.student_ids || []).forEach((sid) => {
      const exists = db.prepare('SELECT id FROM students WHERE id = ?').get(Number(sid));
      if (exists) db.prepare('INSERT OR IGNORE INTO parent_students (parent_id, student_id) VALUES (?, ?)').run(parentId, Number(sid));
    });
    return listParents().find((p) => p.id === parentId);
  });
}

function updateParent(id, data) {
  return withTransaction(() => {
    const existing = db.prepare('SELECT * FROM parents WHERE id = ?').get(id);
    if (!existing) return null;
    const fullName = `${data.first_name} ${data.last_name}`.trim();
    if (existing.user_id) {
      updateUserName(existing.user_id, fullName, data.username);
      if (data.password) updateUserPassword(existing.user_id, data.password);
    }
    db.prepare('UPDATE parents SET first_name = ?, last_name = ?, phone = ? WHERE id = ?')
      .run(data.first_name, data.last_name, data.phone || '', id);
    if (Array.isArray(data.student_ids)) {
      db.prepare('DELETE FROM parent_students WHERE parent_id = ?').run(id);
      data.student_ids.forEach((sid) => {
        const exists = db.prepare('SELECT id FROM students WHERE id = ?').get(Number(sid));
        if (exists) db.prepare('INSERT OR IGNORE INTO parent_students (parent_id, student_id) VALUES (?, ?)').run(id, Number(sid));
      });
    }
    return listParents().find((p) => p.id === id);
  });
}

function deleteParent(id) {
  return withTransaction(() => {
    const existing = db.prepare('SELECT * FROM parents WHERE id = ?').get(id);
    if (!existing) return false;
    db.prepare('DELETE FROM parents WHERE id = ?').run(id);
    if (existing.user_id) deleteUser(existing.user_id);
    return true;
  });
}

function getParentChildren(userId) {
  const parent = parentRowByUserId(userId);
  if (!parent) return [];
  return db.prepare(`
    SELECT s.id, (s.first_name || ' ' || s.last_name) AS full_name,
           s.first_name, s.last_name, s.student_code, s.group_name, s.teacher_name
    FROM parent_students ps JOIN students s ON s.id = ps.student_id
    WHERE ps.parent_id = ? ORDER BY s.first_name, s.last_name
  `).all(parent.id);
}

// ---------- Guruhlar va dars jadvali ----------

function listGroups() {
  return db.prepare(`
    SELECT g.*, (t.first_name || ' ' || t.last_name) AS teacher_name,
           (SELECT COUNT(*) FROM group_students gs WHERE gs.group_id = g.id) AS student_count
    FROM groups g LEFT JOIN teachers t ON t.id = g.teacher_id
    ORDER BY g.id DESC
  `).all();
}

function syncGroupStudents(groupId, studentIds) {
  db.prepare('DELETE FROM group_students WHERE group_id = ?').run(groupId);
  (studentIds || []).forEach((sid) => {
    const sidNum = Number(sid);
    const exists = db.prepare('SELECT id FROM students WHERE id = ?').get(sidNum);
    if (!exists) return;
    db.prepare('INSERT OR IGNORE INTO group_students (group_id, student_id) VALUES (?, ?)').run(groupId, sidNum);
  });
  // students.group_name ni ham yangilab turish (eski jadvallar bilan moslik)
  db.prepare(`
    UPDATE students SET group_name = (
      SELECT g.name FROM groups g JOIN group_students gs ON gs.group_id = g.id
      WHERE gs.student_id = students.id LIMIT 1
    ) WHERE id IN (SELECT student_id FROM group_students WHERE group_id = ?)
  `).run(groupId);
  db.prepare(`
    UPDATE students SET group_name = '' WHERE group_name != ''
      AND id NOT IN (SELECT student_id FROM group_students)
  `).run();
  // Guruhga tayinlangan o'qituvchi ID sini o'quvchilarga ham bog'lash
  const group = db.prepare('SELECT teacher_id FROM groups WHERE id = ?').get(groupId);
  if (group && group.teacher_id) {
    const teacher = db.prepare("SELECT TRIM(first_name || ' ' || last_name) AS full_name FROM teachers WHERE id = ?")
      .get(Number(group.teacher_id));
    db.prepare(`
      UPDATE students SET teacher_id = ?, teacher_name = ?, teacher_review = 0
      WHERE id IN (SELECT student_id FROM group_students WHERE group_id = ?)
    `).run(Number(group.teacher_id), teacher ? teacher.full_name : '', groupId);
  }
}

function createGroup(data) {
  return withTransaction(() => {
    const info = db.prepare('INSERT INTO groups (name, teacher_id) VALUES (?, ?)')
      .run(data.name, data.teacher_id ? Number(data.teacher_id) : null);
    const id = Number(info.lastInsertRowid);
    syncGroupStudents(id, data.student_ids);
    return listGroups().find((g) => g.id === id);
  });
}

// Guruhga yangi o'qituvchi biriktirilganda, uning boshqa guruhlaridagi darslar bilan
// shu guruhning mavjud dars jadvali kesishishini tekshiradi.
// Yonma-yon darslar (teng chegaralar, masalan 10:00–11:00 va 11:00–12:00) ruxsat etiladi.
function assertGroupTeacherScheduleConflict(groupId, teacherId) {
  if (teacherId === null || teacherId === undefined) return;
  const own = db.prepare(`
    SELECT day_of_week, start_time, end_time, subject
    FROM schedule WHERE group_id = ? ORDER BY day_of_week, start_time, id
  `).all(groupId);
  if (!own.length) return;

  const others = db.prepare(`
    SELECT sc.day_of_week, sc.start_time, sc.end_time, sc.subject,
           g.name AS group_name,
           TRIM(t.first_name || ' ' || t.last_name) AS teacher_name
    FROM schedule sc JOIN groups g ON g.id = sc.group_id
    LEFT JOIN teachers t ON t.id = g.teacher_id
    WHERE g.teacher_id = ? AND g.id != ?
    ORDER BY sc.day_of_week, sc.start_time, sc.id
  `).all(teacherId, groupId);
  if (!others.length) return;

  const reasons = [];
  function addReason(text) { if (reasons.indexOf(text) === -1) reasons.push(text); }
  for (const s of own) {
    const sStart = parseTime(s.start_time);
    const sEnd = parseTime(s.end_time);
    if (sStart === null || sEnd === null) continue;
    for (const o of others) {
      if (Number(o.day_of_week) !== Number(s.day_of_week)) continue;
      const oStart = parseTime(o.start_time);
      const oEnd = parseTime(o.end_time);
      if (oStart === null || oEnd === null) continue;
      // Faqat haqiqiy kesishuv; teng chegaralar (yonma-yon darslar) kesishmaydi
      if (!(sStart < oEnd && oStart < sEnd)) continue;
      const dayName = DAYS_UZ[Number(s.day_of_week) - 1] || `Kun ${s.day_of_week}`;
      addReason(`${o.teacher_name || "O'qituvchi"} o'qituvchisi ${dayName} kuni ${o.start_time}–${o.end_time} oralig'ida "${o.group_name}" guruhida "${o.subject}" darsini o'tkazadi, bu "${s.subject}" darsi (${s.start_time}–${s.end_time}) bilan kesishadi.`);
    }
  }
  if (reasons.length) {
    throw Object.assign(new Error("O'qituvchini almashtirib bo'lmaydi: " + reasons.join(' ') +
      " Boshqa o'qituvchi tanlang yoki dars jadvalini o'zgartiring."), { status: 400 });
  }
}

function updateGroup(id, data) {
  return withTransaction(() => {
    const existing = db.prepare('SELECT * FROM groups WHERE id = ?').get(id);
    if (!existing) return null;
    const newTeacherId = data.teacher_id ? Number(data.teacher_id) : null;
    const oldTeacherId = existing.teacher_id === null || existing.teacher_id === undefined
      ? null : Number(existing.teacher_id);
    // Tranzaksiya ichida tekshirish: kesishuv bo'lsa o'zgarish umuman saqlanmaydi
    if (newTeacherId !== oldTeacherId) assertGroupTeacherScheduleConflict(Number(id), newTeacherId);
    db.prepare('UPDATE groups SET name = ?, teacher_id = ? WHERE id = ?')
      .run(data.name, newTeacherId, id);
    if (Array.isArray(data.student_ids)) syncGroupStudents(id, data.student_ids);
    return listGroups().find((g) => g.id === id);
  });
}

function deleteGroup(id) {
  const info = db.prepare('DELETE FROM groups WHERE id = ?').run(id);
  if (info.changes) {
    db.prepare("UPDATE students SET group_name = '' WHERE id NOT IN (SELECT student_id FROM group_students)").run();
  }
  return info.changes > 0;
}

function accessibleGroupIds(role, userId) {
  if (role === 'admin') return null; // barchasi
  if (role === 'teacher') {
    const teacher = teacherRowByUserId(userId);
    if (!teacher) return [];
    const byTeacher = db.prepare('SELECT id FROM groups WHERE teacher_id = ?').all(teacher.id).map((r) => Number(r.id));
    const byStudents = db.prepare(`
      SELECT DISTINCT gs.group_id FROM group_students gs
      JOIN students s ON s.id = gs.student_id
      WHERE s.teacher_id = ? AND s.teacher_review = 0
    `).all(teacher.id).map((r) => Number(r.group_id));
    return Array.from(new Set([...byTeacher, ...byStudents]));
  }
  if (role === 'student') {
    const student = studentRowByUserId(userId);
    if (!student) return [];
    return db.prepare('SELECT group_id FROM group_students WHERE student_id = ?').all(student.id).map((r) => Number(r.group_id));
  }
  if (role === 'parent') {
    const childIds = getParentStudentIds(userId);
    if (!childIds.length) return [];
    return db.prepare(`SELECT DISTINCT group_id FROM group_students WHERE student_id IN (${childIds.map(() => '?').join(',')})`)
      .all(...childIds).map((r) => Number(r.group_id));
  }
  return [];
}

function listSchedule(role, userId, groupId) {
  const ids = accessibleGroupIds(role, userId);
  if (ids !== null && !ids.length) return [];
  let sql = `
    SELECT sc.*, g.name AS group_name,
           (t.first_name || ' ' || t.last_name) AS teacher_name
    FROM schedule sc JOIN groups g ON g.id = sc.group_id
    LEFT JOIN teachers t ON t.id = g.teacher_id
    WHERE 1 = 1
  `;
  const params = [];
  if (ids !== null) { sql += ` AND sc.group_id IN (${ids.map(() => '?').join(',')})`; params.push(...ids); }
  if (groupId) { sql += ' AND sc.group_id = ?'; params.push(Number(groupId)); }
  sql += ' ORDER BY sc.day_of_week, sc.start_time, g.name';
  return db.prepare(sql).all(...params);
}

function parseTime(value) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value || '').trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

function normalizeRoom(room) {
  return String(room || '').trim();
}

function validateSchedule(data) {
  const groupId = Number(data.group_id);
  const day = Number(data.day_of_week);
  const start = parseTime(data.start_time);
  const end = parseTime(data.end_time);
  const subject = String(data.subject || '').trim();
  const room = normalizeRoom(data.room);

  if (!Number.isInteger(groupId) || !Number.isInteger(day) || day < 1 || day > 7 || !subject || start === null || end === null) {
    throw Object.assign(new Error("Guruh, kuni, vaqti (HH:MM) va fanini to'g'ri kiriting."), { status: 400 });
  }
  if (end <= start) {
    throw Object.assign(new Error("Dars tugash vaqti boshlanish vaqtidan keyin bo'lishi shart."), { status: 400 });
  }
  const group = db.prepare('SELECT id, teacher_id FROM groups WHERE id = ?').get(groupId);
  if (!group) {
    throw Object.assign(new Error('Tanlangan guruh topilmadi.'), { status: 400 });
  }
  return {
    groupId, day, start, end,
    start_time: String(data.start_time).trim(),
    end_time: String(data.end_time).trim(),
    subject, room, teacherId: group.teacher_id === null || group.teacher_id === undefined ? null : Number(group.teacher_id),
  };
}

// Bir kundagi vaqt oralig'i kesishuvini tekshiradi.
// Yonma-yon darslar (masalan 10:00–11:00 va 11:00–12:00) kesishmaydi deb hisoblanadi.
// excludeId — tahrirlanayotgan darsning o'zi (o'zi bilan to'qnashuv hisoblanmaydi).
function assertNoScheduleConflict(v, excludeId) {
  const skip = excludeId === undefined || excludeId === null ? null : Number(excludeId);
  const rows = db.prepare(`
    SELECT sc.id, sc.group_id, sc.start_time, sc.end_time, sc.subject, sc.room,
           g.name AS group_name, g.teacher_id,
           (t.first_name || ' ' || t.last_name) AS teacher_name
    FROM schedule sc JOIN groups g ON g.id = sc.group_id
    LEFT JOIN teachers t ON t.id = g.teacher_id
    WHERE sc.day_of_week = ?
    ORDER BY sc.start_time, sc.id
  `).all(v.day);

  const roomKey = v.room.toLowerCase();
  const reasons = [];
  function addReason(text) { if (reasons.indexOf(text) === -1) reasons.push(text); }

  for (const other of rows) {
    if (skip !== null && Number(other.id) === skip) continue;
    const otherStart = parseTime(other.start_time);
    const otherEnd = parseTime(other.end_time);
    if (otherStart === null || otherEnd === null) continue;
    // Faqat haqiqiy kesishuv: teng chegaralar (yonma-yon darslar) ruxsat etiladi
    if (!(v.start < otherEnd && otherStart < v.end)) continue;

    const sameGroup = Number(other.group_id) === v.groupId;
    const otherTeacherId = other.teacher_id === null || other.teacher_id === undefined ? null : Number(other.teacher_id);
    const sameTeacher = !sameGroup && v.teacherId !== null && otherTeacherId !== null && v.teacherId === otherTeacherId;
    const sameRoom = !sameGroup && Boolean(roomKey) && normalizeRoom(other.room).toLowerCase() === roomKey;

    if (sameGroup) {
      addReason(`Bu guruhda shu kuni ${other.start_time}–${other.end_time} oralig'ida "${other.subject}" darsi bor.`);
    } else if (sameTeacher) {
      addReason(`${other.teacher_name || 'O\'qituvchi'} o\'qituvchisi shu kuni ${other.start_time}–${other.end_time} oralig'ida ${other.group_name} guruhida dars beradi.`);
    }
    if (sameRoom) {
      addReason(`${v.room} xonasi shu kuni ${other.start_time}–${other.end_time} oralig'ida band (${other.group_name}).`);
    }
  }
  if (reasons.length) {
    throw Object.assign(new Error(reasons.join(' ') + " Boshqa vaqt, guruh yoki xonani tanlang."), { status: 400 });
  }
}

function createSchedule(data) {
  const v = validateSchedule(data);
  return withTransaction(() => {
    assertNoScheduleConflict(v, null);
    const info = db.prepare(`
      INSERT INTO schedule (group_id, day_of_week, start_time, end_time, subject, room)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(v.groupId, v.day, v.start_time, v.end_time, v.subject, v.room);
    return db.prepare('SELECT * FROM schedule WHERE id = ?').get(Number(info.lastInsertRowid));
  });
}

function updateSchedule(id, data) {
  const v = validateSchedule(data);
  return withTransaction(() => {
    assertNoScheduleConflict(v, Number(id));
    const info = db.prepare(`
      UPDATE schedule SET group_id = ?, day_of_week = ?, start_time = ?, end_time = ?, subject = ?, room = ?
      WHERE id = ?
    `).run(v.groupId, v.day, v.start_time, v.end_time, v.subject, v.room, Number(id));
    return info.changes > 0 ? db.prepare('SELECT * FROM schedule WHERE id = ?').get(Number(id)) : null;
  });
}

function deleteSchedule(id) {
  return db.prepare('DELETE FROM schedule WHERE id = ?').run(Number(id)).changes > 0;
}

// ---------- To'lovlar ----------

function listPayments(role, userId) {
  let sql = `
    SELECT p.*, (s.first_name || ' ' || s.last_name) AS student_name,
           s.student_code, s.group_name,
           MAX(ph.paid_at) AS last_paid_at
    FROM payments p
    JOIN students s ON s.id = p.student_id
    LEFT JOIN payment_history ph ON ph.payment_id = p.id
    WHERE 1 = 1
  `;
  const params = [];
  if (role === 'student') {
    const student = studentRowByUserId(userId);
    if (!student) return [];
    sql += ' AND p.student_id = ?';
    params.push(student.id);
  } else if (role === 'parent') {
    const ids = getParentStudentIds(userId);
    if (!ids.length) return [];
    sql += ` AND p.student_id IN (${ids.map(() => '?').join(',')})`;
    params.push(...ids);
  }
  sql += ' GROUP BY p.id, s.id ORDER BY p.month DESC, p.id DESC';
  const rows = db.prepare(sql).all(...params);
  return rows.map((p) => ({
    ...p,
    debt: Math.max(0, Number(p.amount) - Number(p.paid_amount)),
    history: db.prepare('SELECT * FROM payment_history WHERE payment_id = ? ORDER BY id DESC').all(p.id),
  }));
}

// To'lov summalarini qat'iy tekshirish: faqat butun, manfiy bo'lmagan, chekli son
// (manfiy, NaN, Infinity, kasr, bo'sh va noto'g'ri qiymatlar rad etiladi)
function parsePaymentMoney(value, label, positiveOnly) {
  if (value === undefined || value === null || (typeof value !== 'number' && typeof value !== 'string')) {
    throw Object.assign(new Error(`${label} to'g'ri son bo'lishi kerak (manfiy, NaN va Infinity qabul qilinmaydi).`), { status: 400 });
  }
  const text = String(value).trim();
  if (!/^\d+$/.test(text)) {
    throw Object.assign(new Error(`${label} butun musbat son (so'm) bo'lishi kerak; manfiy, kasr, NaN yoki Infinity kiritib bo'lmaydi.`), { status: 400 });
  }
  const num = Number(text);
  if (!Number.isSafeInteger(num) || num < 0 || (positiveOnly && num === 0)) {
    throw Object.assign(new Error(
      positiveOnly
        ? `${label} 0 dan katta butun son bo'lishi kerak.`
        : `${label} butun musbat son (so'm) bo'lishi kerak; manfiy, kasr, NaN yoki Infinity kiritib bo'lmaydi.`
    ), { status: 400 });
  }
  return num;
}

// Ikki marta bosish / qayta yuborishda to'lov takroran qayd etilmasligi uchun
function findIdempotentPayment(key, scope) {
  if (!key) return null;
  const row = db.prepare('SELECT * FROM payment_idempotency WHERE key = ?').get(key);
  if (!row) return null;
  if (row.scope !== scope) {
    throw Object.assign(new Error("Bu so'rov kaliti boshqa to'lov amali uchun ishlatilgan."), { status: 400 });
  }
  return db.prepare('SELECT * FROM payments WHERE id = ?').get(row.payment_id) || null;
}

function saveIdempotentPayment(key, scope, paymentId) {
  if (!key) return;
  db.prepare('INSERT INTO payment_idempotency (key, scope, payment_id) VALUES (?, ?, ?)')
    .run(key, scope, paymentId);
}

function upsertPayment(data, idempotencyKey) {
  return withTransaction(() => {
    const studentId = Number(data.student_id);
    const monthInput = String(data.month || '').trim();
    const scope = `upsert:${studentId}:${monthInput}`;
    const replayed = findIdempotentPayment(idempotencyKey, scope);
    if (replayed) return { payment: replayed, replayed: true };

    if (!Number.isSafeInteger(studentId) || studentId <= 0) {
      throw Object.assign(new Error("O'quvchi noto'g'ri tanlangan."), { status: 400 });
    }
    const month = checkMonth(data.month, 'Oy');
    const student = db.prepare('SELECT id FROM students WHERE id = ?').get(studentId);
    if (!student) {
      throw Object.assign(new Error("Tanlangan o'quvchi topilmadi."), { status: 400 });
    }
    const amount = parsePaymentMoney(data.amount, 'Oylik miqdori', false);
    // To'lov muddati ixtiyoriy: bo'sh qolishi mumkin, noto'g'ri sana aniq xato qaytaradi
    const dueDate = checkDate(data.due_date, "To'lov muddati", false);

    const existing = db.prepare('SELECT * FROM payments WHERE student_id = ? AND month = ?').get(studentId, month);
    // paid_amount yuborilmasa (undefined) avvalgi to'lov saqlanadi; aniq null/bo'sh/noto'g'ri qiymat rad etiladi
    const paidProvided = data.paid_amount !== undefined;
    const paid = paidProvided
      ? parsePaymentMoney(data.paid_amount, "To'langan summa", false)
      : (existing ? Number(existing.paid_amount) : 0);

    if (existing) {
      const paidBefore = Number(existing.paid_amount);
      // Avvalgi to'lovlar va ularning tarixi hech qachon yo'qotilmaydi
      if (amount < paidBefore) {
        throw Object.assign(new Error(
          `Oylik miqdorni allaqachon to'langan summadan (${paidBefore} so'm) kamaytirib bo'lmaydi.`
        ), { status: 400 });
      }
      if (paid < paidBefore) {
        throw Object.assign(new Error(
          `Oldingi to'lovlar (${paidBefore} so'm) saqlanadi, to'langan summani kamaytirib bo'lmaydi. Qo'shimcha to'lov qo'shish uchun "To'lov qo'shish" tugmasidan foydalaning.`
        ), { status: 400 });
      }
    }
    if (paid > amount) {
      throw Object.assign(new Error(
        `To'langan summa (${paid} so'm) oylik miqdordan (${amount} so'm) oshib ketdi. Oylik miqdorni oshiring yoki to'langan summani kamaytiring.`
      ), { status: 400 });
    }

    if (existing) {
      const paidBefore = Number(existing.paid_amount);
      const delta = paid - paidBefore;
      db.prepare('UPDATE payments SET amount = ?, paid_amount = ?, due_date = ? WHERE id = ?')
        .run(amount, paid, dueDate, existing.id);
      if (delta > 0) {
        db.prepare('INSERT INTO payment_history (payment_id, amount, note) VALUES (?, ?, ?)')
          .run(existing.id, delta, "To'lov yangilandi");
      }
      saveIdempotentPayment(idempotencyKey, scope, existing.id);
      return { payment: db.prepare('SELECT * FROM payments WHERE id = ?').get(existing.id), replayed: false };
    }

    const info = db.prepare(`
      INSERT INTO payments (student_id, month, amount, paid_amount, due_date)
      VALUES (?, ?, ?, ?, ?)
    `).run(studentId, month, amount, paid, dueDate);
    const id = Number(info.lastInsertRowid);
    if (paid > 0) {
      db.prepare('INSERT INTO payment_history (payment_id, amount, note) VALUES (?, ?, ?)')
        .run(id, paid, "Dastlabki to'lov");
    }
    saveIdempotentPayment(idempotencyKey, scope, id);
    return { payment: db.prepare('SELECT * FROM payments WHERE id = ?').get(id), replayed: false };
  });
}

function addPayment(id, amount, note, idempotencyKey) {
  return withTransaction(() => {
    const paymentId = Number(id);
    const scope = `pay:${paymentId}`;
    const replayed = findIdempotentPayment(idempotencyKey, scope);
    if (replayed) return { payment: replayed, replayed: true };

    const n = parsePaymentMoney(amount, "To'lov summasi", true);
    const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);
    if (!payment) return null;
    const debt = Number(payment.amount) - Number(payment.paid_amount);
    if (debt <= 0) {
      throw Object.assign(new Error("Bu oy uchun qarz yo'q, qo'shimcha to'lov kiritib bo'lmaydi."), { status: 400 });
    }
    // Qarzdan ortiq to'lov yashirincha kamaytirilmaydi, aniq xato qaytariladi
    if (n > debt) {
      throw Object.assign(new Error(
        `To'lov summasi (${n} so'm) qarzdorlikdan (${debt} so'm) oshib ketdi. Eng ko'p ${debt} so'm kiritishingiz mumkin.`
      ), { status: 400 });
    }
    db.prepare('UPDATE payments SET paid_amount = paid_amount + ? WHERE id = ?').run(n, paymentId);
    db.prepare('INSERT INTO payment_history (payment_id, amount, note) VALUES (?, ?, ?)')
      .run(paymentId, n, String(note || "To'lov").trim() || "To'lov");
    saveIdempotentPayment(idempotencyKey, scope, paymentId);
    return { payment: db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId), replayed: false };
  });
}

// ---------- Profil, sozlamalar va parol ----------

function getProfile(role, userId) {
  const user = getUserById(userId);
  if (!user) return null;
  if (role === 'teacher') {
    const t = teacherRowByUserId(userId);
    if (!t) return null;
    return {
      role, id: user.id, username: user.username, full_name: `${t.first_name} ${t.last_name}`.trim(),
      first_name: t.first_name, last_name: t.last_name, phone: t.phone,
      teacher_code: t.teacher_code, salary: t.salary, status: t.status, created_at: user.created_at,
    };
  }
  if (role === 'student') {
    const s = studentRowByUserId(userId);
    if (!s) return null;
    return {
      role, id: user.id, username: user.username, full_name: `${s.first_name} ${s.last_name}`.trim(),
      first_name: s.first_name, last_name: s.last_name, student_code: s.student_code,
      group_name: s.group_name, teacher_name: s.teacher_name, created_at: user.created_at,
    };
  }
  if (role === 'parent') {
    const p = parentRowByUserId(userId);
    if (!p) return null;
    return {
      role, id: user.id, username: user.username, full_name: `${p.first_name} ${p.last_name}`.trim(),
      first_name: p.first_name, last_name: p.last_name, phone: p.phone, created_at: user.created_at,
      children: getParentChildren(userId),
    };
  }
  return {
    role: 'admin', id: user.id, username: user.username, full_name: user.full_name,
    created_at: user.created_at,
  };
}

function updateProfile(role, userId, data) {
  return withTransaction(() => {
    if (role === 'teacher') {
      const t = teacherRowByUserId(userId);
      if (!t) return null;
      const fullName = `${data.first_name} ${data.last_name}`.trim();
      updateUserName(userId, fullName, t.teacher_code);
      db.prepare('UPDATE teachers SET first_name = ?, last_name = ?, phone = ? WHERE id = ?')
        .run(data.first_name, data.last_name, data.phone || '', t.id);
    } else if (role === 'student') {
      const s = studentRowByUserId(userId);
      if (!s) return null;
      updateUserName(userId, `${data.first_name} ${data.last_name}`.trim(), s.student_code);
      db.prepare('UPDATE students SET first_name = ?, last_name = ? WHERE id = ?')
        .run(data.first_name, data.last_name, s.id);
    } else if (role === 'parent') {
      const p = parentRowByUserId(userId);
      if (!p) return null;
      updateUserName(userId, `${data.first_name} ${data.last_name}`.trim(), getCurrentUsername(userId));
      db.prepare('UPDATE parents SET first_name = ?, last_name = ?, phone = ? WHERE id = ?')
        .run(data.first_name, data.last_name, data.phone || '', p.id);
    } else {
      const user = getUserById(userId);
      if (!user) return null;
      updateUserName(userId, (data.full_name || '').trim(), data.username || user.username);
    }
    return getProfile(role, userId);
  });
}

function getCurrentUsername(userId) {
  const row = db.prepare('SELECT username FROM users WHERE id = ?').get(userId);
  return row ? row.username : '';
}

function getSettings(userId) {
  const row = db.prepare('SELECT theme, notifications FROM settings WHERE user_id = ?').get(userId);
  return {
    theme: row && row.theme === 'light' ? 'light' : 'dark',
    notifications: row ? Number(row.notifications) === 1 : true,
  };
}

function saveSettings(userId, data) {
  const theme = data.theme === 'light' ? 'light' : 'dark';
  const notifications = data.notifications ? 1 : 0;
  db.prepare(`
    INSERT INTO settings (user_id, theme, notifications, updated_at)
    VALUES (?, ?, ?, datetime('now'))
    ON CONFLICT(user_id) DO UPDATE SET
      theme = excluded.theme,
      notifications = excluded.notifications,
      updated_at = datetime('now')
  `).run(userId, theme, notifications);
  return getSettings(userId);
}

function changePassword(userId, currentPassword, newPassword) {
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId);
  if (!row || !bcrypt.compareSync(String(currentPassword || ''), row.password_hash)) {
    return false;
  }
  updateUserPassword(userId, newPassword);
  return true;
}

module.exports = {
  initExtendedDb,
  teacherRowByUserId,
  parentRowByUserId,
  studentRowByUserId,
  getTeacherStudentIds,
  canTeacherAccessStudent,
  getParentStudentIds,
  canParentAccessStudent,
  accessibleGroupIds,
  getStudentName,
  getStudentSummary,
  attendancePercent,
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
};
