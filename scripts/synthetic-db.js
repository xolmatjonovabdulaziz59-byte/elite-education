// Faqat sun'iy sinov bazasi yaratadi: haqiqiy elite.db ga hech qachon tegmaydi
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');
const { assertIsolatedDbPath, USERS } = require('./test-fixtures');

// Asosiy ilova sxemasini sun'iy bazaga ko'chiradi (ma'lumotsiz, faqat jadvallar)
function createSyntheticDb(target) {
  const file = assertIsolatedDbPath(target);
  const { spawnSync } = require('node:child_process');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (const suffix of ['', '-wal', '-shm']) {
    const f = file + suffix;
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }
  // Sxema bevosita ilovaning migratsiyalaridan yaratiladi; haqiqiy baza o'qilmaydi.
  const env = { ...process.env, ELITE_DB_PATH: file, ELITE_ADMIN_PASSWORD: USERS.admin.password,
    ELITE_UPLOAD_DIR: path.join(path.dirname(file), '_synthetic-uploads') };
  const result = spawnSync(process.execPath, ['-e', "const core=require('./db'); core.initDb(); require('./db-extended').initExtendedDb(); require('./features-db').initFeaturesDb(); core.db.close();"], {
    cwd: path.join(__dirname, '..'), env, encoding: 'utf8',
  });
  if (result.status !== 0) throw new Error('Sun’iy sxema yaratilmadi: ' + result.stderr);
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  // Faqat shu yangi sinov bazasida avtomatik yaratilgan adminni almashtiramiz.
  db.prepare("DELETE FROM users WHERE username = 'admin01' AND role = 'admin'").run();

  // Barcha sinov foydalanuvchilari bcrypt xesh bilan yaratiladi
  const users = [
    [1, 'admin', USERS.admin.username, USERS.admin.full_name, USERS.admin.password, 1],
    [6, 'teacher', USERS.teacher4.username, USERS.teacher4.full_name, USERS.teacher4.password, 1],
    [7, 'teacher', USERS.teacher5.username, USERS.teacher5.full_name, USERS.teacher5.password, 1],
    [8, 'student', USERS.student2.username, USERS.student2.full_name, USERS.student2.password, 1],
    [9, 'student', USERS.student3.username, USERS.student3.full_name, USERS.student3.password, 1],
    [12, 'parent', USERS.parent3.username, USERS.parent3.full_name, USERS.parent3.password, 1],
  ];
  const insUser = db.prepare('INSERT INTO users (id, role, username, full_name, password_hash, auth_version) VALUES (?, ?, ?, ?, ?, ?)');
  for (const [id, role, username, fullName, password, v] of users) {
    insUser.run(id, role, username, fullName, bcrypt.hashSync(password, 10), v);
  }

  db.prepare('INSERT INTO teachers (id, user_id, first_name, last_name, phone, teacher_code, salary, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(4, 6, 'Sinov', 'Oqituvchi4', '+998000000011', 'TCH-SYNTH-04', 0, 'active');
  db.prepare('INSERT INTO teachers (id, user_id, first_name, last_name, phone, teacher_code, salary, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(5, 7, 'Sinov', 'Oqituvchi5', '+998000000012', 'TCH-SYNTH-05', 0, 'active');
  db.prepare('INSERT INTO students (id, user_id, first_name, last_name, student_code, group_name, teacher_name, teacher_id, teacher_review) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(2, 8, 'Sinov', 'Oquvchi2', 'STU-SYNTH-02', 'SYNTH-GURUH-1', 'Sinov Oqituvchi5', 5, 0);
  db.prepare('INSERT INTO students (id, user_id, first_name, last_name, student_code, group_name, teacher_name, teacher_id, teacher_review) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(3, 9, 'Sinov', 'Oquvchi3', 'STU-SYNTH-03', 'SYNTH-GURUH-2', 'Sinov Oqituvchi4', 4, 0);
  db.prepare('INSERT INTO parents (id, user_id, first_name, last_name, phone) VALUES (?, ?, ?, ?, ?)')
    .run(3, 12, 'Sinov', 'Otaona3', '+998000000003');
  db.prepare('INSERT INTO parent_students (parent_id, student_id) VALUES (?, ?)').run(3, 3);
  db.prepare('INSERT INTO groups (id, name, teacher_id) VALUES (?, ?, ?)').run(1, 'SYNTH-GURUH-1', 5);
  db.prepare('INSERT INTO groups (id, name, teacher_id) VALUES (?, ?, ?)').run(2, 'SYNTH-GURUH-2', 4);
  db.prepare('INSERT INTO group_students (group_id, student_id) VALUES (?, ?)').run(1, 2);
  db.prepare('INSERT INTO group_students (group_id, student_id) VALUES (?, ?)').run(2, 3);
  db.prepare('INSERT INTO schedule (id, group_id, day_of_week, start_time, end_time, subject, room) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(1, 2, 2, '10:00', '11:30', 'SYNTH-IT', 'S1');
  db.prepare('INSERT INTO payments (id, student_id, month, amount, paid_amount, due_date) VALUES (?, ?, ?, ?, ?, ?)')
    .run(1, 3, '2026-12', 700000, 650000, '2026-12-07');
  db.prepare('INSERT INTO payment_history (id, payment_id, amount, note, paid_at) VALUES (?, ?, ?, ?, ?)')
    .run(1, 1, 650000, "Boshlang'ich sun'iy to'lov", '2026-12-26 10:45:17');
  db.close();
  console.log('Sun\'iy sinov bazasi yaratildi:', file);
}

module.exports = { createSyntheticDb };

if (require.main === module) {
  createSyntheticDb(process.argv[2] || path.join(__dirname, '..', 'data', 'backups', '_api-test.db'));
}
