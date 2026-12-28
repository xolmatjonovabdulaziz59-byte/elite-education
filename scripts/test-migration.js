// Synthetic legacy schema only: no copying real backups.
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
process.env.ELITE_DB_PATH = ':memory:';
process.env.ELITE_ADMIN_PASSWORD = 'Synthetic-Migration-Admin-Only!';
const core = require('../db');
const hash = bcrypt.hashSync('Synthetic-Migration-Password!', 4);
core.db.exec(`CREATE TABLE users (
 id INTEGER PRIMARY KEY AUTOINCREMENT, role TEXT NOT NULL CHECK (role IN ('admin','teacher','student')),
 username TEXT NOT NULL UNIQUE, full_name TEXT NOT NULL, password_hash TEXT NOT NULL,
 plain_password_enc TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);`);
core.db.prepare("INSERT INTO users(id,role,username,full_name,password_hash,plain_password_enc) VALUES(?,?,?,?,?,?)")
 .run(7,'admin','SYNTH_LEGACY_ADMIN','Synthetic Legacy Admin',hash,'synthetic-deprecated-value');
core.initDb();
const cols = core.db.prepare('PRAGMA table_info(users)').all().map(x=>x.name);
assert(!cols.includes('plain_password_enc'));
assert(cols.includes('auth_version'));
const admin = core.db.prepare('SELECT id, password_hash FROM users WHERE id=7').get();
assert.equal(admin.password_hash,hash);
assert.equal(admin.id,7);
assert(core.db.prepare("SELECT sql FROM sqlite_master WHERE name='users'").get().sql.includes("'parent'"));
core.db.close();
console.log('Synthetic migration: PASS');
