// Admin-issued access cards. Never store a recoverable plaintext password.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { db, withTransaction, updateUserPassword } = require('./db');
const QRCode = require('qrcode');
const PREFIX = { student: 'ST', teacher: 'TC', parent: 'PR' };
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
function key(label) {
  const secret = process.env.ELITE_CREDENTIAL_KEY || process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error('Credential encryption key must be configured');
  return Buffer.from(crypto.hkdfSync('sha256', Buffer.from(secret), Buffer.from('elite-managed-credentials-v1'), Buffer.from(label), 32));
}
function initManagedCredentials() {
  key("encryption");
  db.exec(`
    CREATE TABLE IF NOT EXISTS issued_password_history (
      fingerprint TEXT PRIMARY KEY
    );
    CREATE TABLE IF NOT EXISTS issued_login_history (
      username TEXT PRIMARY KEY COLLATE NOCASE
    );
    CREATE TABLE IF NOT EXISTS managed_credentials (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      nonce BLOB NOT NULL, ciphertext BLOB NOT NULL, tag BLOB NOT NULL,
      issued_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  if (db.dialect === 'postgres') db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_issued_login_case ON issued_login_history(lower(username))');
}
function chars(n, alphabet=ALPHABET) {
  return Array.from({length:n},()=>alphabet[crypto.randomInt(alphabet.length)]).join('');
}
function fingerprint(password) {
  return crypto.createHmac('sha256', key('fingerprint')).update(password,'utf8').digest('hex');
}
function newPassword() {
  for (let i=0;i<100;i++) {
    const password=chars(12);
    if (!/[A-Z]/.test(password)||!/[a-z]/.test(password)||!/[2-9]/.test(password)) continue;
    if (db.prepare('SELECT 1 FROM issued_password_history WHERE fingerprint=?').get(fingerprint(password))) continue;
    // Compare only legacy accounts; all previously issued passwords are in the unique history.
    const legacy = db.prepare('SELECT u.password_hash FROM users u LEFT JOIN managed_credentials mc ON mc.user_id=u.id WHERE mc.user_id IS NULL').all();
    if (!legacy.some(u=>bcrypt.compareSync(password,u.password_hash))) return password;
  }
  throw new Error('Could not allocate a unique password');
}
function generate(role) {
  if (!Object.hasOwn(PREFIX, role)) throw new Error('Unsupported role');
  for(let i=0;i<100;i++) {
    const username=PREFIX[role]+chars(6,'ABCDEFGHJKLMNPQRSTUVWXYZ23456789');
    const exists=db.prepare('SELECT 1 FROM users WHERE username=? COLLATE NOCASE UNION ALL SELECT 1 FROM issued_login_history WHERE username=? COLLATE NOCASE UNION ALL SELECT 1 FROM teachers WHERE teacher_code=? COLLATE NOCASE UNION ALL SELECT 1 FROM students WHERE student_code=? COLLATE NOCASE').get(username,username,username,username);
    if(!exists) return { username,password:newPassword() };
  }
  throw new Error('Could not allocate a unique login');
}
function saveIssued(userId, password, username) {
  const nonce=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key('encryption'),nonce);
  cipher.setAAD(Buffer.from('elite-user:'+userId));
  const ciphertext=Buffer.concat([cipher.update(password,'utf8'),cipher.final()]);
  db.prepare('INSERT INTO issued_password_history(fingerprint) VALUES (?)').run(fingerprint(password));
  if(username) db.prepare('INSERT INTO issued_login_history(username) VALUES (?)').run(username);
  db.prepare(`INSERT INTO managed_credentials(user_id,nonce,ciphertext,tag) VALUES(?,?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET nonce=excluded.nonce,ciphertext=excluded.ciphertext,tag=excluded.tag,issued_at=datetime('now')`).run(userId,nonce,ciphertext,cipher.getAuthTag());
}
function resetIssued(userId) {
  return withTransaction(()=>{
    const u=db.prepare("SELECT id,role FROM users WHERE id=? AND role IN ('student','teacher','parent')").get(userId);
    if(!u) throw Object.assign(new Error("Hisob topilmadi."),{status:404});
    const password=newPassword();
    updateUserPassword(userId,password);
    saveIssued(userId,password);
    return password;
  });
}
function readIssued(userId) {
  const u=db.prepare("SELECT id,username,full_name,role,password_hash FROM users WHERE id=? AND role IN ('student','teacher','parent')").get(userId);
  if(!u) return null;
  const r=db.prepare('SELECT nonce,ciphertext,tag FROM managed_credentials WHERE user_id=?').get(userId);
  if (!r) return { username:u.username, full_name:u.full_name, role:u.role, available:false };
  try {
    const decipher=crypto.createDecipheriv('aes-256-gcm',key('encryption'),r.nonce);
    decipher.setAAD(Buffer.from('elite-user:'+userId));decipher.setAuthTag(r.tag);
    const password=Buffer.concat([decipher.update(r.ciphertext),decipher.final()]).toString('utf8');
    if(!bcrypt.compareSync(password,u.password_hash)) return {username:u.username,full_name:u.full_name,role:u.role,available:false};
    return {username:u.username,full_name:u.full_name,role:u.role,available:true,password};
  } catch(e) { return {username:u.username,full_name:u.full_name,role:u.role,available:false}; }
}
function registerManagedRoutes(app, requireRole, handleDbError) {
  app.get('/api/admin/access-card/:role/:id',requireRole('admin'),async(req,res)=>{
    res.set('Cache-Control','no-store, private');
    const tables={student:'students',teacher:'teachers',parent:'parents'},role=req.params.role;
    if(!Object.hasOwn(tables,role)||!/^\d+$/.test(req.params.id)) return res.status(404).json({error:'Hisob topilmadi.'});
    try{
      const row=db.prepare('SELECT user_id FROM '+tables[role]+' WHERE id=?').get(Number(req.params.id));
      const data=row&&row.user_id&&readIssued(row.user_id);
      if(!data||data.role!==role)return res.status(404).json({error:'Hisob topilmadi.'});
      const url=new URL(process.env.ELITE_PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || req.protocol+'://'+req.get('host'));
      if(!['http:','https:'].includes(url.protocol))throw Error('Invalid website URL');
      data.website=url.origin+'/';
      // QR encodes only the site URL: no username or password.
      data.qr=await QRCode.toDataURL(data.website,{width:240,margin:2,errorCorrectionLevel:'M'});
      res.json(data);
    }catch(e){handleDbError(res,e,'Kartochkani olishda xatolik.');}
  });
}
module.exports={initManagedCredentials,generate,saveIssued,resetIssued,readIssued,registerManagedRoutes};
