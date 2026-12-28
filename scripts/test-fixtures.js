// Faqat sun'iy sinov ma'lumotlari: haqiqiy foydalanuvchilar, parollar yoki shaxsiy ma'lumotlar yo'q
const path = require('path');

const USERS = {
  admin: { role: 'admin', username: 'SYNTH_ADMIN_01', password: 'Synth-Admin-2026!', full_name: 'Sinov Administrator' },
  teacher4: { role: 'teacher', username: 'SYNTH_TCH_04', password: 'Synth-Teacher-2026!', full_name: 'Sinov Oqituvchi 4' },
  teacher5: { role: 'teacher', username: 'SYNTH_TCH_05', password: 'Synth-Teacher-2026!', full_name: 'Sinov Oqituvchi 5' },
  student2: { role: 'student', username: 'SYNTH_STU_02', password: 'Synth-Student-2026!', full_name: 'Sinov Oquvchi 2' },
  student3: { role: 'student', username: 'SYNTH_STU_03', password: 'Synth-Student-2026!', full_name: 'Sinov Oquvchi 3' },
  parent3: { role: 'parent', username: 'SYNTH_PRN_03', password: 'Synth-Parent-2026!', full_name: 'Sinov Otaona 3' },
};

// Faqat izolyatsiya qilingan sinov serverlari uchun (production'da ishlatilmaydi)
const TEST_SESSION_SECRET = 'synthetic-only-session-secret-0123456789abcdef';

// Sinovlarda yangi yaratiladigan sun'iy hisoblar uchun parollar
const NEW_PASSWORD = 'Synth-NewPass-2026!';
const NEW_PASSWORD_2 = 'Synth-NewPass2-2026!';
const NEW_PASSWORD_3 = 'Synth-NewPass3-2026!';

const SYNTHETIC_NAMES = {
  group1: 'SYNTH-GURUH-1',
  group2: 'SYNTH-GURUH-2',
  phone1: '+998000000001',
  phone2: '+998000000002',
  phone3: '+998000000003',
  otherStudentName: 'Sinov Oquvchi-2',
};

// Hech bir sinov haqiqiy data/elite.db ga tegmasligini kafolatlaydi
function assertIsolatedDbPath(file) {
  const resolved = path.resolve(file);
  const realDb = path.resolve(__dirname, '..', 'data', 'elite.db');
  if (resolved === realDb) {
    throw new Error('Haqiqiy elite.db bazasini sinov uchun ishlatish yoki o\'chirish taqiqlanadi.');
  }
  const backupsDir = path.resolve(__dirname, '..', 'data', 'backups');
  if (!resolved.startsWith(backupsDir + path.sep) || path.basename(resolved)[0] !== '_') {
    throw new Error('Sinov bazasi data/backups/_*.db ichida bo\'lishi shart: ' + resolved);
  }
  return resolved;
}

module.exports = {
  USERS,
  TEST_SESSION_SECRET,
  NEW_PASSWORD,
  NEW_PASSWORD_2,
  NEW_PASSWORD_3,
  SYNTHETIC_NAMES,
  assertIsolatedDbPath,
};
