const fs=require('fs'),path=require('path'),os=require('os'),{spawn}=require('child_process'),assert=require('node:assert/strict');
const dir=path.resolve(__dirname,'..','data','backups'),id=Date.now(),file=path.join(dir,'_dot-mobile-ui-'+id+'.db');
const {USERS,TEST_SESSION_SECRET}=require('./test-fixtures');
for(const k of ['RENDER','NODE_ENV','ELITE_DATABASE_URL','ELITE_PGLITE_PATH','ELITE_REQUIRE_POSTGRES'])delete process.env[k];
process.env.ELITE_DOTENV_FILE=path.join(dir,'__no-env-file__');
require('./synthetic-db').createSyntheticDb(file);
const env={...process.env,ELITE_CREDENTIAL_KEY:TEST_SESSION_SECRET,ELITE_DB_PATH:file,ELITE_UPLOAD_DIR:path.join(dir,'_dot-mobile-ui-uploads-'+id),SESSION_SECRET:TEST_SESSION_SECRET,ELITE_DOTENV_FILE:path.join(dir,'__no-env-file__')};delete env.RENDER;delete env.NODE_ENV;delete env.ELITE_DATABASE_URL;delete env.ELITE_PGLITE_PATH;delete env.ELITE_REQUIRE_POSTGRES;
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
async function initChrome(){prof=fs.mkdtempSync(path.join(os.tmpdir(),'elite-mobile-ui-'));chrome=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-sync','--user-data-dir='+prof,'about:blank'],{stdio:'ignore',windowsHide:true});let lines=await until(()=>{let p=path.join(prof,'DevToolsActivePort');return fs.existsSync(p)&&fs.readFileSync(p,'utf8').trim().split(/\r?\n/)});ws=new WebSocket('ws://127.0.0.1:'+lines[0]+lines[1]);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j});ws.onmessage=e=>{let m=JSON.parse(e.data),x=pending.get(m.id);if(x){pending.delete(m.id);clearTimeout(x.t);m.error?x.reject(Error(m.error.message)):x.resolve(m.result)}}}

async function tab(c,route){let{browserContextId}=await call('Target.createBrowserContext');let{targetId}=await call('Target.createTarget',{url:'about:blank',browserContextId});let{sessionId:t}=await call('Target.attachToTarget',{targetId,flatten:true});await call('Page.enable',{},t);await call('Network.enable',{},t);await call('Runtime.enable',{},t);await call('Network.setCookie',{name:c.split('=')[0],value:c.slice(c.indexOf('=')+1),url:base},t);await call('Page.navigate',{url:base+route},t);await until(()=>ev(t,"Boolean(window.ELITE?.me) && document.body.innerText.length > 10"));return{t,browserContextId}}



async function size(t,w,h=844){await call('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:w<=650},t);await sleep(300);}
async function touch(t,selector){
 const q=JSON.stringify(selector);
 await ev(t,"(()=>{const e=document.querySelector("+q+");if(!e)throw Error('missing selector');e.scrollIntoView({block:'center',behavior:'instant'});})()");
 // Wait for dynamic table labels/layout and scrolling to settle before dispatching real touch.
 await sleep(250);
 const point=await until(()=>ev(t,"(()=>{const e=document.querySelector("+q+");if(!e)return null;const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,h=document.elementFromPoint(x,y);return h&&(e===h||e.contains(h))?{x,y}:null})()"));
 await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]},t);
 await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]},t);await sleep(180);
}
function inViewport(selector){return "(()=>{const r=document.querySelector("+JSON.stringify(selector)+").getBoundingClientRect();return r.width>0&&r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1})()";}
async function main(){
 await boot();const A=await login('admin'),T=await login('teacher4'),P=await login('parent3');
 const recordIds=[];
 for(let i=0;i<2;i++){const r=await req('/api/admin/students',A,'POST',{first_name:'Mobile',last_name:'Sample'+i,group_name:'SYNTH-GURUH-2',teacher_id:4});assert.equal(r.status,201);recordIds.push(r.j.student.id);}
 await initChrome();
 const a=await tab(A,'/admin/students'),t=a.t;
 await until(()=>ev(t,"document.querySelectorAll('.bulk-card-check').length===4&&!!document.querySelector('.mobile-card-table')"));
 await size(t,320);
 ck(await ev(t,"getComputedStyle(document.querySelector('.mobile-card-table')).display==='block'&&document.querySelectorAll('td[data-mobile-label]').length>12"),'mobile rows become labeled cards');
 ck(await ev(t,"document.documentElement.scrollWidth===320"),'mobile card list fits 320px');
 await touch(t,'.bulk-select-all');
 ck(await ev(t,"Array.from(document.querySelectorAll('.bulk-card-check')).every(e=>e.checked)&&!document.querySelector('.bulk-card-print').disabled"),'mobile select all reacts to touch');
 await touch(t,'.bulk-card-print');
 await until(()=>ev(t,"document.querySelectorAll('.credential-bulk-page .credential-card').length===2"));
 ck(await ev(t,inViewport('.credential-modal')),'mobile bulk preview entirely inside viewport');
 ck(await ev(t,"Array.from(document.querySelectorAll('.credential-bulk-page .credential-secret')).every(e=>!/[a-zA-Z0-9]/.test(e.textContent))"),'bulk mobile passwords masked');
 await touch(t,'.credential-close');
 await until(()=>ev(t,"!document.querySelector('.credential-backdrop')"));
 const filter="(()=>{let e=document.querySelector('#topbarSearch');e.value='Mobile Sample0';e.dispatchEvent(new Event('input',{bubbles:true}));return true})()";
 await ev(t,filter);
 await until(()=>ev(t,"document.querySelectorAll('.bulk-card-check').length===1"));
 ck(await ev(t,"document.querySelector('.bulk-card-check').value==="+JSON.stringify(String(recordIds[0]))),'mobile search narrows original account list');
 await ev(t,"document.querySelector('#topbarSearch').value='';document.querySelector('#topbarSearch').dispatchEvent(new Event('input',{bubbles:true}))");
 await until(()=>ev(t,"document.querySelectorAll('.bulk-card-check').length===4"));
 await touch(t,'[data-action="edit"][data-id="'+recordIds[0]+'"]');
 await until(()=>ev(t,"document.querySelector('#stu-name').value==='Mobile'&&document.querySelector('#stu-surname').value==='Sample0'"));
 ck(await ev(t,"document.querySelector('#stu-name').value==='Mobile'&&document.querySelector('#stu-surname').value==='Sample0'"),'mobile table action opens existing edit form');
 await size(t,768,900);
 ck(await ev(t,"document.documentElement.scrollWidth===document.documentElement.clientWidth&&getComputedStyle(document.querySelector('.menu-toggle')).display!=='none'"),'tablet page fits with drawer');
 await touch(t,'.menu-toggle');
 ck(await ev(t,"document.querySelector('.sidebar').classList.contains('open')"),'tablet drawer opens');
 await touch(t,'.sidebar-close');
 await size(t,1280,900);
 ck(await ev(t,"getComputedStyle(document.querySelector('.mobile-card-table')).display==='table'"),'desktop retains native table layout');
 await size(t,390);
 await ev(t,"let e=document.querySelector('#topbarSearch');e.value='sozlamalar';e.dispatchEvent(new Event('input',{bubbles:true}))");
 ck(await ev(t,"!!document.querySelector('.elite-search-menu a[href=\"/admin/settings\"]')&&!document.querySelector('.elite-search-menu').hidden"),'search offers actual settings navigation');
 await touch(t,'.elite-search-menu a[href="/admin/settings"]');
 await until(()=>ev(t,"location.pathname==='/admin/settings'&&!!document.querySelector('button[data-theme=light]')"));
 await touch(t,'button[data-theme="light"]');
 await until(()=>ev(t,"document.documentElement.dataset.theme==='light'"));
 await touch(t,'#notificationBtn');
 ck(await ev(t,inViewport('#notificationsMenu')),'notification popup fits in light theme');
 await call('Target.disposeBrowserContext',{browserContextId:a.browserContextId});
 const group=await tab(A,'/admin/groups'),g=group.t;
 await size(g,320);await until(()=>ev(g,"document.querySelectorAll('.mobile-card-table tbody tr').length===2"));
 await ev(g,"let e=document.querySelector('#topbarSearch');e.value='SYNTH-GURUH-1';e.dispatchEvent(new Event('input',{bubbles:true}))");
 ck(await ev(g,"document.querySelectorAll('tbody tr[data-elite-search-hidden]').length===1"),'dynamic page query filters group cards');
 await call('Target.disposeBrowserContext',{browserContextId:group.browserContextId});
 for(const [role,c] of [['teacher',T],['parent',P]]){
   const x=await tab(c,'/'+role+'/messages'),m=x.t;
   await size(m,390);await until(()=>ev(m,"!!document.querySelector('#chatInput')"));
   ck(await ev(m,inViewport('#chatForm')),'mobile chat composer visible '+role);
   ck(await ev(m,"Math.abs(document.querySelector('.chat-main').getBoundingClientRect().width-document.querySelector('.chat-layout').getBoundingClientRect().width)<2"),'mobile chat uses full content width '+role);
   await ev(m,"let e=document.querySelector('#chatInput');e.value='Synthetic draft';e.dispatchEvent(new Event('input',{bubbles:true}))");
   await touch(m,'.chat-mobile-back');
   ck(await ev(m,"getComputedStyle(document.querySelector('.chat-sidebar')).display!=='none'&&getComputedStyle(document.querySelector('.chat-main')).display==='none'"),'mobile back shows chat list '+role);
   await touch(m,'.chat-thread');
   ck(await ev(m,"document.querySelector('#chatInput').value==='Synthetic draft'"),'draft preserved when reopening chat '+role);
   await size(m,390,500);
   ck(await ev(m,inViewport('#chatForm')),'composer fits shorter visual viewport '+role);
   await size(m,950,900);
   ck(await ev(m,"document.documentElement.scrollWidth===document.documentElement.clientWidth&&Math.abs(document.querySelector('.chat-main').getBoundingClientRect().width-document.querySelector('.chat-layout').getBoundingClientRect().width)<2"),'tablet chat fits full width '+role);
   await size(m,1280,900);
   ck(await ev(m,"getComputedStyle(document.querySelector('.chat-sidebar')).display!=='none'&&getComputedStyle(document.querySelector('.chat-main')).display!=='none'"),'desktop still shows both chat columns '+role);
   await call('Target.disposeBrowserContext',{browserContextId:x.browserContextId});
 }
 console.log('MOBILE UI RESULT '+pass+' pass '+fail+' fail');if(fail)process.exitCode=1;
}
main().catch(e=>{console.log('ERROR',e.stack);process.exitCode=1}).finally(async()=>{try{ws?.close()}catch{}try{chrome?.kill()}catch{}await stop()});
