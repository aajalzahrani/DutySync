"use strict";
const crypto=require("node:crypto");
const TTL_MS=30*60*1000;
function invalid(){const e=new Error('invalid-argument');e.code='invalid-argument';throw e;}
function keyBytes(value){
  const key=Buffer.isBuffer(value)?value:typeof value==='string'&&/^[a-fA-F0-9]{64}$/.test(value)?Buffer.from(value,'hex'):null;
  if(!key||key.length!==32){const e=new Error('history_cursor_key_unavailable');e.code='unavailable';throw e;}
  return key;
}
function binding(reader){return crypto.createHash('sha256').update(JSON.stringify([
  reader.uid,reader.documentId,reader.exactId,reader.legacyId,reader.legacyUnique,
])).digest('hex');}
function seal(cursor,reader,secret,now){
  const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',keyBytes(secret),iv);
  cipher.setAAD(Buffer.from('DutySync:notification-history:v1'));
  const body=Buffer.from(JSON.stringify({v:1,binding:binding(reader),expiresAt:now+TTL_MS,cursor}));
  const encrypted=Buffer.concat([cipher.update(body),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),encrypted]).toString('base64url');
}
function open(token,reader,secret,now){
  if(typeof token!=='string'||token.length>4096||!/^[A-Za-z0-9_-]+$/.test(token))invalid();
  try{
    const data=Buffer.from(token,'base64url');if(data.length<29)invalid();
    const decipher=crypto.createDecipheriv('aes-256-gcm',keyBytes(secret),data.subarray(0,12));
    decipher.setAAD(Buffer.from('DutySync:notification-history:v1'));decipher.setAuthTag(data.subarray(12,28));
    const body=JSON.parse(Buffer.concat([decipher.update(data.subarray(28)),decipher.final()]).toString('utf8'));
    if(body.v!==1||body.binding!==binding(reader)||!Number.isSafeInteger(body.expiresAt)||now>=body.expiresAt||body.expiresAt>now+TTL_MS)invalid();
    return body.cursor;
  }catch{invalid();}
}
module.exports={TTL_MS,keyBytes,seal,open};
