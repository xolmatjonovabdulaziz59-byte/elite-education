// ELITE EDUCATION — yangi funksiyalar ma'lumotlar qatlami:
// uyga vazifalar, testlar, bildirishnomalar, xabarlar, reyting va yutuqlar
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { db } = require('./db');
const SSE = require('./sse-hub');
const { checkDate, today } = require('./date-utils');
const { validUploadFormat } = require('./upload-format');

let txDepth = 0;
function tx(fn) {
  if (txDepth > 0) return fn(); // ichma-ich tranzaksiya boshlamaymiz
  txDepth++;
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    txDepth--;
  }
}
const {
  accessibleGroupIds,
  getTeacherStudentIds,
  getParentStudentIds,
  attendancePercent,
} = require('./db-extended');

const UPLOAD_DIR = path.resolve(process.env.ELITE_UPLOAD_DIR || path.join(__dirname, 'data', 'uploads'));
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB
const ALLOWED_EXT = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.txt', '.doc', '.docx', '.xls', '.xlsx', '.csv', '.zip']);
const MIME_BY_EXT = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.txt': 'text/plain; charset=utf-8',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.csv': 'text/csv; charset=utf-8',
  '.zip': 'application/zip',
};

function initFeaturesDb() {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  db.exec(`
    CREATE TABLE IF NOT EXISTS uploads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_user_id INTEGER NOT NULL,
      context_type TEXT NOT NULL CHECK (context_type IN ('homework_task', 'homework_submission')),
      context_id INTEGER NOT NULL DEFAULT 0,
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL UNIQUE,
      mime_type TEXT NOT NULL,
      size INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS upload_contents (
      upload_id INTEGER PRIMARY KEY REFERENCES uploads(id) ON DELETE CASCADE,
      content BLOB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS homework (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL,
      group_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      due_date TEXT NOT NULL,
      file_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (teacher_id) REFERENCES teachers(id) ON DELETE CASCADE,
      FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE,
      FOREIGN KEY (file_id) REFERENCES uploads(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS homework_submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      homework_id INTEGER NOT NULL,
      student_id INTEGER NOT NULL,
      answer_text TEXT NOT NULL DEFAULT '',
      file_id INTEGER,
      submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
      grade INTEGER CHECK (grade IS NULL OR (grade BETWEEN 1 AND 5)),
      comment TEXT NOT NULL DEFAULT '',
      reviewed_at TEXT,
      reviewed_by INTEGER,
      UNIQUE(homework_id, student_id),
      FOREIGN KEY (homework_id) REFERENCES homework(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
      FOREIGN KEY (file_id) REFERENCES uploads(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS tests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL,
      group_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      time_limit_min INTEGER NOT NULL CHECK (time_limit_min BETWEEN 1 AND 180),
      max_score INTEGER NOT NULL CHECK (max_score >= 1),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (teacher_id) REFERENCES teachers(id) ON DELETE CASCADE,
      FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS test_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      test_id INTEGER NOT NULL,
      question TEXT NOT NULL,
      options TEXT NOT NULL,
      correct_index INTEGER NOT NULL,
      points INTEGER NOT NULL CHECK (points >= 1),
      FOREIGN KEY (test_id) REFERENCES tests(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS test_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      test_id INTEGER NOT NULL,
      student_id INTEGER NOT NULL,
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      finished_at TEXT,
      score INTEGER NOT NULL DEFAULT 0,
      max_score INTEGER NOT NULL DEFAULT 0,
      answers TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed', 'expired')),
      UNIQUE(test_id, student_id),
      FOREIGN KEY (test_id) REFERENCES tests(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      actor_user_id INTEGER,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      link TEXT NOT NULL DEFAULT '',
      message_id INTEGER,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read, id DESC);

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL,
      parent_id INTEGER NOT NULL,
      sender_user_id INTEGER NOT NULL,
      body TEXT NOT NULL,
      idempotency_key TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (teacher_id) REFERENCES teachers(id) ON DELETE CASCADE,
      FOREIGN KEY (parent_id) REFERENCES parents(id) ON DELETE CASCADE,
      FOREIGN KEY (sender_user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_messages_pair ON messages(teacher_id, parent_id, id);
  `);

  // Mavjud bazalarga xavfsiz migratsiya (eski yozuvlar va ID lar saqlanadi)
  const notifCols = db.prepare('PRAGMA table_info(notifications)').all().map((c) => c.name);
  if (!notifCols.includes('message_id')) db.exec('ALTER TABLE notifications ADD COLUMN message_id INTEGER');
  const msgCols = db.prepare('PRAGMA table_info(messages)').all().map((c) => c.name);
  if (!msgCols.includes('idempotency_key')) db.exec('ALTER TABLE messages ADD COLUMN idempotency_key TEXT');
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_notifications_message ON notifications(user_id, message_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_idem ON messages(sender_user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
  `);
}

// ---------- Ruxsat yordamchilari ----------
function teacherRowByUserId(userId) {
  return db.prepare('SELECT * FROM teachers WHERE user_id = ?').get(userId);
}
function studentRowByUserId(userId) {
  return db.prepare('SELECT * FROM students WHERE user_id = ?').get(userId);
}
function parentRowByUserId(userId) {
  return db.prepare('SELECT * FROM parents WHERE user_id = ?').get(userId);
}

function accessibleGroupIdsForUser(role, userId) {
  if (role === 'admin') {
    return db.prepare('SELECT id FROM groups').all().map((r) => Number(r.id));
  }
  if (role === 'teacher') return accessibleGroupIds('teacher', userId);
  if (role === 'student') {
    const s = studentRowByUserId(userId);
    if (!s) return [];
    return db.prepare(`
      SELECT DISTINCT g.id FROM groups g
      LEFT JOIN group_students gs ON gs.group_id = g.id
      WHERE gs.student_id = ? OR g.name = ?
    `).all(s.id, s.group_name || '').map((r) => Number(r.id));
  }
  if (role === 'parent') {
    const ids = getParentStudentIds(userId);
    if (!ids.length) return [];
    return db.prepare(`
      SELECT DISTINCT g.id FROM groups g
      JOIN group_students gs ON gs.group_id = g.id
      WHERE gs.student_id IN (${ids.map(() => '?').join(',')})
    `).all(...ids).map((r) => Number(r.id));
  }
  return [];
}

function groupStudentIds(groupId) {
  const rows = db.prepare(`
    SELECT DISTINCT s.id FROM students s
    LEFT JOIN group_students gs ON gs.student_id = s.id
    WHERE gs.group_id = ? OR s.group_name = (SELECT name FROM groups WHERE id = ?)
  `).all(groupId, groupId);
  return rows.map((r) => Number(r.id));
}

function studentUserIds(studentIds) {
  if (!studentIds.length) return [];
  return db.prepare(`SELECT user_id FROM students WHERE id IN (${studentIds.map(() => '?').join(',')}) AND user_id IS NOT NULL`)
    .all(...studentIds).map((r) => Number(r.user_id));
}

function parentUserIdsForStudents(studentIds) {
  if (!studentIds.length) return [];
  return db.prepare(`
    SELECT DISTINCT p.user_id FROM parents p
    JOIN parent_students ps ON ps.parent_id = p.id
    WHERE ps.student_id IN (${studentIds.map(() => '?').join(',')}) AND p.user_id IS NOT NULL
  `).all(...studentIds).map((r) => Number(r.user_id));
}

function teacherUserIdsForStudents(studentIds) {
  if (!studentIds.length) return [];
  return db.prepare(`
    SELECT DISTINCT t.user_id FROM teachers t
    JOIN students s ON s.teacher_id = t.id
    WHERE s.id IN (${studentIds.map(() => '?').join(',')}) AND t.user_id IS NOT NULL
  `).all(...studentIds).map((r) => Number(r.user_id));
}

// ---------- Bildirishnomalar ----------
function notifyUsers(userIds, type, title, body, link, meta) {
  const unique = [...new Set((userIds || []).map(Number).filter((id) => Number.isInteger(id) && id > 0))];
  if (!unique.length) return 0;
  const delivered = [];
  const cleanTitle = String(title).slice(0, 160);
  const cleanBody = String(body || '').slice(0, 500);
  const cleanLink = String(link || '');
  const messageId = meta && meta.message_id ? Number(meta.message_id) : null;
  tx(() => {
    for (const uid of unique) {
      const setting = db.prepare('SELECT notifications FROM settings WHERE user_id = ?').get(uid);
      if (setting && Number(setting.notifications) === 0) continue;
      db.prepare(`INSERT INTO notifications (user_id, type, title, body, link, message_id) VALUES (?, ?, ?, ?, ?, ?)`)
        .run(uid, type, cleanTitle, cleanBody, cleanLink, messageId);
      delivered.push(uid);
    }
  });
  if (delivered.length) {
    const payload = { type, title: cleanTitle, body: cleanBody, link: cleanLink };
    if (messageId) payload.message_id = messageId;
    SSE.publishToUsers(delivered, 'notification', payload);
  }
  return delivered.length;
}

function notifyStudentsAndParents(studentIds, type, title, body, link) {
  return notifyUsers([...studentUserIds(studentIds), ...parentUserIdsForStudents(studentIds)], type, title, body, link);
}

function notifyGroupMembers(groupId, type, title, body, link) {
  return notifyStudentsAndParents(groupStudentIds(groupId), type, title, body, link);
}

function listNotifications(userId, limit) {
  const rows = db.prepare(`
    SELECT n.*, u.full_name AS actor_name FROM notifications n
    LEFT JOIN users u ON u.id = n.actor_user_id
    WHERE n.user_id = ? ORDER BY n.id DESC LIMIT ?
  `).all(userId, Math.min(Math.max(Number(limit) || 50, 1), 100));
  const unread = db.prepare('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND is_read = 0').get(userId);
  return { notifications: rows, unread: Number(unread.c || 0) };
}

function markNotificationRead(userId, id) {
  return db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND id = ?').run(userId, id).changes > 0;
}
function markAllNotificationsRead(userId) {
  return db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(userId).changes;
}

// Mavjud amallarga bildirishnoma ulash (xatolik asosiy amalni buzmaydi)
function safeNotify(fn) {
  try { return fn(); } catch (e) { console.error('[notify]', e.message); return 0; }
}
function onGradeCreated(row, actorUserId) {
  return safeNotify(() => notifyStudentsAndParents([row.student_id], 'grade',
    'Yangi baho qo\'yildi',
    `${row.subject}: ${row.grade} ball${row.comment ? ' — ' + row.comment : ''}`,
    '/student/grades'));
}
function onAttendanceUpserted(row) {
  return safeNotify(() => notifyStudentsAndParents([row.student_id], 'attendance',
    'Davomat yangilandi',
    `${row.date}: ${row.status}`,
    '/student/attendance'));
}
function onScheduleChanged(action, lesson, subject) {
  const verb = action === 'delete' ? 'Dars jadvalidan olib tashlandi' : action === 'update' ? 'Dars jadvali o\'zgartirildi' : 'Yangi dars qo\'shildi';
  return safeNotify(() => notifyGroupMembers(lesson.group_id, 'schedule', verb,
    `${DAYS_LABEL[Number(lesson.day_of_week)] || ''} ${lesson.start_time}–${lesson.end_time}: ${subject || lesson.subject || ''}`,
    '/student/schedule'));
}
const DAYS_LABEL = ["Yakshanba", "Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba"];
function onPaymentChanged(payment, isDebt) {
  if (!isDebt) return 0;
  return safeNotify(() => notifyStudentsAndParents([payment.student_id], 'payment',
    'Qarzdorlik haqida eslatma',
    `${payment.month} oyi uchun qarzdorlik: ${Number(payment.amount || 0) - Number(payment.paid_amount || 0)} so'm`,
    '/student/payments'));
}

