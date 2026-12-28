// Copy a verified SQLite snapshot to an EMPTY PostgreSQL project.
// Run with a private ELITE_DATABASE_URL in the environment, never in command-line args.
// Use an explicit snapshot, not the live SQLite file. Source is opened read-only.
const {DatabaseSync}=require('node:sqlite');
const {PostgresSync,IDENTITIES}=require('../postgres-sync');
const path=require('node:path');
const fs=require('node:fs');
const TABLES=['users','teachers','students','parents','parent_students','groups','group_students','schedule','attendance','grades','payments','payment_history','payment_idempotency','settings','uploads','upload_contents','homework','homework_submissions','tests','test_questions','test_attempts','notifications','messages','user_avatars','issued_password_history','issued_login_history','managed_credentials'];
function copySnapshot(sourcePath,dest,{uploadDir}={}){
 const source=new DatabaseSync(sourcePath,{readOnly:true});
 const count={};
 try{
  if(source.prepare('PRAGMA integrity_check').get().integrity_check!=='ok'||source.prepare('PRAGMA foreign_key_check').all().length)throw Error('Source database integrity check failed');
  const schema=source.prepare("SELECT name,sql,type FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND sql IS NOT NULL ORDER BY rowid").all();
  const contents=source.prepare("SELECT 1 AS yes FROM sqlite_master WHERE name='upload_contents' AND type='table'").get();
  const tables=schema.filter(x=>x.type==='table');
  if(tables.some(x=>!TABLES.includes(x.name)))throw Error('Unrecognized source table; update migration first');
  if(source.prepare('PRAGMA table_info(users)').all().some(x=>x.name==='plain_password_enc'))throw Error('Migrate old credential schema locally before copying');
  if(dest.prepare("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema=current_schema() AND table_type='BASE TABLE'").get().n!==0)throw Error('Target must be a new empty PostgreSQL schema');
  source.exec('BEGIN');
  dest.exec('BEGIN');
  try {
   for(const name of TABLES){const table=tables.find(x=>x.name===name);if(table)dest.exec(table.sql);}
   for(const name of TABLES){
    if(!tables.some(x=>x.name===name))continue;
    const cols=source.prepare('PRAGMA table_info('+name+')').all().map(x=>x.name);
    if(cols.some(c=>!/^([a-z_][a-z_0-9]*)$/.test(c)))throw Error('Unsupported column name');
    const rows=source.prepare('SELECT '+cols.join(',')+' FROM '+name).all();
    const stmt=dest.prepare('INSERT INTO '+name+' ('+cols.join(',')+') VALUES ('+cols.map(()=>'?').join(',')+')');
    for(const row of rows)stmt.run(...cols.map(c=>row[c]));
    count[name]=rows.length;
    if(IDENTITIES.has(name)){
     const max=source.prepare('SELECT COALESCE(MAX(id),0) AS m FROM '+name).get().m;
     dest.prepare("SELECT setval(pg_get_serial_sequence(?, 'id'), ?, ?)").get(name,Math.max(1,max),max>0);
    }
   }
   // Bring old file bodies along, rather than leaving filesystem references on Render.
   if(tables.some(x=>x.name==='uploads')){
     dest.exec('CREATE TABLE IF NOT EXISTS upload_contents (upload_id INTEGER PRIMARY KEY REFERENCES uploads(id) ON DELETE CASCADE,content BLOB NOT NULL)');
     for(const row of source.prepare('SELECT id, stored_name, size FROM uploads').all()){
      if(contents&&source.prepare('SELECT 1 AS yes FROM upload_contents WHERE upload_id=?').get(row.id))continue;
      if(!uploadDir||path.basename(row.stored_name)!==row.stored_name)throw Error('Legacy upload directory is required for migration');
      const data=fs.readFileSync(path.join(uploadDir,row.stored_name));
      if(data.length!==row.size)throw Error('Legacy upload size mismatch');
      dest.prepare('INSERT INTO upload_contents (upload_id,content) VALUES (?,?)').run(row.id,data);
     }
   }
   for(const {sql} of schema.filter(x=>x.type==='index'))dest.exec(sql);
   for(const [name,n] of Object.entries(count)){
     if(name==='upload_contents')continue;
     const actual=dest.prepare('SELECT COUNT(*) AS n FROM '+name).get().n;
     if(actual!==n)throw Error('Row count verification failed for '+name);
   }
   dest.exec('COMMIT');source.exec('COMMIT');
   return count;
  }catch(e){try{dest.exec('ROLLBACK')}catch{}try{source.exec('ROLLBACK')}catch{}throw e;}
 }finally{source.close();}
}
if(require.main===module){
 const source=process.argv[2];
 if(!source||!process.argv.includes('--confirm-empty-target')||!process.env.ELITE_DATABASE_URL)throw Error('Usage: private ELITE_DATABASE_URL + node scripts/migrate-sqlite-to-postgres.js snapshot.db --confirm-empty-target [upload-directory]');
 if(path.resolve(source)===path.resolve(__dirname,'../data/elite.db'))throw Error('Create and verify a snapshot first');
 const dest=new PostgresSync({connectionString:process.env.ELITE_DATABASE_URL});
 try{console.log('Migrated row counts:',copySnapshot(source,dest,{uploadDir:process.argv[4]}));}finally{dest.close();}
}
module.exports={copySnapshot};
