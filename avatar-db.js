// Private, per-account avatar storage. No public file paths; SQLite persists across restarts.
const { db } = require('./db');
const { randomUUID } = require('node:crypto');
const MAX_BYTES = 1024 * 1024;
const MAX_DIMENSION = 2048;
const PNG_SIGNATURE = Buffer.from([137,80,78,71,13,10,26,10]);

function initAvatars() {
  db.exec(`CREATE TABLE IF NOT EXISTS user_avatars (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    mime_type TEXT NOT NULL CHECK(mime_type IN ('image/png','image/jpeg')),
    content BLOB NOT NULL,
    version TEXT NOT NULL
  )`);
}
function avatarVersion(id) {
  return db.prepare('SELECT version FROM user_avatars WHERE user_id=?').get(id)?.version || null;
}
function pngDimensions(buf) {
  if (buf.length < 45 || !buf.subarray(0,8).equals(PNG_SIGNATURE)) return null;
  let pos=8, w=0, h=0, imageData=false;
  while (pos+12 <= buf.length) {
    const len=buf.readUInt32BE(pos), kind=buf.toString('ascii',pos+4,pos+8);
    if (len > buf.length-pos-12) return null;
    if(pos===8){
      if(kind!=='IHDR'||len!==13) return null;
      w=buf.readUInt32BE(pos+8); h=buf.readUInt32BE(pos+12);
      if(buf[pos+18]!==0||buf[pos+19]!==0||buf[pos+20]>1) return null;
    } else if(kind==='IHDR') return null;
    if(kind==='IDAT'&&len>0) imageData=true;
    if(kind==='IEND') return len===0&&imageData&&pos+12===buf.length ? [w,h] : null;
    pos+=len+12;
  }
  return null;
}
function jpegDimensions(buf) {
  if(buf.length<12||buf[0]!==0xff||buf[1]!==0xd8||buf[buf.length-2]!==0xff||buf[buf.length-1]!==0xd9) return null;
  let i=2, dims=null;
  while(i+4<=buf.length){
    if(buf[i++]!==0xff) return null;
    while(i<buf.length&&buf[i]===0xff)i++;
    if(i>=buf.length) return null;
    const mark=buf[i++];
    if(mark===0xda) return dims && i+2<buf.length ? dims : null;
    if(mark===0xd9||mark===0xd8) return null;
    if(i+2>buf.length) return null;
    const len=buf.readUInt16BE(i);
    if(len<2||i+len>buf.length) return null;
    if([0xc0,0xc1,0xc2].includes(mark)){
      if(len<8) return null;
      dims=[buf.readUInt16BE(i+5),buf.readUInt16BE(i+3)];
    }
    i+=len;
  }
  return null;
}
function decodeAvatar(body) {
  const bad=(message,status=400)=>Object.assign(new Error(message),{status});
  if(!body||typeof body.data_base64!=='string'||!['image/png','image/jpeg'].includes(body.mime_type)){
    throw bad("Faqat PNG yoki JPEG rasm yuklang.");
  }
  if(body.user_id!==undefined||body.id!==undefined) throw bad("Faqat o'z profilingizni o'zgartirishingiz mumkin.",403);
  const str=body.data_base64;
  if(str.length>Math.ceil(MAX_BYTES/3)*4) throw bad("Rasm 1 MB dan katta bo'lmasligi kerak.",413);
  if(!str.length||str.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(str)) throw bad("Rasm ma'lumoti noto'g'ri.");
  const buf=Buffer.from(str,'base64');
  if(buf.length>MAX_BYTES) throw bad("Rasm 1 MB dan katta bo'lmasligi kerak.",413);
  if(buf.toString('base64')!==str) throw bad("Rasm ma'lumoti noto'g'ri.");
  const dims=body.mime_type==='image/png'?pngDimensions(buf):jpegDimensions(buf);
  if(!dims||dims.some(n=>n<1||n>MAX_DIMENSION)) throw bad("Rasm fayli buzilgan yoki o'lchami 2048 piksel chegarasidan oshgan.");
  return {mime:body.mime_type,buf};
}
function registerAvatarRoutes(app, requireAuth) {
  app.get('/api/profile/avatar',requireAuth,(req,res)=>{
    const row=db.prepare('SELECT mime_type,content,version FROM user_avatars WHERE user_id=?').get(req.session.user.id);
    res.set('Cache-Control','private, no-store');
    if(!row||(req.query.v!==undefined&&req.query.v!==row.version)) return res.status(404).json({error:'Profil rasmi topilmadi.'});
    res.set({'Content-Type':row.mime_type,'X-Content-Type-Options':'nosniff','Content-Disposition':'inline','Cross-Origin-Resource-Policy':'same-origin'});
    return res.send(Buffer.from(row.content));
  });
  app.put('/api/profile/avatar',requireAuth,(req,res)=>{
    try{
      const {mime,buf}=decodeAvatar(req.body);
      const version=randomUUID();
      db.prepare('INSERT INTO user_avatars(user_id,mime_type,content,version) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET mime_type=excluded.mime_type,content=excluded.content,version=excluded.version')
        .run(req.session.user.id,mime,buf,version);
      res.set('Cache-Control','no-store');
      return res.json({ok:true,avatar_version:version});
    }catch(err){
      if(err.status)return res.status(err.status).json({error:err.message});
      return res.status(500).json({error:"Profil rasmini saqlab bo'lmadi."});
    }
  });
  app.delete('/api/profile/avatar',requireAuth,(req,res)=>{
    if(req.body?.user_id!==undefined||req.body?.id!==undefined) return res.status(403).json({error:"Faqat o'z profilingizni o'zgartirishingiz mumkin."});
    db.prepare('DELETE FROM user_avatars WHERE user_id=?').run(req.session.user.id);
    res.set('Cache-Control','no-store');
    return res.json({ok:true,avatar_version:null});
  });
}
module.exports={initAvatars,avatarVersion,registerAvatarRoutes,pngDimensions,jpegDimensions};