// ---------- Fayl yuklash va himoyalangan olish ----------
function saveUploadedFile(file, contextType, contextId, ownerUserId) {
  if (!file || typeof file.data_base64 !== 'string' || !String(file.filename || '').trim()) {
    throw Object.assign(new Error('Fayl va fayl nomi kerak.'), { status: 400 });
  }
  const original = path.basename(String(file.filename)).replace(/[^\w.\-\u0400-\u04FF ()]/g, '_').slice(0, 120);
  const ext = path.extname(original).toLowerCase();
  if (!ALLOWED_EXT.has(ext)) {
    throw Object.assign(new Error('Fayl formati ruxsat etilmagan. Ruxsat etilganlar: ' + [...ALLOWED_EXT].join(', ')), { status: 400 });
  }
  const raw = String(file.data_base64).replace(/^data:[^,]*;base64,/, '');
  if (raw.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) {
    throw Object.assign(new Error('Fayl ma\'lumoti noto\'g\'ri.'), { status: 400 });
  }
  const buf = Buffer.from(raw, 'base64');
  if (!buf.length || buf.length > MAX_FILE_SIZE) {
    throw Object.assign(new Error('Fayl hajmi 0 dan katta va 5 MB dan kichik bo\'lsin.'), { status: 400 });
  }
  if (buf.toString('base64') !== raw || !validUploadFormat(buf, ext)) {
    throw Object.assign(new Error("Faylning haqiqiy formati nomidagi kengaytmaga mos emas yoki fayl buzilgan."), { status: 400 });
  }
  const stored = crypto.randomBytes(18).toString('hex') + ext;
  return tx(() => {
    const info = db.prepare(`
      INSERT INTO uploads (owner_user_id, context_type, context_id, original_name, stored_name, mime_type, size)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(ownerUserId, contextType, contextId || 0, original, stored, MIME_BY_EXT[ext], buf.length);
    const id = Number(info.lastInsertRowid);
    db.prepare('INSERT INTO upload_contents (upload_id, content) VALUES (?, ?)').run(id,buf);
    return db.prepare('SELECT * FROM uploads WHERE id = ?').get(id);
  });
}

function canAccessUpload(file, user) {
  if (!file) return false;
  if (user.role === 'admin' || Number(file.owner_user_id) === Number(user.id)) return true;
  if (file.context_type === 'homework_task') {
    const hw = db.prepare('SELECT * FROM homework WHERE id = ?').get(file.context_id);
    if (!hw) return false;
    const groups = accessibleGroupIdsForUser(user.role, user.id);
    return groups.includes(Number(hw.group_id));
  }
  if (file.context_type === 'homework_submission') {
    const sub = db.prepare(`
      SELECT hs.*, h.group_id, h.teacher_id FROM homework_submissions hs
      JOIN homework h ON h.id = hs.homework_id WHERE hs.id = ?
    `).get(file.context_id);
    if (!sub) return false;
    if (user.role === 'teacher') {
      const t = teacherRowByUserId(user.id);
      return t && (Number(t.id) === Number(sub.teacher_id) || getTeacherStudentIds(user.id).includes(Number(sub.student_id)));
    }
    if (user.role === 'student') {
      const s = studentRowByUserId(user.id);
      return s && Number(s.id) === Number(sub.student_id);
    }
    if (user.role === 'parent') return getParentStudentIds(user.id).includes(Number(sub.student_id));
  }
  return false;
}

function getUploadForUser(fileId, user) {
  const file = db.prepare('SELECT * FROM uploads WHERE id = ?').get(Number(fileId));
  if (!canAccessUpload(file, user)) return null;
  const content = db.prepare('SELECT content FROM upload_contents WHERE upload_id = ?').get(file.id);
  if (content) return {file,buffer:Buffer.from(content.content)};
  const fullPath = path.join(UPLOAD_DIR, path.basename(file.stored_name));
  if (!fs.existsSync(fullPath)) return null;
  return { file, fullPath };
}

// ---------- Uyga vazifalar ----------
const HW_STATUS = { new: 'Yangi', submitted: 'Topshirilgan', reviewed: 'Tekshirilgan', overdue: "Muddati o'tgan" };

function homeworkStatus(submission, dueDate) {
  if (submission) {
    return submission.grade !== null && submission.grade !== undefined ? HW_STATUS.reviewed : HW_STATUS.submitted;
  }
  if (dueDate && String(dueDate).slice(0, 10) < today()) return HW_STATUS.overdue;
  return HW_STATUS.new;
}

function teacherCanUseGroup(teacherUserId, groupId) {
  const t = teacherRowByUserId(teacherUserId);
  if (!t) return false;
  return accessibleGroupIds('teacher', teacherUserId).includes(Number(groupId));
}

function createHomework(data, teacherUserId) {
  const t = teacherRowByUserId(teacherUserId);
  if (!t) throw Object.assign(new Error("O'qituvchi profili topilmadi."), { status: 403 });
  const groupId = Number(data.group_id);
  if (!teacherCanUseGroup(teacherUserId, groupId)) {
    throw Object.assign(new Error('Bu guruh sizga biriktirilmagan.'), { status: 403 });
  }
  const title = String(data.title || '').trim();
  const due = checkDate(data.due_date, 'Topshirish muddati', true);
  if (!title) {
    throw Object.assign(new Error('Vazifa nomini kiriting.'), { status: 400 });
  }
  return tx(() => {
    const info = db.prepare(`
      INSERT INTO homework (teacher_id, group_id, title, description, due_date)
      VALUES (?, ?, ?, ?, ?)
    `).run(t.id, groupId, title.slice(0, 160), String(data.description || '').trim().slice(0, 3000), due);
    const id = Number(info.lastInsertRowid);
    let fileId = null;
    if (data.file) {
      const file = saveUploadedFile(data.file, 'homework_task', id, teacherUserId);
      fileId = file.id;
      db.prepare('UPDATE homework SET file_id = ? WHERE id = ?').run(fileId, id);
    }
    return db.prepare('SELECT * FROM homework WHERE id = ?').get(id);
  });
}

function listHomework(role, userId, groupId) {
  const groups = accessibleGroupIdsForUser(role, userId);
  if (!groups.length) return [];
  let sql = `
    SELECT h.*, g.name AS group_name,
      (t.first_name || ' ' || t.last_name) AS teacher_name,
      f.original_name AS file_name
    FROM homework h
    JOIN groups g ON g.id = h.group_id
    JOIN teachers t ON t.id = h.teacher_id
    LEFT JOIN uploads f ON f.id = h.file_id
    WHERE h.group_id IN (${groups.map(() => '?').join(',')})
  `;
  const params = [...groups];
  if (groupId) { sql += ' AND h.group_id = ?'; params.push(Number(groupId)); }
  sql += ' ORDER BY h.due_date ASC, h.id DESC';
  return db.prepare(sql).all(...params);
}

function homeworkForStudent(homeworkId, studentId) {
  return db.prepare(`
    SELECT hs.*, f.original_name AS file_name FROM homework_submissions hs
    LEFT JOIN uploads f ON f.id = hs.file_id
    WHERE hs.homework_id = ? AND hs.student_id = ?
  `).get(homeworkId, studentId);
}

function submitHomework(homeworkId, studentUserId, data) {
  const s = studentRowByUserId(studentUserId);
  if (!s) throw Object.assign(new Error("O'quvchi profili topilmadi."), { status: 403 });
  const hw = db.prepare('SELECT * FROM homework WHERE id = ?').get(Number(homeworkId));
  if (!hw) throw Object.assign(new Error('Vazifa topilmadi.'), { status: 404 });
  if (!accessibleGroupIdsForUser('student', studentUserId).includes(Number(hw.group_id))) {
    throw Object.assign(new Error('Bu vazifa sizning guruhishingizga tegishli emas.'), { status: 403 });
  }
  const answerText = String(data.answer_text || '').trim().slice(0, 5000);
  if (!answerText && !data.file) {
    throw Object.assign(new Error('Javob yozing yoki fayl yuklang.'), { status: 400 });
  }
  return tx(() => {
    const existing = homeworkForStudent(hw.id, s.id);
    if (existing && existing.grade !== null && existing.grade !== undefined) {
      throw Object.assign(new Error("Tekshirilgan vazifani qayta topshirib bo'lmaydi."), { status: 400 });
    }
    let fileId = existing && existing.file_id ? existing.file_id : null;
    if (data.file) {
      const file = saveUploadedFile(data.file, 'homework_submission', existing ? existing.id : 0, studentUserId);
      fileId = file.id;
    }
    let subId;
    if (existing) {
      if (existing.grade !== null && existing.grade !== undefined) {
        throw Object.assign(new Error('Tekshirilgan vazifani qayta topshirib bo\'lmaydi.'), { status: 400 });
      }
      subId = existing.id;
      db.prepare('UPDATE homework_submissions SET answer_text = ?, file_id = ?, submitted_at = datetime(\'now\') WHERE id = ?')
        .run(answerText, fileId, subId);
    } else {
      const info = db.prepare(`
        INSERT INTO homework_submissions (homework_id, student_id, answer_text, file_id)
        VALUES (?, ?, ?, NULL)
      `).run(hw.id, s.id, answerText);
      subId = Number(info.lastInsertRowid);
    }
    if (data.file) {
      db.prepare('UPDATE homework_submissions SET file_id = ? WHERE id = ?').run(fileId, subId);
      db.prepare('UPDATE uploads SET context_id = ? WHERE id = ?').run(subId, fileId);
    }
    const sub = homeworkForStudent(hw.id, s.id);
    notifyUsers([hw.teacher_id ? db.prepare('SELECT user_id FROM teachers WHERE id = ?').get(hw.teacher_id)?.user_id : null],
      'homework', 'Vazifa topshirildi', `${s.first_name} ${s.last_name}: ${hw.title}`, '/teacher/homework');
    return sub;
  });
}

function reviewHomework(submissionId, teacherUserId, data) {
  const t = teacherRowByUserId(teacherUserId);
  if (!t) throw Object.assign(new Error("O'qituvchi profili topilmadi."), { status: 403 });
  const sub = db.prepare(`
    SELECT hs.*, h.teacher_id AS hw_teacher_id, h.title AS hw_title,
      s.first_name, s.last_name FROM homework_submissions hs
    JOIN homework h ON h.id = hs.homework_id
    JOIN students s ON s.id = hs.student_id
    WHERE hs.id = ?
  `).get(Number(submissionId));
  if (!sub) throw Object.assign(new Error('Topshiriq topilmadi.'), { status: 404 });
  const myStudents = getTeacherStudentIds(teacherUserId);
  if (Number(t.id) !== Number(sub.hw_teacher_id) && !myStudents.includes(Number(sub.student_id))) {
    throw Object.assign(new Error('Bu topshiriq sizga tegishli emas.'), { status: 403 });
  }
  const grade = Number(data.grade);
  if (!Number.isInteger(grade) || grade < 1 || grade > 5) {
    throw Object.assign(new Error('Baho 1 dan 5 gacha bo\'lsin.'), { status: 400 });
  }
  db.prepare(`
    UPDATE homework_submissions SET grade = ?, comment = ?, reviewed_at = datetime('now'), reviewed_by = ?
    WHERE id = ?
  `).run(grade, String(data.comment || '').trim().slice(0, 1000), t.id, sub.id);
  notifyStudentsAndParents([sub.student_id], 'homework', 'Vazifa tekshirildi',
    `${sub.hw_title}: ${grade} ball${data.comment ? ' — ' + String(data.comment).slice(0, 200) : ''}`, '/student/homework');
  return db.prepare('SELECT * FROM homework_submissions WHERE id = ?').get(sub.id);
}

function listHomeworkSubmissions(homeworkId, role, userId) {
  const hw = db.prepare('SELECT * FROM homework WHERE id = ?').get(Number(homeworkId));
  if (!hw) return [];
  const groups = accessibleGroupIdsForUser(role, userId);
  if (!groups.includes(Number(hw.group_id))) {
    throw Object.assign(new Error('Bu vazifaga ruxsat yo\'q.'), { status: 403 });
  }
  return db.prepare(`
    SELECT hs.*, (s.first_name || ' ' || s.last_name) AS student_name, s.student_code,
      f.original_name AS file_name
    FROM homework_submissions hs
    JOIN students s ON s.id = hs.student_id
    LEFT JOIN uploads f ON f.id = hs.file_id
    WHERE hs.homework_id = ? ORDER BY hs.submitted_at DESC
  `).all(hw.id);
}

function homeworkView(role, userId, groupId) {
  const list = listHomework(role, userId, groupId);
  if (role === 'teacher' || role === 'admin') {
    return list.map((h) => {
      const subs = listHomeworkSubmissions(h.id, role, userId);
      const total = groupStudentIds(h.group_id).length;
      return Object.assign({}, h, {
        submissions: subs,
        stats: {
          total,
          submitted: subs.filter((s) => s.grade === null || s.grade === undefined).length,
          reviewed: subs.filter((s) => s.grade !== null && s.grade !== undefined).length,
          pending: total - subs.length,
        },
      });
    });
  }
  const studentIds = role === 'student'
    ? (studentRowByUserId(userId) ? [studentRowByUserId(userId).id] : [])
    : getParentStudentIds(userId);
  return list.map((h) => {
    const targetIds = role === 'student' ? studentIds : studentIds.filter((sid) => groupStudentIds(h.group_id).includes(sid));
    const items = targetIds.map((sid) => {
      const sub = homeworkForStudent(h.id, sid);
      const s = db.prepare('SELECT first_name, last_name FROM students WHERE id = ?').get(sid);
      return {
        student_id: sid,
        student_name: s ? `${s.first_name} ${s.last_name}`.trim() : '',
        submission: sub || null,
        status: homeworkStatus(sub, h.due_date),
      };
    });
    return Object.assign({}, h, { items });
  });
}

// ---------- Testlar va imtihonlar ----------
function parseInteger(value) {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? value : null;
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    const n = Number(value);
    return Number.isSafeInteger(n) ? n : null;
  }
  return null;
}
function parseTestQuestions(questions) {
  if (!Array.isArray(questions) || !questions.length || questions.length > 200) {
    throw Object.assign(new Error('1–200 ta savol kiriting.'), { status: 400 });
  }
  return questions.map((q, i) => {
    const invalid = () => Object.assign(new Error((i + 1) + "-savol ma'lumotlari noto'g'ri: matn, 2–6 ta bo'sh bo'lmagan variant, to'g'ri javob va musbat butun ball kiriting."), { status: 400 });
    if (!q || typeof q !== 'object' || Array.isArray(q) || typeof q.question !== 'string' || !Array.isArray(q.options)) throw invalid();
    const text = q.question.trim();
    if (q.options.some(o => typeof o !== 'string' || !o.trim())) throw invalid();
    const options = q.options.map(o=>o.trim());
    const correct = parseInteger(q.correct_index);
    const points = q.points === undefined ? 1 : parseInteger(q.points);
    if (!text || text.length > 1000 || options.length < 2 || options.length > 6 || options.some(o=>o.length>300) ||
        correct === null || correct < 0 || correct >= options.length || points === null || points < 1 || points > 1000000) throw invalid();
    return { question:text, options, correct_index:correct, points };
  });
}

function createTest(data, teacherUserId) {
  const t = teacherRowByUserId(teacherUserId);
  if (!t) throw Object.assign(new Error("O'qituvchi profili topilmadi."), { status: 403 });
  const groupId = Number(data.group_id);
  if (!teacherCanUseGroup(teacherUserId, groupId)) {
    throw Object.assign(new Error('Bu guruh sizga biriktirilmagan.'), { status: 403 });
  }
  const title = String(data.title || '').trim();
  const timeLimit = parseInteger(data.time_limit_min);
  const qs = parseTestQuestions(data.questions);
  const maxScore = qs.reduce((sum,q)=>sum+q.points,0);
  if (data.max_score !== undefined && parseInteger(data.max_score) !== maxScore) {
    throw Object.assign(new Error("Maksimal ball savollar ballari yig'indisiga teng bo'lishi kerak (" + maxScore + ")."), {status:400});
  }
  if (!title || !Number.isInteger(timeLimit) || timeLimit < 1 || timeLimit > 180 || !Number.isInteger(maxScore) || maxScore < 1) {
    throw Object.assign(new Error('Test nomi, vaqt chegarasi (1–180 daqiqa) va maksimal ballni to\'g\'ri kiriting.'), { status: 400 });
  }
  const testId = tx(() => {
    const info = db.prepare(`
      INSERT INTO tests (teacher_id, group_id, title, description, time_limit_min, max_score)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(t.id, groupId, title.slice(0, 160), String(data.description || '').trim().slice(0, 1000), timeLimit, maxScore);
    const id = Number(info.lastInsertRowid);
    for (const q of qs) {
      db.prepare('INSERT INTO test_questions (test_id, question, options, correct_index, points) VALUES (?, ?, ?, ?, ?)')
        .run(id, q.question, JSON.stringify(q.options), q.correct_index, q.points);
    }
    return id;
  });
  return db.prepare('SELECT * FROM tests WHERE id = ?').get(testId);
}

function listTests(role, userId) {
  const groups = accessibleGroupIdsForUser(role, userId);
  if (!groups.length) return [];
  return db.prepare(`
    SELECT t.*, g.name AS group_name, (te.first_name || ' ' || te.last_name) AS teacher_name,
      (SELECT COUNT(*) FROM test_questions q WHERE q.test_id = t.id) AS question_count,
      (SELECT COUNT(*) FROM test_attempts a WHERE a.test_id = t.id AND a.status != 'in_progress') AS attempts_count
    FROM tests t
    JOIN groups g ON g.id = t.group_id
    JOIN teachers te ON te.id = t.teacher_id
    WHERE t.group_id IN (${groups.map(() => '?').join(',')})
    ORDER BY t.id DESC
  `).all(...groups);
}

function testQuestions(testId, includeAnswers) {
  const rows = db.prepare('SELECT * FROM test_questions WHERE test_id = ? ORDER BY id').all(testId);
  return rows.map((q) => {
    const out = { id: q.id, question: q.question, options: JSON.parse(q.options), points: q.points };
    if (includeAnswers) out.correct_index = q.correct_index;
    return out;
  });
}

function getTestDetail(testId, role, userId) {
  const test = db.prepare(`
    SELECT t.*, g.name AS group_name, (te.first_name || ' ' || te.last_name) AS teacher_name
    FROM tests t JOIN groups g ON g.id = t.group_id JOIN teachers te ON te.id = t.teacher_id
    WHERE t.id = ?
  `).get(Number(testId));
  if (!test) throw Object.assign(new Error('Test topilmadi.'), { status: 404 });
  const groups = accessibleGroupIdsForUser(role, userId);
  if (!groups.includes(Number(test.group_id))) {
    throw Object.assign(new Error('Bu testga ruxsat yo\'q.'), { status: 403 });
  }
  let includeAnswers = role === 'teacher' || role === 'admin';
  let attempt = null;
  if (role === 'student') {
    const s = studentRowByUserId(userId);
    attempt = s ? db.prepare('SELECT * FROM test_attempts WHERE test_id = ? AND student_id = ?').get(test.id, s.id) : null;
  }
  if (attempt && attempt.status !== 'in_progress') includeAnswers = true; // faqat tugagandan keyin
  const questions = testQuestions(test.id, includeAnswers);
  const out = Object.assign({}, test, {
    questions,
    include_answers: includeAnswers,
    attempt: attempt ? Object.assign({}, attempt, { answers: JSON.parse(attempt.answers || '{}') }) : null,
  });
  if (role === 'teacher' || role === 'admin') {
    out.attempts = db.prepare(`
      SELECT a.*, (s.first_name || ' ' || s.last_name) AS student_name, s.student_code
      FROM test_attempts a JOIN students s ON s.id = a.student_id
      WHERE a.test_id = ? AND a.status != 'in_progress' ORDER BY a.score DESC, a.finished_at DESC
    `).all(test.id);
  }
  return out;
}

function remainingTestMs(test, attempt) {
  const start = Date.parse(attempt.started_at.replace(' ', 'T') + 'Z');
  return Number.isFinite(start) ? Math.max(0, start + Number(test.time_limit_min)*60000 - Date.now()) : 0;
}
function startTest(testId, studentUserId) {
  const s = studentRowByUserId(studentUserId);
  if (!s) throw Object.assign(new Error("O'quvchi profili topilmadi."), { status: 403 });
  const test = db.prepare('SELECT * FROM tests WHERE id = ?').get(Number(testId));
  if (!test) throw Object.assign(new Error('Test topilmadi.'), { status: 404 });
  if (!accessibleGroupIdsForUser('student', studentUserId).includes(Number(test.group_id))) {
    throw Object.assign(new Error('Bu test sizning guruhishingizga tegishli emas.'), { status: 403 });
  }
  const existing = db.prepare('SELECT * FROM test_attempts WHERE test_id = ? AND student_id = ?').get(test.id, s.id);
  if (existing) {
    if (existing.status === 'in_progress') return { attempt: existing, questions: testQuestions(test.id, false), remaining_ms: remainingTestMs(test, existing), resumed: true };
    throw Object.assign(new Error('Bu testni allaqachon tugatgansiz.'), { status: 409 });
  }
  db.prepare('INSERT INTO test_attempts (test_id, student_id, max_score) VALUES (?, ?, ?)')
    .run(test.id, s.id, test.max_score);
  const attempt = db.prepare('SELECT * FROM test_attempts WHERE test_id = ? AND student_id = ?').get(test.id, s.id);
  return { attempt, questions: testQuestions(test.id, false), remaining_ms: remainingTestMs(test, attempt), resumed: false };
}

function submitTest(attemptId, studentUserId, answers) {
  const s = studentRowByUserId(studentUserId);
  if (!s) throw Object.assign(new Error("O'quvchi profili topilmadi."), { status: 403 });
  const attempt = db.prepare('SELECT * FROM test_attempts WHERE id = ?').get(Number(attemptId));
  if (!attempt || Number(attempt.student_id) !== Number(s.id)) {
    throw Object.assign(new Error('Urinish topilmadi.'), { status: 403 });
  }
  if (attempt.status !== 'in_progress') {
    throw Object.assign(new Error('Bu test allaqachon tugatilgan.'), { status: 409 });
  }
  const test = db.prepare('SELECT * FROM tests WHERE id = ?').get(attempt.test_id);
  const qs = testQuestions(test.id, true);
  const safeAnswers = {};
  if (answers != null && (typeof answers !== 'object' || Array.isArray(answers))) {
    throw Object.assign(new Error("Javoblar noto'g'ri formatda."), {status:400});
  }
  for (const [key, value] of Object.entries(answers || {})) {
    const question = qs.find(q => String(q.id) === key);
    if (!question) throw Object.assign(new Error("Savol topilmadi."), {status:400});
    if (value === null || value === '') continue; // unanswered, never option 0
    const selected = parseInteger(value);
    if (selected === null || selected < 0 || selected >= question.options.length) {
      throw Object.assign(new Error("Tanlangan javob varianti noto'g'ri."), {status:400});
    }
    safeAnswers[key] = selected;
  }
  const startMs = Date.parse(attempt.started_at.replace(' ', 'T') + 'Z');
  const limitMs = Number(test.time_limit_min) * 60 * 1000;
  const expired = Number.isFinite(startMs) && (Date.now() - startMs) > limitMs + 5000;
  let score = 0;
  const details = qs.map((q) => {
    const selected = Object.prototype.hasOwnProperty.call(safeAnswers, String(q.id)) ? Number(safeAnswers[String(q.id)]) : -1;
    const correct = !expired && selected === q.correct_index;
    if (correct) score += Number(q.points);
    return {
      question_id: q.id,
      question: q.question,
      options: q.options,
      selected,
      correct_index: q.correct_index,
      correct,
      points: q.points,
      earned: correct ? Number(q.points) : 0,
    };
  });
  // Legacy tests may have a mismatch from older versions. Preserve existing scores;
  // normalize only new submissions so all correct answers earn the configured maximum.
  const totalPoints = qs.reduce((sum,q)=>sum+Number(q.points),0);
  score = totalPoints ? Math.round(score * Number(test.max_score) / totalPoints) : 0;
  const status = expired ? 'expired' : 'completed';
  db.prepare(`
    UPDATE test_attempts SET score = ?, max_score = ?, answers = ?, status = ?, finished_at = datetime('now')
    WHERE id = ?
  `).run(score, test.max_score, JSON.stringify(safeAnswers), status, attempt.id);
  notifyStudentsAndParents([s.id], 'test', 'Test natijasi',
    `${test.title}: ${score} / ${test.max_score} ball`, '/student/tests');
  notifyUsers(db.prepare('SELECT user_id FROM teachers WHERE id = ?').all(test.teacher_id).map((r) => r.user_id),
    'test', 'Test yakunlandi', `${s.first_name} ${s.last_name}: ${test.title} — ${score}/${test.max_score}`, '/teacher/tests');
  return {
    attempt: db.prepare('SELECT * FROM test_attempts WHERE id = ?').get(attempt.id),
    score,
    max_score: test.max_score,
    percent: test.max_score ? Math.round((score / test.max_score) * 100) : 0,
    status,
    details,
  };
}

function testResultsForRole(role, userId, testId) {
  if (role === 'admin') {
    return db.prepare(`
      SELECT a.*, t.title AS test_title, t.max_score AS test_max_score,
        (s.first_name || ' ' || s.last_name) AS student_name, s.student_code
      FROM test_attempts a JOIN tests t ON t.id = a.test_id JOIN students s ON s.id = a.student_id
      WHERE a.status != 'in_progress' AND (? IS NULL OR a.test_id = ?) ORDER BY a.finished_at DESC
    `).all(testId || null, testId || null);
  }
  if (role === 'parent') {
    const childIds = getParentStudentIds(userId);
    if (!childIds.length) return [];
    return db.prepare(`
      SELECT a.*, t.title AS test_title, t.max_score AS test_max_score,
        (s.first_name || ' ' || s.last_name) AS student_name
      FROM test_attempts a JOIN tests t ON t.id = a.test_id JOIN students s ON s.id = a.student_id
      WHERE a.status != 'in_progress' AND a.student_id IN (${childIds.map(() => '?').join(',')})
        AND (? IS NULL OR a.test_id = ?) ORDER BY a.finished_at DESC
    `).all(...childIds, testId || null, testId || null);
  }
  return [];
}

// ---------- Xabarlar ----------
function myTeacherId(userId) {
  const t = teacherRowByUserId(userId);
  return t ? Number(t.id) : null;
}
function myParentId(userId) {
  const p = parentRowByUserId(userId);
  return p ? Number(p.id) : null;
}

function messageParticipants(teacherId, parentId) {
  const t = db.prepare('SELECT user_id FROM teachers WHERE id = ?').get(Number(teacherId));
  const p = db.prepare('SELECT user_id FROM parents WHERE id = ?').get(Number(parentId));
  return [t && t.user_id, p && p.user_id].filter((id) => id !== null && id !== undefined).map(Number);
}

function allowedMessagePair(teacherId, parentId, role, userId) {
  if (role !== 'teacher' && role !== 'parent') return null;
  const t = db.prepare('SELECT * FROM teachers WHERE id = ?').get(Number(teacherId));
  const p = db.prepare('SELECT * FROM parents WHERE id = ?').get(Number(parentId));
  if (!t || !p) return null;
  if (role === 'teacher' && Number(t.user_id) !== Number(userId)) return null;
  if (role === 'parent' && Number(p.user_id) !== Number(userId)) return null;
  const mine = db.prepare('SELECT id FROM students WHERE teacher_id = ? AND teacher_review = 0')
    .all(t.id).map((r) => Number(r.id));
  const theirs = db.prepare('SELECT student_id FROM parent_students WHERE parent_id = ?')
    .all(p.id).map((r) => Number(r.student_id));
  const shared = mine.filter((id) => theirs.includes(id));
  if (!shared.length) return null;
  return { teacher: t, parent: p, sharedStudents: shared };
}

function messageThreads(role, userId) {
  if (role === 'teacher') {
    const t = teacherRowByUserId(userId);
    if (!t) return [];
    const studentIds = getTeacherStudentIds(userId);
    if (!studentIds.length) return [];
    return db.prepare(`
      SELECT p.id AS parent_id, p.user_id AS parent_user_id,
        (p.first_name || ' ' || p.last_name) AS other_name,
        (SELECT body FROM messages m WHERE m.teacher_id = ? AND m.parent_id = p.id ORDER BY m.id DESC LIMIT 1) AS last_body,
        (SELECT created_at FROM messages m WHERE m.teacher_id = ? AND m.parent_id = p.id ORDER BY m.id DESC LIMIT 1) AS last_at,
        (SELECT COUNT(*) FROM messages m WHERE m.teacher_id = ? AND m.parent_id = p.id AND m.is_read = 0 AND m.sender_user_id != ?) AS unread
      FROM parents p JOIN parent_students ps ON ps.parent_id = p.id
      WHERE ps.student_id IN (${studentIds.map(() => '?').join(',')})
      GROUP BY p.id ORDER BY last_at DESC, p.id
    `).all(t.id, t.id, t.id, userId, ...studentIds);
  }
  if (role === 'parent') {
    const p = parentRowByUserId(userId);
    if (!p) return [];
    const studentIds = getParentStudentIds(userId);
    if (!studentIds.length) return [];
    return db.prepare(`
      SELECT t.id AS teacher_id, t.user_id AS teacher_user_id,
        (t.first_name || ' ' || t.last_name) AS other_name,
        (SELECT body FROM messages m WHERE m.teacher_id = t.id AND m.parent_id = ? ORDER BY m.id DESC LIMIT 1) AS last_body,
        (SELECT created_at FROM messages m WHERE m.teacher_id = t.id AND m.parent_id = ? ORDER BY m.id DESC LIMIT 1) AS last_at,
        (SELECT COUNT(*) FROM messages m WHERE m.teacher_id = t.id AND m.parent_id = ? AND m.is_read = 0 AND m.sender_user_id != ?) AS unread
      FROM teachers t JOIN students s ON s.teacher_id = t.id
      WHERE s.teacher_review = 0 AND s.id IN (${studentIds.map(() => '?').join(',')})
      GROUP BY t.id ORDER BY last_at DESC, t.id
    `).all(p.id, p.id, p.id, userId, ...studentIds);
  }
  return [];
}

function unreadMessagesCount(role, userId) {
  return messageThreads(role, userId).reduce((sum, t) => sum + Number(t.unread || 0), 0);
}

function getMessages(teacherId, parentId, role, userId) {
  const check = allowedMessagePair(teacherId, parentId, role, userId);
  if (!check) throw Object.assign(new Error('Bu chatga ruxsat yo\'q.'), { status: 403 });
  const unreadRows = db.prepare(`
    SELECT id FROM messages
    WHERE teacher_id = ? AND parent_id = ? AND sender_user_id != ? AND is_read = 0
  `).all(check.teacher.id, check.parent.id, userId);
  const read_ids = unreadRows.map((r) => Number(r.id));
  if (read_ids.length) {
    db.prepare(`
      UPDATE messages SET is_read = 1
      WHERE teacher_id = ? AND parent_id = ? AND sender_user_id != ? AND is_read = 0
    `).run(check.teacher.id, check.parent.id, userId);
  }
  const messages = db.prepare(`
    SELECT m.*, u.full_name AS sender_name, u.role AS sender_role
    FROM messages m JOIN users u ON u.id = m.sender_user_id
    WHERE m.teacher_id = ? AND m.parent_id = ? ORDER BY m.id ASC
  `).all(check.teacher.id, check.parent.id);
  return { messages, read_ids };
}

// O'qilgan xabarlarga tegishli "Yangi xabar" bildirishnomalarini belgilash (boshqa turlarga tegmaydi)
function markMessageNotificationsRead(userId, readMessages) {
  const valid = (readMessages || []).filter((m) => m && Number.isInteger(Number(m.id)) && Number(m.id) > 0);
  if (!valid.length) return 0;
  const ids = valid.map((m) => Number(m.id));
  let changed = 0;
  tx(() => {
    const placeholders = ids.map(() => '?').join(',');
    changed += db.prepare(`
      UPDATE notifications SET is_read = 1
      WHERE user_id = ? AND type = 'message' AND is_read = 0 AND message_id IN (${placeholders})
    `).run(userId, ...ids).changes;
    // Eski yozuvlar (message_id NULL) uchun faqat aynan mos xabar bildirishnomasi
    for (const m of valid) {
      if (!m.body) continue;
      const prefix = m.sender_role === 'teacher' ? "O'qituvchi" : (m.sender_role === 'parent' ? 'Ota-ona' : null);
      if (!prefix) continue;
      const body = (prefix + ': ' + String(m.body).slice(0, 140)).slice(0, 500);
      const link = m.sender_role === 'teacher' ? '/parent/messages' : '/teacher/messages';
      const row = db.prepare(`
        SELECT id FROM notifications
        WHERE user_id = ? AND type = 'message' AND message_id IS NULL AND is_read = 0
          AND body = ? AND link = ? ORDER BY id DESC LIMIT 1
      `).get(userId, body, link);
      if (row) changed += db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ?').run(row.id).changes;
    }
  });
  if (changed) {
    const unread = db.prepare('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND is_read = 0').get(userId);
    SSE.publishToUser(userId, 'notifications-updated', { unread: Number(unread.c || 0), read_count: changed });
  }
  return changed;
}

function sendMessage(teacherId, parentId, role, userId, body, idempotencyKey) {
  const check = allowedMessagePair(teacherId, parentId, role, userId);
  if (!check) throw Object.assign(new Error('Bu chatga ruxsat yo\'q.'), { status: 403 });
  if (typeof body !== 'string') {
    throw Object.assign(new Error('Xabar 1 dan 2000 belgigacha bo\'lsin.'), { status: 400 });
  }
  const text = body.trim();
  if (text.length < 1 || text.length > 2000) {
    throw Object.assign(new Error('Xabar 1 dan 2000 belgigacha bo\'lsin.'), { status: 400 });
  }
  let key = null;
  if (idempotencyKey !== undefined && idempotencyKey !== null && idempotencyKey !== '') {
    if (typeof idempotencyKey !== 'string' || idempotencyKey.length > 120) {
      throw Object.assign(new Error('Idempotency kaliti noto\'g\'ri.'), { status: 400 });
    }
    key = idempotencyKey.trim() || null;
  }
  let message = null;
  let duplicate = false;
  try {
    message = tx(() => {
      if (key) {
        const existing = db.prepare(`
          SELECT * FROM messages
          WHERE teacher_id = ? AND parent_id = ? AND sender_user_id = ? AND idempotency_key = ?
        `).get(check.teacher.id, check.parent.id, userId, key);
        if (existing) { duplicate = true; return existing; }
      }
      const info = db.prepare(`
        INSERT INTO messages (teacher_id, parent_id, sender_user_id, body, idempotency_key)
        VALUES (?, ?, ?, ?, ?)
      `).run(check.teacher.id, check.parent.id, userId, text, key);
      return db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(info.lastInsertRowid));
    });
  } catch (err) {
    if (key && /UNIQUE|constraint/i.test(String(err.message || ''))) {
      const existing = db.prepare(`
        SELECT * FROM messages
        WHERE teacher_id = ? AND parent_id = ? AND sender_user_id = ? AND idempotency_key = ?
      `).get(check.teacher.id, check.parent.id, userId, key);
      if (existing) { message = existing; duplicate = true; }
      else throw Object.assign(new Error('Idempotency kaliti boshqa chatda ishlatilgan.'), { status: 409 });
    } else throw err;
  }
  if (!duplicate) {
    const recipientUserId = role === 'teacher' ? check.parent.user_id : check.teacher.user_id;
    if (recipientUserId) {
      notifyUsers([recipientUserId], 'message', 'Yangi xabar',
        `${role === 'teacher' ? "O'qituvchi" : 'Ota-ona'}: ${text.slice(0, 140)}`,
        role === 'teacher' ? '/parent/messages' : '/teacher/messages',
        { message_id: message.id });
    }
  }
  return Object.assign({}, message, { duplicate });
}

