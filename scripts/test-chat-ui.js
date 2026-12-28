const fs=require('fs'),path=require('path'),os=require('os'),{spawn}=require('child_process'),assert=require('node:assert/strict');
const dir=path.resolve(__dirname,'..','data','backups'),id=Date.now(),file=path.join(dir,'_dot-chat-ui-'+id+'.db');
const {USERS,TEST_SESSION_SECRET}=require('./test-fixtures');
require('./synthetic-db').createSyntheticDb(file);
const env={...process.env,ELITE_CREDENTIAL_KEY:TEST_SESSION_SECRET,ELITE_DB_PATH:file,ELITE_UPLOAD_DIR:path.join(dir,'_dot-chat-ui-uploads-'+id),SESSION_SECRET:TEST_SESSION_SECRET,ELITE_DOTENV_FILE:path.join(dir,'__no-env-file__')};delete env.RENDER;delete env.NODE_ENV;delete env.ELITE_DATABASE_URL;delete env.ELITE_PGLITE_PATH;delete env.ELITE_REQUIRE_POSTGRES;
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
async function initChrome(){prof=fs.mkdtempSync(path.join(os.tmpdir(),'elite-chat-ui-'));chrome=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-sync','--user-data-dir='+prof,'about:blank'],{stdio:'ignore',windowsHide:true});let lines=await until(()=>{let p=path.join(prof,'DevToolsActivePort');return fs.existsSync(p)&&fs.readFileSync(p,'utf8').trim().split(/\r?\n/)});ws=new WebSocket('ws://127.0.0.1:'+lines[0]+lines[1]);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j});ws.onmessage=e=>{let m=JSON.parse(e.data),x=pending.get(m.id);if(x){pending.delete(m.id);clearTimeout(x.t);m.error?x.reject(Error(m.error.message)):x.resolve(m.result)}}}

async function tab(c,route){let{browserContextId}=await call('Target.createBrowserContext');let{targetId}=await call('Target.createTarget',{url:'about:blank',browserContextId});let{sessionId:t}=await call('Target.attachToTarget',{targetId,flatten:true});await call('Page.enable',{},t);await call('Network.enable',{},t);await call('Runtime.enable',{},t);await call('Network.setCookie',{name:c.split('=')[0],value:c.slice(c.indexOf('=')+1),url:base},t);await call('Page.navigate',{url:base+route},t);await until(()=>ev(t,"Boolean(window.ELITE?.me) && document.body.innerText.length > 10"));return{t,browserContextId}}


async function main(){
 await boot();
 const T=await login('teacher4'), P=await login('parent3');
 for(let i=0;i<14;i++){
   const r=await req('/api/messages/4/3',T,'POST',{body:'Synthetic history '+i+' '.repeat(3)+'A'.repeat(30)});
   assert.equal(r.status,201);
 }
 await initChrome();
 const teacher=await tab(T,'/teacher/messages'),parent=await tab(P,'/parent/messages');
 const t=teacher.t,p=parent.t;
 await call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false},t);
 await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true},p);
 for(const session of [t,p]) await until(()=>ev(session,"document.getElementById('chatConnStatus')?.textContent==='Jonli ulanish' && document.querySelectorAll('.chat-bubble').length>=14"));
 await sleep(500);
 const monitor="window.chatRefs={main:document.querySelector('.chat-main'),sidebar:document.querySelector('.chat-sidebar'),history:document.querySelector('#chatHistory'),form:document.querySelector('#chatForm'),input:document.querySelector('#chatInput')};window.chatStable=()=>Object.values(chatRefs).every(x=>x.isConnected);chatRefs.input.focus();window.formY=chatRefs.form.getBoundingClientRect().y+window.scrollY;window.scrollY0=window.scrollY;window.animations=0;chatRefs.main.addEventListener('animationstart',()=>animations++);";
 await ev(t,monitor+"chatRefs.input.value='Synthetic send test';chatRefs.input.dispatchEvent(new Event('input',{bubbles:true}));chatRefs.form.requestSubmit();");
 await ev(p,monitor+"chatRefs.history.scrollTop=20;chatRefs.input.value='draft preserved';chatRefs.input.dispatchEvent(new Event('input',{bubbles:true}));chatRefs.input.setSelectionRange(2,7);window.scrollTop0=chatRefs.history.scrollTop;");
 await until(()=>ev(t,"document.querySelector('#chatInput').value===''&&document.querySelectorAll('.chat-bubble').length===15&&!document.querySelector('#chatForm button').disabled"));
 await until(()=>ev(p,"document.querySelectorAll('.chat-bubble').length===15"));
 await sleep(700);
 for(const session of [t,p]){
   ck(await ev(session,"chatStable()"),'panel, history, composer and input remain mounted');
   ck(await ev(session,"Math.abs(chatRefs.form.getBoundingClientRect().y+window.scrollY-formY)<1&&animations===0&&getComputedStyle(chatRefs.main).animationName==='none'"),'composer position stable; no panel animation replay',JSON.stringify(await ev(session,"({before:formY,after:chatRefs.form.getBoundingClientRect().y+window.scrollY,animations,animation:getComputedStyle(chatRefs.main).animationName})")));
   ck(await ev(session,"document.querySelectorAll('.chat-bubble').length===15"),'single message with no SSE duplicate');
 }
 ck(await ev(t,"Math.abs(chatRefs.history.scrollHeight-chatRefs.history.clientHeight-chatRefs.history.scrollTop)<2"),'sender stays at most recent message');
 ck(await ev(p,"chatRefs.input.value==='draft preserved'&&document.activeElement===chatRefs.input&&chatRefs.input.selectionStart===2&&chatRefs.input.selectionEnd===7"),'recipient draft, focus and caret selection preserved');
 ck(await ev(p,"Math.abs(chatRefs.history.scrollTop-scrollTop0)<2"),'recipient reading older messages keeps scroll');
 await ev(p,"chatRefs.input.value='Synthetic reply';chatRefs.input.dispatchEvent(new Event('input',{bubbles:true}));chatRefs.form.requestSubmit()");
 await until(()=>ev(t,"document.querySelectorAll('.chat-bubble').length===16"));
 await until(()=>ev(p,"document.querySelectorAll('.chat-bubble').length===16&&!document.querySelector('#chatForm button').disabled"));
 await sleep(500);
 ck(await ev(t,"chatStable()&&animations===0"),'teacher receives reply without rebuilding');
 ck(await ev(p,"chatStable()&&animations===0"),'parent sends reply without rebuilding');
 ck(await ev(p,"Math.abs(chatRefs.history.scrollHeight-chatRefs.history.clientHeight-chatRefs.history.scrollTop)<2"),'parent scrolls to sent reply');
 await call('Target.disposeBrowserContext',{browserContextId:teacher.browserContextId});
 await call('Target.disposeBrowserContext',{browserContextId:parent.browserContextId});
 console.log('CHAT UI RESULT '+pass+' pass '+fail+' fail');if(fail)process.exitCode=1;
}
main().catch(e=>{console.log('ERROR',e.stack);process.exitCode=1}).finally(async()=>{try{ws?.close()}catch{}try{chrome?.kill()}catch{}await stop()});
