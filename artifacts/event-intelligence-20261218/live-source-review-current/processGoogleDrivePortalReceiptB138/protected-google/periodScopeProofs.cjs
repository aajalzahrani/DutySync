'use strict';
const {createHash}=require('node:crypto');
const ID=/^[A-Za-z0-9_-]{10,200}$/, HASH=/^[a-f0-9]{64}$/, VER=/^[1-9]\d{0,25}$/, REV=/^[A-Za-z0-9_-]{1,200}$/;
const GLOBAL=new Set(['staff_data','personnel_file']), SCHEDULE=new Set(['cc','gc','ambulatory','admin']);
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
// Change this pin whenever the parser, calendar, classification or semantic hash contract changes.
const CONTRACT='c0e0f3983defd36f366126aebcb2d8024d18f37f6f547abc811b5c4c9bf6373a';
function binding({folder,type,row}){
 if(!ID.test(folder||'')||!ID.test(row?.id||'')||!VER.test(row.version||'')||!REV.test(row.headRevisionId||'')||!HASH.test(row.sha256Checksum||'')||!Number.isSafeInteger(Number(row.size))||Number(row.size)<1||Number(row.size)>16*1024*1024||typeof row.name!=='string'||!row.name||row.name.length>240||!(GLOBAL.has(type)||SCHEDULE.has(type)))throw Error('GOOGLE_SCOPE_PROOF_BINDING_INVALID');
 return {contract:CONTRACT,folder,type,id:row.id,version:row.version,revision:row.headRevisionId,sha256:row.sha256Checksum,size:String(row.size),name:row.name};
}
function validScope(b,s){return s?.type===b.type&&s.fileName===b.name&&HASH.test(s.contentHash||'')&&(GLOBAL.has(b.type)?s.year===null&&s.period===null:Number.isSafeInteger(s.year)&&s.year>=1900&&s.year<=9999&&Number.isSafeInteger(s.period)&&s.period>=1&&s.period<=10);}
function pick(s){return {type:s.type,year:s.year,period:s.period,fileName:s.fileName,contentHash:s.contentHash};}
function matches(b,p){return p?.binding&&Object.keys(b).every(k=>p.binding[k]===b[k])&&validScope(b,p.scope);}
function createPeriodScopeProofs({db,maxWorkbookBytes}){
 if(!Number.isSafeInteger(maxWorkbookBytes)||maxWorkbookBytes<1||maxWorkbookBytes>16*1024*1024)throw Error('GOOGLE_SCOPE_PROOF_LIMIT_INVALID');
 const checked=args=>{const b=binding(args);if(Number(b.size)>maxWorkbookBytes)throw Error('GOOGLE_SCOPE_PROOF_LIMIT');return b;};
 if(!db||typeof db.doc!=='function'||typeof db.runTransaction!=='function')throw Error('GOOGLE_SCOPE_PROOF_STORE_REQUIRED');
 const ref=b=>db.doc('scheduleGoogleWorkbookScopeProofs/'+digest([b.folder,b.id]));
 return Object.freeze({async get(args){const b=checked(args),p=(await ref(b).get()).data();return matches(b,p)?pick(p.scope):null;},async record(args,scope){const b=checked(args);if(!validScope(b,scope))throw Error('GOOGLE_SCOPE_PROOF_INVALID');const value={binding:b,scope:pick(scope)};const doc=ref(b);await db.runTransaction(async tx=>{const p=(await tx.get(doc)).data();if(matches(b,p)){if(JSON.stringify(pick(p.scope))!==JSON.stringify(value.scope))throw Error('GOOGLE_SCOPE_PROOF_CONFLICT');return;}if(p?.binding?.contract===CONTRACT&&VER.test(p.binding.version||'')&&BigInt(p.binding.version)>BigInt(b.version))return;tx.set(doc,value);});}});
}
module.exports={createPeriodScopeProofs,binding,validScope,CONTRACT};