// ---------- Reyting va yutuqlar ----------
const RATING_RULES = {
  gradeWeight: 0.4,
  testWeight: 0.35,
  attendanceWeight: 0.25,
  text: "Umumiy ball = Baho balli × 40% + Test balli × 35% + Davomat balli × 25%. Baho balli = o'rtacha baho × 20 (5 ball = 100), Test balli = tugatilgan testlarning o'rtacha foizi, Davomat balli = kelgan va kechikkan kunlar foizi. Nishonlar: A'lochi (o'rtacha baho ≥ 4.5), 100% davomat (kamida 1 yozuv va 100%), Faol o'quvchi (kamida 2 ta topshirilgan vazifa + 1 ta tugatilgan test), Top 3 (guruhda kamida 2 o'quvchi bo'lib, umumiy ball bo'yicha 1–3-o'rin).",
};

function studentMetrics(studentId) {
  const gradeRow = db.prepare('SELECT AVG(grade) AS avg_grade, COUNT(*) AS cnt FROM grades WHERE student_id = ?').get(studentId);
  const avgGrade = gradeRow && gradeRow.cnt ? Math.round(Number(gradeRow.avg_grade) * 100) / 100 : null;
  const gradePoints = avgGrade === null ? 0 : Math.round(avgGrade * 20 * 10) / 10;

  const testRow = db.prepare(`
    SELECT AVG(CASE WHEN max_score > 0 THEN score * 100.0 / max_score ELSE 0 END) AS avg_percent,
      COUNT(*) AS cnt FROM test_attempts WHERE student_id = ? AND status != 'in_progress'
  `).get(studentId);
  const testPoints = testRow && testRow.cnt ? Math.round(Number(testRow.avg_percent) * 10) / 10 : 0;

  const att = attendancePercent(studentId);
  const attendancePoints = att.percent === null ? 0 : att.percent;
  const total = Math.round((gradePoints * RATING_RULES.gradeWeight + testPoints * RATING_RULES.testWeight + attendancePoints * RATING_RULES.attendanceWeight) * 10) / 10;

  const hwCount = db.prepare('SELECT COUNT(*) AS c FROM homework_submissions WHERE student_id = ?').get(studentId);
  const testCount = testRow ? Number(testRow.cnt) : 0;

  const badges = [];
  if (avgGrade !== null && avgGrade >= 4.5) badges.push({ key: 'excellent', name: "A'lochi", icon: 'award', note: "O'rtacha baho ≥ 4.5" });
  if (att.percent === 100 && att.total > 0) badges.push({ key: 'perfect-attendance', name: '100% davomat', icon: 'shield-check', note: 'Barcha davomat yozuvlarida qatnashgan' });
  if (Number(hwCount.c) >= 2 && testCount >= 1) badges.push({ key: 'active', name: 'Faol o\'quvchi', icon: 'flame', note: 'Kamida 2 ta vazifa va 1 ta test' });
  return {
    student_id: studentId,
    avg_grade: avgGrade,
    grade_points: gradePoints,
    test_points: testPoints,
    attendance_percent: att.percent,
    attendance_points: attendancePoints,
    total,
    completed_tests: testCount,
    submitted_homework: Number(hwCount.c),
    badges,
  };
}

