// Validate upload contents as well as filename extensions. This is format validation, not antivirus scanning.
const { TextDecoder } = require('node:util');
const { pngDimensions, jpegDimensions } = require('./avatar-db');

function zipEntries(buf) {
  if (buf.length < 22) return null;
  let eocd = -1;
  for (let p = buf.length - 22, end = Math.max(0, buf.length - 65557); p >= end; p--) {
    if (buf.readUInt32LE(p) === 0x06054b50 && p + 22 + buf.readUInt16LE(p+20) === buf.length) { eocd = p; break; }
  }
  if (eocd < 0 || buf.readUInt16LE(eocd+4) || buf.readUInt16LE(eocd+6)) return null;
  const n = buf.readUInt16LE(eocd+10), size = buf.readUInt32LE(eocd+12), offset = buf.readUInt32LE(eocd+16);
  if (n !== buf.readUInt16LE(eocd+8) || n > 10000 || offset+size !== eocd) return null;
  const names = new Set();
  let pos = offset;
  for (let i=0;i<n;i++) {
    if (pos+46>eocd || buf.readUInt32LE(pos)!==0x02014b50) return null;
    const len=buf.readUInt16LE(pos+28), extra=buf.readUInt16LE(pos+30), comment=buf.readUInt16LE(pos+32), local=buf.readUInt32LE(pos+42);
    if (!len || pos+46+len+extra+comment>eocd || local+30>offset || buf.readUInt32LE(local)!==0x04034b50) return null;
    const localNameLen=buf.readUInt16LE(local+26), localExtra=buf.readUInt16LE(local+28), compressed=buf.readUInt32LE(pos+20);
    if (local+30+localNameLen+localExtra+compressed>offset || localNameLen!==len || !buf.subarray(local+30,local+30+len).equals(buf.subarray(pos+46,pos+46+len))) return null;
    const name=buf.toString('utf8',pos+46,pos+46+len).replace(/\\/g,'/');
    if (!name || /^\//.test(name) || /^[A-Za-z]:/.test(name) || name.split('/').includes('..') || name.includes('\0') || names.has(name)) return null;
    names.add(name);pos+=46+len+extra+comment;
  }
  return pos===eocd ? names : null;
}
function validText(buf) {
  try {
    let s;
    if(buf.length>=2 && buf[0]===0xff && buf[1]===0xfe) s=new TextDecoder('utf-16le',{fatal:true}).decode(buf);
    else if(buf.length>=2 && buf[0]===0xfe && buf[1]===0xff) s=new TextDecoder('utf-16be',{fatal:true}).decode(buf);
    else s=new TextDecoder('utf-8',{fatal:true}).decode(buf);
    // Reject binary/control characters; tabs and line endings are normal text.
    return s.length>0 && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(s);
  } catch (_) { return false; }
}
function validUploadFormat(buf, ext) {
  if (!Buffer.isBuffer(buf) || !buf.length) return false;
  if (ext === '.pdf') return /^%PDF-(?:1\.[0-7]|2\.0)(?:\r|\n)/.test(buf.toString('latin1',0,20)) &&
    /%%EOF[\x00\t\r\n ]*$/.test(buf.toString('latin1',Math.max(0,buf.length-1024)));
  if (ext === '.png') return Boolean(pngDimensions(buf));
  if (ext === '.jpg' || ext === '.jpeg') return Boolean(jpegDimensions(buf));
  if (ext === '.txt' || ext === '.csv') return validText(buf);
  if (['.zip','.docx','.xlsx'].includes(ext)) {
    const entries=zipEntries(buf);
    if (!entries) return false;
    if(ext==='.zip') return true;
    if(!entries.has('[Content_Types].xml')||!entries.has('_rels/.rels')) return false;
    return ext==='.docx'?entries.has('word/document.xml'):entries.has('xl/workbook.xml');
  }
  if (ext === '.doc' || ext === '.xls') {
    const sig=Buffer.from('d0cf11e0a1b11ae1','hex');
    if(buf.length<512||!buf.subarray(0,8).equals(sig)||buf.readUInt16LE(28)!==0xfffe) return false;
    const shift=buf.readUInt16LE(30);
    if (![9,12].includes(shift)||buf.length % (1<<shift)!==0) return false;
    const names=ext==='.doc'?['WordDocument']:['Workbook','Book'];
    return names.some(n=>buf.includes(Buffer.from(n+'\0','utf16le')));
  }
  return false;
}
module.exports={validUploadFormat};
