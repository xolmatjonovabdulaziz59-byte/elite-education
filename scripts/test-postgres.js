// Synthetic PostgreSQL integration test; never opens real SQLite data or Neon.
const fs=require('node:fs'),path=require('node:path'),{spawn,spawnSync}=require('node:child_process'),{once}=require('node:events');
const {USERS,TEST_SESSION_SECRET}=require('./test-fixtures');
const {createSyntheticDb}=require('./synthetic-db');
const {PostgresSync}=require('../postgres-sync');
const {copySnapshot}=require('./migrate-sqlite-to-postgres');
const root=path.join(__dirname,'..'),stamp=Date.now(),baseDir=path.join(root,'data','backups'),file=path.join(baseDir,'_pg-fixture-'+stamp+'.db'),pg=path.join(baseDir,'_pgtest-'+stamp);
delete process.env.ELITE_DATABASE_URL;delete process.env.ELITE_PGLITE_PATH;delete process.env.RENDER;delete process.env.NODE_ENV;
process.env.SESSION_SECRET=TEST_SESSION_SECRET;process.env.ELITE_ADMIN_PASSWORD=USERS.admin.password;
createSyntheticDb(file);
let dst=new PostgresSync({testPath:pg});
try{console.log('Migrated:',copySnapshot(file,dst));}finally{dst.close();}
const env={...process.env,ELITE_PGLITE_PATH:pg,ELITE_DB_PATH:file,ELITE_DOTENV_FILE:path.join(baseDir,'_nonexistent-dotenv'),ELITE_UPLOAD_DIR:path.join(baseDir,'_pgtest-upload-'+stamp),PORT:'0'};
let server,base;
async function start(){
 const socket=require('node:net').createServer();await new Promise(resolve=>socket.listen(0,'127.0.0.1',resolve)); env.PORT=String(socket.address().port);await new Promise(resolve=>socket.close(resolve));
 server=spawn(process.execPath,['server.js'],{cwd:root,env,stdio:['ignore','pipe','pipe']});
 server.stderr.on('data',d=>process.stderr.write(d)); 
 base=await new Promise((resolve,reject)=>{
  let timeout=setTimeout(()=>reject(Error('Startup timeout')),25000);
  server.on('exit',code=>reject(Error('Server exit '+code)));
  server.stdout.on('data',chunk=>{
   const s=String(chunk);process.stdout.write(s);
   const m=/http:\/\/localhost:(\d+)/.exec(s)||/port[: ]+(\d+)/i.exec(s);
   if(m&&Number(m[1])){clearTimeout(timeout);resolve('http://localhost:'+m[1]);}
  });
 });
}
async function stop(){if(server&&!server.killed){server.kill();await once(server,'exit');}server=null;}
function ck(v,label){if(!v)throw Error('FAIL '+label);console.log('OK:',label);}
async function req(route,cookie,method='GET',body){
 const res=await fetch(base+route,{method,headers:{...(cookie?{Cookie:cookie}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 let j;const contentType=res.headers.get('content-type')||'';if(contentType.includes('json'))j=await res.json();else j=await res.text();
 return {status:res.status,body:j,cookie:(res.headers.get('set-cookie')||'').split(';')[0]};
}
async function login(account){const r=await req('/api/login',null,'POST',account);ck(r.status===200,'login '+account.role);return r.cookie;}
async function script(name){await new Promise((resolve,reject)=>{let child=spawn(process.execPath,[path.join(__dirname,name)],{cwd:root,env:{...env,TEST_BASE:base,SSE_BASE:base},stdio:'inherit'});child.on('exit',code=>code===0?resolve():reject(Error(name+' failed '+code)));});}
async function main(){
 await start();
 const a=await login(USERS.admin);
 const r=await req('/api/admin/students',a);ck(r.status===200&&r.body.students?.length===2,'migrated students and IDs');
 ck((await req('/api/admin/stats',a)).status===200,'dashboard stats');
 const payment=await req('/api/payments',a);ck(payment.status===200,'payments list');
 const teacherFields={first_name:'PG',last_name:'OptionalTeacher',phone:'+998000000001',salary:0};
 const teacher=await req('/api/admin/teachers',a,'POST',teacherFields);ck(teacher.status===201&&teacher.body.teacher.students_count===0,'teacher count omitted defaults to zero');
 const teacherId=teacher.body.teacher.id;
 const teacherEdit=await req('/api/admin/teachers/'+teacherId,a,'PUT',{...teacherFields,students_count:21});ck(teacherEdit.status===200&&teacherEdit.body.teacher.students_count===21,'teacher count added later');
 const teacherKeep=await req('/api/admin/teachers/'+teacherId,a,'PUT',teacherFields);ck(teacherKeep.status===200&&teacherKeep.body.teacher.students_count===21,'omitted edit preserves count');
 const created=await req('/api/admin/students',a,'POST',{first_name:'PG',last_name:'Persistence',group_name:'PG_TEST',teacher_id:4});
 ck(created.status===201||created.status===200,'automatically generated student');
 const list=await req('/api/admin/students',a);const student=list.body.students.find(x=>x.first_name==='PG');ck(student&&student.id,'generated ID');
 const card=await req('/api/admin/access-card/student/'+student.id,a);ck(card.status===200&&card.body.available&&card.body.password.length===7&&card.body.username.length===6,'encrypted 7-character password and 6-character login available');
 const creds={role:'student',username:card.body.username,password:card.body.password};
 await login(creds);
 await stop();await start();
 const a2=await login(USERS.admin);
 const card2=await req('/api/admin/access-card/student/'+student.id,a2);ck(card2.body.password===creds.password&&card2.body.username===creds.username,'first password survives PostgreSQL restart');
 await login(creds);
 ck((await req('/api/admin/students',a2)).body.students.some(x=>x.id===student.id),'student survives server restart');
 // Existing regression suites use synthetic test accounts and API access.
 await script('test-features.js');
 await script('test-sse.js');
}
main().catch(e=>{console.error(e.stack);process.exitCode=1}).finally(stop);