function groupRating(groupId) {
  const studentIds = groupStudentIds(groupId);
  const rows = studentIds.map((id) => {
    const s = db.prepare('SELECT id, first_name, last_name, student_code FROM students WHERE id = ?').get(id);
    return Object.assign(studentMetrics(id), {
      student_name: s ? `${s.first_name} ${s.last_name}`.trim() : '',
      student_code: s ? s.student_code : '',
    });
  });
  rows.sort((a, b) => b.total - a.total || (b.avg_grade || 0) - (a.avg_grade || 0) || a.student_id - b.student_id);
  rows.forEach((r, idx) => {
    r.rank = idx + 1;
    if (rows.length >= 2 && r.rank <= 3) r.badges.push({ key: 'top3', name: 'Top 3', icon: 'trophy', note: `Guruhda ${r.rank}-o'rin` });
  });
  return rows;
}

function getRating(role, userId, groupId) {
  const groups = accessibleGroupIdsForUser(role, userId);
  if (!groups.length) return { rows: [], groups: [], rules: RATING_RULES };
  const groupList = db.prepare(`SELECT id, name FROM groups WHERE id IN (${groups.map(() => '?').join(',')}) ORDER BY name`).all(...groups);
  if (groupId && !groups.includes(Number(groupId))) {
    return { rows: [], groups: groupList, rules: RATING_RULES, personal: role === 'student' || role === 'parent' };
  }
  const selected = groupId ? Number(groupId) : null;

  if (role === 'student' || role === 'parent') {
    const studentIds = role === 'student'
      ? (studentRowByUserId(userId) ? [studentRowByUserId(userId).id] : [])
      : getParentStudentIds(userId);
    const result = [];
    for (const gid of selected ? [selected] : groups) {
      const ranking = groupRating(gid);
      const group = groupList.find((g) => Number(g.id) === gid);
      for (const sid of studentIds) {
        const mine = ranking.find((r) => Number(r.student_id) === sid);
        if (!mine) continue;
        // Boshqa o'quvchilarning shaxsiy ma'lumotlari oshkor qilinmaydi
        result.push({
          group_id: gid,
          group_name: group ? group.name : '',
          group_size: ranking.length,
          rank: mine.rank,
          student_id: mine.student_id,
          avg_grade: mine.avg_grade,
          grade_points: mine.grade_points,
          test_points: mine.test_points,
          attendance_percent: mine.attendance_percent,
          attendance_points: mine.attendance_points,
          total: mine.total,
          badges: mine.badges,
        });
      }
    }
    return { rows: result, groups: groupList, rules: RATING_RULES, personal: true };
  }
  const rows = (selected ? [selected] : groups).flatMap((gid) => {
    const group = groupList.find((g) => Number(g.id) === gid);
    return groupRating(gid).map((r) => Object.assign({}, r, { group_id: gid, group_name: group ? group.name : '' }));
  });
  return { rows, groups: groupList, rules: RATING_RULES, personal: false };
}

module.exports = {
  initFeaturesDb,
  today,
  notifyUsers,
  notifyStudentsAndParents,
  notifyGroupMembers,
  onGradeCreated,
  onAttendanceUpserted,
  onScheduleChanged,
  onPaymentChanged,
  listNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  getUploadForUser,
  saveUploadedFile,
  canAccessUpload,
  createHomework,
  listHomework,
  homeworkView,
  listHomeworkSubmissions,
  submitHomework,
  reviewHomework,
  createTest,
  listTests,
  getTestDetail,
  startTest,
  submitTest,
  testResultsForRole,
  messageThreads,
  messageParticipants,
  myTeacherId,
  myParentId,
  unreadMessagesCount,
  getMessages,
  markMessageNotificationsRead,
  sendMessage,
  getRating,
  RATING_RULES,
  accessibleGroupIdsForUser,
};
