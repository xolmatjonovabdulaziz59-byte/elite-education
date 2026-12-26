// Bazaning izchil zaxira nusxasini yaratadi (server ishlab turganida ham xavfsiz)
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');

const src = process.env.ELITE_DB_PATH || path.join(__dirname, '..', 'data', 'elite.db');
const backupDir = path.join(path.dirname(src), 'backups');
fs.mkdirSync(backupDir, { recursive: true });

const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const target = path.join(backupDir, `elite-backup-${stamp}.db`);

const db = new DatabaseSync(src);
db.exec(`VACUUM INTO '${target.replace(/\\/g, '/').replace(/'/g, "''")}'`);
console.log('[backup]', target, fs.statSync(target).size, 'bytes');
