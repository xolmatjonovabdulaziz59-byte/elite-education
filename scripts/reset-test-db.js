const fs = require('fs');
const path = require('path');
const backup = path.join(__dirname, '..', 'data', 'backups', 'elite-backup-20261226110901.db');
const test = path.join(__dirname, '..', 'data', 'backups', '_api-test.db');
for (const suffix of ['', '-wal', '-shm']) {
  const file = test + suffix;
  if (fs.existsSync(file)) fs.unlinkSync(file);
}
fs.copyFileSync(backup, test);
console.log('Test bazasi zaxiradan qayta tiklandi:', test);
