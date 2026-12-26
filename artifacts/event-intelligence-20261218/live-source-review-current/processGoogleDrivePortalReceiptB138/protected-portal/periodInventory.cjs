'use strict';
const {createHash}=require('node:crypto');
const ID=/^[A-Za-z0-9_-]{10,200}$/, HASH=/^[a-f0-9]{64}$/;
const MIME='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
function need(ok,code){if(!ok)throw Error(code);}
function scopeEqual(a,b){return a?.type===b?.type&&a?.year===b?.year&&a?.period===b?.period;}
// All folder entries are included: a colliding name or a changed directory
// membership cannot be silently ignored by the server's write plan.
function snapshot(rows,folder){
 need(Array.isArray(rows)&&ID.test(folder||''),'GOOGLE_INVENTORY_INVALID');
 const seen=new Set();
 const fields=rows.map(r=>{
  need(ID.test(r?.id||'')&&!seen.has(r.id)&&typeof r.name==='string'&&typeof r.mimeType==='string'&&r.trashed===false&&r.parents?.length===1&&r.parents[0]===folder&&typeof r.version==='string','GOOGLE_INVENTORY_INVALID');
  seen.add(r.id);
  return [r.id,r.name,r.mimeType,r.parents,r.trashed,r.version,r.headRevisionId??r.revision??null,r.sha256Checksum??null,r.size??null];
 }).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
 return createHash('sha256').update(JSON.stringify(fields)).digest('hex');
}
async function inspectPeriodInventory({folder,type,list,readVerified,resolve,classify,scopeProofs=null,validateMetadata=null}){
 const entries=await list();const pin=snapshot(entries,folder), rows=[];
 for(const row of entries){
  if(row.mimeType!==MIME||! /\.xlsx$/i.test(row.name)||row.name.startsWith('~$')||classify({fileName:row.name}).rosterType!==type){rows.push(row);continue;}
  need(HASH.test(row.sha256Checksum||'')&&typeof row.headRevisionId==='string'&&row.headRevisionId.length>0,'GOOGLE_FILE_INTEGRITY');
  if(validateMetadata)validateMetadata(row);
  const binding={folder,type,row};
  let scope=scopeProofs?await scopeProofs.get(binding):null;
  if(!scope){
   const bytes=await readVerified(row);
   need(Buffer.isBuffer(bytes)&&createHash('sha256').update(bytes).digest('hex')===row.sha256Checksum,'GOOGLE_MEDIA_HASH');
   scope=await resolve({fileName:row.name,bytes});
   need(scope?.type===type&&HASH.test(scope.contentHash||''),'GOOGLE_WORKBOOK_SCOPE_UNVERIFIED');
   if(scopeProofs)await scopeProofs.record(binding,scope);
  }
  need(scope?.type===type&&HASH.test(scope.contentHash||'')&&(!scopeProofs||scope.fileName===row.name),'GOOGLE_WORKBOOK_SCOPE_UNVERIFIED');
  rows.push({...row,revision:row.headRevisionId,verified:{...scope,revision:row.headRevisionId,version:row.version,fileName:row.name}});
 }
 need(snapshot(await list(),folder)===pin,'GOOGLE_INVENTORY_CHANGED');
 return {folderId:folder,complete:true,inventory:rows,inventoryDigest:pin};
}
function selectScope(rows,scope){
 const matching=rows.filter(row=>row.verified&&scopeEqual(row.verified,scope));
 need(matching.length<=1,'GOOGLE_MULTIPLE_FILES_SAME_SCOPE');
 if(!matching.length)throw Error('GOOGLE_FILE_NOT_FOUND');return matching[0];
}
module.exports={inspectPeriodInventory,selectScope,snapshot,scopeEqual};
