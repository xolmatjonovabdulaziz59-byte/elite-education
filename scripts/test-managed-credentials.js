const fs=require('fs'),path=require('path'),os=require('os'),{spawn}=require('child_process'),assert=require('node:assert/strict');
const dir=path.resolve(__dirname,'..','data','backups'),id=Date.now(),file=path.join(dir,'_dot-managed-credentials-'+id+'.db');
const {USERS,TEST_SESSION_SECRET}=require('./test-fixtures');
require('./synthetic-db').createSyntheticDb(file);
const env={...process.env,ELITE_CREDENTIAL_KEY:TEST_SESSION_SECRET,ELITE_DB_PATH:file,ELITE_UPLOAD_DIR:path.join(dir,'_dot-avatar-uploads-'+id),SESSION_SECRET:TEST_SESSION_SECRET,ELITE_DOTENV_FILE:path.join(dir,'__no-env-file__')};delete env.RENDER;delete env.NODE_ENV;delete env.ELITE_DATABASE_URL;delete env.ELITE_PGLITE_PATH;delete env.ELITE_REQUIRE_POSTGRES;
let child,base,chrome,prof,ws,seq=0,pending=new Map(),pass=0,fail=0;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function ck(v,label,detail=''){v?pass++:fail++;console.log((v?'PASS ':'FAIL ')+label+' '+detail)}
async function until(fn,ms=12000){let end=Date.now()+ms;while(Date.now()<end){try{let v=await fn();if(v)return v}catch{}await sleep(70)}throw Error('timeout')}
async function boot(){child=spawn(process.execPath,['-e', "const ex=require('express'),l=ex.application.listen;ex.application.listen=function(){let s=l.call(this,0,'127.0.0.1');s.once('listening',()=>console.log('DOT_PORT '+s.address().port));return s};require('./server')"],{env,cwd:path.resolve(__dirname,'..'),stdio:['ignore','pipe','pipe'],windowsHide:true});let out='';child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>out+=d);await until(()=>/DOT_PORT (\d+)/.test(out));base='http://127.0.0.1:'+out.match(/DOT_PORT (\d+)/)[1]}
async function stop(){if(!child)return;let c=child;child=null;let done=new Promise(r=>c.once('exit',r));c.kill();await Promise.race([done,sleep(1000)])}
async function req(p,c,m='GET',b){let r=await fetch(base+p,{method:m,headers:{'Content-Type':'application/json',...(c?{Cookie:c}:{})},...(b!==undefined?{body:JSON.stringify(b)}:{})});let raw=Buffer.from(await r.arrayBuffer()),j;try{j=JSON.parse(raw.toString())}catch{}return {status:r.status,j,raw,cookie:r.headers.get('set-cookie')?.split(';')[0],headers:r.headers}}
async function login(key){const u=USERS[key];let r=await req('/api/login',null,'POST',{role:u.role,username:u.username,password:u.password});assert.equal(r.status,200);return r.cookie}
async function call(method,params={},sessionId){let mid=++seq;return new Promise((resolve,reject)=>{const t=setTimeout(()=>{pending.delete(mid);reject(Error('CDP timeout '+method))},18000);pending.set(mid,{resolve,reject,t});ws.send(JSON.stringify({id:mid,method,params,...(sessionId?{sessionId}:{})}))})}
async function ev(t,expression){let x=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true},t);if(x.exceptionDetails)throw Error(x.exceptionDetails.exception?.description||'UI eval error');return x.result.value}
async function initChrome(){prof=fs.mkdtempSync(path.join(os.tmpdir(),'elite-avatar-audit-'));chrome=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-sync','--user-data-dir='+prof,'about:blank'],{stdio:'ignore',windowsHide:true});let lines=await until(()=>{let p=path.join(prof,'DevToolsActivePort');return fs.existsSync(p)&&fs.readFileSync(p,'utf8').trim().split(/\r?\n/)});ws=new WebSocket('ws://127.0.0.1:'+lines[0]+lines[1]);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j});ws.onmessage=e=>{let m=JSON.parse(e.data),x=pending.get(m.id);if(x){pending.delete(m.id);clearTimeout(x.t);m.error?x.reject(Error(m.error.message)):x.resolve(m.result)}}}

async function tab(c,route){let{browserContextId}=await call('Target.createBrowserContext');let{targetId}=await call('Target.createTarget',{url:'about:blank',browserContextId});let{sessionId:t}=await call('Target.attachToTarget',{targetId,flatten:true});await call('Page.enable',{},t);await call('Network.enable',{},t);await call('Runtime.enable',{},t);await call('Network.setCookie',{name:c.split('=')[0],value:c.slice(c.indexOf('=')+1),url:base},t);await call('Page.navigate',{url:base+route},t);await until(()=>ev(t,"Boolean(window.ELITE?.me) && document.body.innerText.length > 10"));return{t,browserContextId}}

// Read Chromium's generated PDF text streams using the embedded ToUnicode font maps.
// Used only on our synthetic print fixtures; no production passwords or files are opened.
function renderedPdfText(pdf){
 const raw=Buffer.from(pdf.data,'base64').toString('latin1'),objects=new Map();
 for(const m of raw.matchAll(/(?:^|\n)(\d+) 0 obj\s*([\s\S]*?)\nendobj/g))objects.set(Number(m[1]),m[2]);
 function stream(obj){
   const m=obj?.match(/stream\r?\n([\s\S]*?)\r?\nendstream/);if(!m)return '';
   const buf=Buffer.from(m[1],'latin1');
   return obj.includes('/FlateDecode')?require('node:zlib').inflateSync(buf).toString('latin1'):buf.toString('latin1');
 }
 function unicode(s){return (s.match(/.{4}/g)||[]).map(x=>String.fromCharCode(parseInt(x,16))).join('');}
 const fonts=new Map();
 for(const obj of objects.values())for(const m of obj.matchAll(/\/(F\d+)\s+(\d+)\s+0\s+R/g)){
   const font=objects.get(Number(m[2])),ref=font?.match(/\/ToUnicode\s+(\d+)\s+0\s+R/);if(!ref)continue;
   const cmap=stream(objects.get(Number(ref[1]))),map=new Map();
   for(const b of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))for(const x of b[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi))map.set(parseInt(x[1],16),unicode(x[2]));
   for(const b of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g))for(const x of b[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*(?:<([0-9a-f]+)>|\[([^\]]+)\])/gi)){
     const start=parseInt(x[1],16),end=parseInt(x[2],16);
     if(x[3]){const base=parseInt(x[3],16);for(let i=start;i<=end;i++)map.set(i,String.fromCodePoint(base+i-start));}
     else {const arr=Array.from(x[4].matchAll(/<([0-9a-f]+)>/gi),y=>unicode(y[1]));for(let i=start;i<=end;i++)map.set(i,arr[i-start]||'');}
   }
   fonts.set(m[1],map);
 }
 let result='';
 for(const obj of objects.values()){
   let data;try{data=stream(obj)}catch{continue;}if(!data.includes(' Tf')||!data.includes('BT'))continue;
   let font;
   for(const m of data.matchAll(/\/(F\d+)\s+[-\d.]+\s+Tf|<([0-9a-f]+)>\s*Tj|\[([^\]]+)\]\s*TJ/gi)){
     if(m[1]){font=fonts.get(m[1]);continue;}
     const codes=m[2]?[m[2]]:Array.from(m[3].matchAll(/<([0-9a-f]+)>/gi),x=>x[1]);
     if(font)for(const hex of codes)for(const glyph of hex.match(/.{4}/g)||[])result+=font.get(parseInt(glyph,16))||'';
   }
 }
 return result;
}
async function printFixture(t,selector,expectedCards,expectedPages,label){
 await ev(t,"window.printCalls=0; window.print=()=>{window.printCalls++};document.querySelector("+JSON.stringify(selector)+").click()");
 await until(()=>ev(t,"window.printCalls===1"));
 // print() has already returned, but asynchronous preview still requires the exact passwords.
 const observed=await ev(t,"JSON.stringify(Array.from(document.querySelectorAll('.credential-print-sheet .credential-card')).map(x=>({username:x.querySelector('.credential-login').textContent,password:x.querySelector('.credential-secret').textContent})).sort((a,b)=>a.username.localeCompare(b.username)))");
 ck(observed===JSON.stringify(expectedCards.slice().sort((a,b)=>a.username.localeCompare(b.username))),label+' exact passwords retained after print() returns');
 ck(await ev(t,"getComputedStyle(document.querySelector('.credential-print-sheet')).display==='none' && Array.from(document.querySelectorAll('.credential-backdrop .credential-secret')).every(x=>!/[A-Za-z0-9]/.test(x.textContent))"),label+' normal preview remains masked');
 const pdf=await call('Page.printToPDF',{preferCSSPageSize:true,printBackground:true},t);
 const pageCount=(Buffer.from(pdf.data,'base64').toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length;
 ck(pageCount===expectedPages,label+' rendered PDF page count',String(pageCount));
 const printed=renderedPdfText(pdf);
 ck(expectedCards.every(c=>printed.includes(c.username)&&printed.includes(c.password)),label+' exact login and password present in PDF text');
 // Chromium fires afterprint; explicitly dispatch as cancellation lifecycle fallback in this synthetic test.
 await ev(t,"window.dispatchEvent(new Event('afterprint'))");
 ck(await ev(t,"!document.querySelector('.credential-print-sheet')&&!document.body.classList.contains('printing-credential') && !document.querySelector("+JSON.stringify(selector)+").disabled"),label+' temporary print data removed after preview');
}

async function main(){
 await boot();let A=await login('admin'),T=await login('teacher4'),S=await login('student3'),P=await login('parent3');
 const records=[],passes=new Set(),names=new Set();
 for(const [role,plural,fields] of [
 ['teacher','teachers',{first_name:'Test',last_name:'Teacher',phone:'+998000000001',salary:0,students_count:0}],
 ['student','students',{first_name:'Test',last_name:'Student',group_name:'Synthetic Group',teacher_id:4}],
 ['parent','parents',{first_name:'Test',last_name:'Parent',student_ids:[3]}]]){
   for(let i=0;i<(role==='student'?7:3);i++){
     const createFields={...fields};if(role==='teacher'){if(i===0)delete createFields.students_count;else if(i===1)createFields.students_count='';else createFields.students_count=15;}
     const r=await req('/api/admin/'+plural,A,'POST',{...createFields,password:'Ignored-Password',username:'Ignored-ID',student_code:'Ignored-ID',teacher_code:'Ignored-ID'});
     ck(r.status===201,role+' generated account created');
     if(r.status!==201)continue;
     const obj=r.j[role],pass=r.j.password,username=obj.username;
     if(role==='teacher')ck(obj.students_count===(i===2?15:0),'teacher optional count on create');
     ck(/^(ST|TC|PR)[A-Z2-9]{4}$/.test(username)&&!names.has(username),role+' unique short username');names.add(username);
     ck(/^[A-Za-z2-9]{7}$/.test(pass)&&!passes.has(pass),role+' unique password');passes.add(pass);
     const loginR=await req('/api/login',null,'POST',{role,username,password:pass});ck(loginR.status===200,role+' generated login works');
     const u='/api/admin/access-card/'+role+'/'+obj.id,card=await req(u,A);
     ck(card.status===200&&card.j.available&&card.j.password===pass&&card.j.qr.startsWith('data:image/png;base64,')&&card.headers.get('cache-control').includes('no-store'),role+' admin can reveal/print');
     ck((await req(u,loginR.cookie)).status===403,role+' cannot reveal own password via admin route');
     ck((await req('/api/settings/password',loginR.cookie,'POST',{current_password:pass,new_password:'Ignored-new-pass'})).status===403,role+' cannot change password');
     const list=await req('/api/admin/'+plural,A);ck(!JSON.stringify(list.j).includes(pass),role+' list has no plaintext password');
     const edit=await req('/api/admin/'+plural+'/'+obj.id,A,'PUT',{...fields,username:'NEW-ID',student_code:'NEW-ID',teacher_code:'NEW-ID',password:'New-Manual-Pass'});ck(edit.status===200&&edit.j[role].username===username,role+' edit preserves login');
     ck((await req(u,A)).j.password===pass,role+' edits preserve password');
     if(role==='teacher'&&i===0){
       const updated=await req('/api/admin/teachers/'+obj.id,A,'PUT',{...fields,students_count:24});ck(updated.status===200&&updated.j.teacher.students_count===24,'teacher count can be added later');
       const {students_count,...omitted}=fields;
       const preserved=await req('/api/admin/teachers/'+obj.id,A,'PUT',omitted);ck(preserved.status===200&&preserved.j.teacher.students_count===24,'omitted count preserves previous value');
       const blank=await req('/api/admin/teachers/'+obj.id,A,'PUT',{...omitted,students_count:''});ck(blank.status===200&&blank.j.teacher.students_count===24,'blank edit preserves previous value');
       for(const invalid of [-1,1.5,'xyz',true,2147483648])ck((await req('/api/admin/teachers/'+obj.id,A,'PUT',{...fields,students_count:invalid})).status===400,'invalid count rejected');
       ck((await req('/api/admin/teachers/'+obj.id,A,'PUT',{...fields,students_count:0})).j.teacher.students_count===0,'explicit zero accepted');
     }
     records.push({role,plural,id:obj.id,username,pass,url:u,session:loginR.cookie});
   }
 }
 ck((await req('/api/admin/access-card/student/3',A)).j.available===false,'legacy password cannot be recovered');
 ck((await req('/api/admin/access-card/student/3',null)).status===401,'unauthenticated card blocked');
 ck((await req('/api/admin/access-card/admin/1',A)).status===404,'admin password not retrievable');
 const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync(file,{readOnly:true});
 const dumped=JSON.stringify(db.prepare('SELECT * FROM managed_credentials').all());
 ck(records.every(x=>!dumped.includes(x.pass)),'vault contains no plaintext credentials');ck(db.prepare('SELECT COUNT(*) n FROM issued_password_history').get().n===records.length,'unique password history');db.close();
 await stop();await boot();A=await login('admin');
 for(const rec of records)ck((await req(rec.url,A)).j.password===rec.pass,rec.role+' password persists after restart');
 const target=records.find(r=>r.role==='student');const logged=await req('/api/login',null,'POST',{role:target.role,username:target.username,password:target.pass});
 const reset=await req('/api/admin/students/'+target.id+'/password',A,'POST',{password:target.pass});
 ck(reset.status===200&&reset.j.password.length===7&&reset.j.password!==target.pass&&!passes.has(reset.j.password),'reset generates new unique password');
 ck((await req('/api/me',logged.cookie)).status===401,'reset invalidates old session');
 ck((await req(target.url,A)).j.password===reset.j.password,'new password can be reprinted');
 await initChrome();
 for(const role of ['teacher','student','parent']){
   const rec=records.find(r=>r.role===role);const {t,browserContextId}=await tab(A,'/admin/'+rec.plural);
   await until(()=>ev(t,"!!document.querySelector('button[data-action=show-credential][data-id=\""+rec.id+"\"]')"));
   const disabled=await ev(t,role==='parent'?"document.querySelector('#pUsername').disabled":"document.querySelector('#"+(role==='student'?'stu':'tch')+"-id').readOnly && document.querySelector('#"+(role==='student'?'stu':'tch')+"-pass').disabled");
   ck(disabled,role+' form login/password automatic');
   await ev(t,"document.querySelector('button[data-action=show-credential][data-id=\""+rec.id+"\"]').click()");
   await until(()=>ev(t,"!!document.querySelector('.credential-card') && document.querySelector('.credential-qr').naturalWidth>0"));
   const expected=role==='student'?reset.j.password:rec.pass;
   ck(await ev(t,"document.querySelector('.credential-secret').textContent === "+JSON.stringify(expected)),role+' eye shows correct password');
   ck(await ev(t,"document.querySelector('.credential-login').textContent === "+JSON.stringify(rec.username)),role+' card ID correct');
   ck(await ev(t,"document.querySelector('.credential-eye').click();document.querySelector('.credential-secret').textContent.includes('•')"),role+' eye hides');
   await printFixture(t,'.credential-print',[{username:rec.username,password:expected}],1,role+' single print');

   await ev(t,"document.querySelector('.credential-close').click()");
   const selected=records.filter(x=>x.role===role).slice(0,2);
   const expectedBulk=selected.map(x=>({username:x.username,password:x.id===target.id&&x.role==='student'?reset.j.password:x.pass}));
   ck(await ev(t,"document.querySelector('.bulk-card-print').disabled"),role+' bulk button disabled without selection');
   await ev(t,"document.querySelector('.bulk-select-all').click()");
   ck(await ev(t,"Array.from(document.querySelectorAll('.bulk-card-check')).every(x=>x.checked)"),role+' select all visible rows');
   await ev(t,"document.querySelector('.bulk-select-all').click()");
   await ev(t,"("+JSON.stringify(selected.map(x=>String(x.id)))+").forEach(id=>document.querySelector('.bulk-card-check[value=\"'+id+'\"]').click())");
   ck(await ev(t,"document.querySelector('.bulk-card-count').textContent==='2 ta tanlandi'"),role+' selected count');
   await ev(t,"document.querySelector('.bulk-card-print').click()");
   await until(()=>ev(t,"!!document.querySelector('.credential-bulk-print')&&!document.querySelector('.credential-bulk-print').disabled"),30000);
   ck(await ev(t,"document.querySelectorAll('.credential-bulk-page .credential-card').length===2 && Array.from(document.querySelectorAll('.credential-bulk-page .credential-secret')).every(x=>!/[A-Za-z0-9]/.test(x.textContent))"),role+' bulk preview two masked cards');
   await printFixture(t,'.credential-bulk-print',expectedBulk,1,role+' bulk print');
   await ev(t,"document.querySelector('.credential-close').click()");


   if(role==='teacher'){
     ck(await ev(t,"document.querySelector('#tch-students').value==='' && !document.querySelector('#tch-students').required"),'teacher UI count optional');
     await ev(t,"document.querySelector('#tch-name').value='UIOptional';document.querySelector('#tch-surname').value='Teacher';document.querySelector('#tch-phone').value='+998000000009';document.querySelector('#tch-salary').value='0';document.querySelector('#teacherSubmitBtn').click()");
     await until(()=>ev(t,"!!document.querySelector('.credential-card')"),20000);
     const list=await req('/api/admin/teachers',A);const createdTeacher=list.j.teachers.find(x=>x.first_name==='UIOptional');ck(createdTeacher&&createdTeacher.students_count===0,'teacher UI saves empty count as zero');
     await ev(t,"document.querySelector('.credential-close').click();document.querySelector('button[data-action=edit][data-id=\\\""+createdTeacher.id+"\\\"]').click();document.querySelector('#tch-students').value='18';document.querySelector('#teacherSubmitBtn').click()");
     await until(async()=>{const result=await req('/api/admin/teachers',A);return result.j.teachers.find(x=>x.id===createdTeacher.id)?.students_count===18;});
     ck(true,'teacher UI edit saves new count');
   }
   if(role==='student'){
     await ev(t,"document.querySelector('.bulk-select-all').click()");
     await ev(t,"document.querySelector('.bulk-card-print').click()");
     await until(()=>ev(t,"!!document.querySelector('.credential-bulk-print')&&!document.querySelector('.credential-bulk-print').disabled"),30000);
     ck(await ev(t,"document.querySelectorAll('.credential-bulk-page').length===2&&document.querySelectorAll('.credential-bulk-page .credential-card').length===7&&document.querySelector('.credential-bulk-note').textContent.includes('olinmadi')"),'seven cards on two sheets; legacy cards skipped');
     await printFixture(t,'.credential-bulk-print',records.filter(x=>x.role==='student').map(x=>({username:x.username,password:x.id===target.id?reset.j.password:x.pass})),2,'seven student cards');
     await ev(t,"document.querySelector('.credential-close').click()");
   }
   await call('Target.disposeBrowserContext',{browserContextId});
   const loginC=await req('/api/login',null,'POST',{role,username:rec.username,password:expected});const n=await tab(loginC.cookie,'/'+role+'/settings');
   ck(await ev(n.t,"!document.querySelector('#passwordForm') && document.body.innerText.includes('administrator')"),role+' password form hidden');
   await call('Target.disposeBrowserContext',{browserContextId:n.browserContextId});
 }
 console.log('CREDENTIAL RESULT '+pass+' pass '+fail+' fail');if(fail)process.exitCode=1;
}
main().catch(e=>{console.log('ERROR',e.stack);process.exitCode=1}).finally(async()=>{try{ws?.close()}catch{}try{chrome?.kill()}catch{}await stop()});
