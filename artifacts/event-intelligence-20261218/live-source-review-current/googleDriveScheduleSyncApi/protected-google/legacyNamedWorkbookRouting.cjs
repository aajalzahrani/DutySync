'use strict';
// Routing/planning only. Does not perform Drive writes, change the official
// application period, authorize the caller, or grant production activation.
const SCHEDULE=new Set(['cc','gc','ambulatory','admin']);
const GLOBAL=new Set(['staff_data','personnel_file']);
const MIME='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const ID=/^[A-Za-z0-9_-]{10,200}$/;
const HASH=/^[a-f0-9]{64}$/;
const MAX_NAME=240;
function need(ok,code){if(!ok)throw Error(code);}
function validName(name){return typeof name==='string'&&name===name.trim()&&name.length<=MAX_NAME&&/\.xlsx$/i.test(name)&&!name.startsWith('~$')&&!/[\x00-\x1f\x7f/\\]/.test(name)&&!/^(?:\.|DutySync-B138-)/i.test(name);}
function sameScope(a,b){return !!a&&!!b&&a.type===b.type&&a.year===b.year&&a.period===b.period;}
function key(s){
 if(GLOBAL.has(s?.type)&&s.year===null&&s.period===null)return s.type;
 need(SCHEDULE.has(s?.type)&&Number.isSafeInteger(s.year)&&s.year>0&&Number.isSafeInteger(s.period)&&s.period>0,'WORKBOOK_SCOPE_INVALID');
 return s.type+'_'+s.year+'_p'+s.period;
}
function createLegacyNamedWorkbookRouting({classifyOneDriveFile,xlsx,roster,assertOfficialPeriodDates,validateWorkbook,maxWorkbookBytes}){
 need(typeof classifyOneDriveFile==='function'&&typeof xlsx?.read==='function'&&typeof roster?.parseWorkbook==='function'&&typeof roster?.inferRosterTypeFromWorkbook==='function'&&typeof assertOfficialPeriodDates==='function'&&typeof validateWorkbook==='function'&&Number.isSafeInteger(maxWorkbookBytes)&&maxWorkbookBytes>0,'WORKBOOK_ROUTING_CONFIGURATION');
 function classify(name){
  need(validName(name),'WORKBOOK_NAME_INVALID');
  const result=classifyOneDriveFile({fileName:name});
  // A decoded URL/path must not turn into a different basename. Keep the actual
  // supplied filename, not the classifier's normalized/decoded display value.
  let decoded=name;try{decoded=decodeURIComponent(name)}catch(_){}
  need(!/[\x00-\x1f\x7f/\\]/.test(decoded)&&!decoded.startsWith('~$'),'WORKBOOK_NAME_INVALID');
  need(result?.confidence==='filename'&&(SCHEDULE.has(result.rosterType)||GLOBAL.has(result.rosterType)),'WORKBOOK_TYPE_UNSUPPORTED');
  return result.rosterType;
 }
 async function resolve({fileName,bytes}){
  const type=classify(fileName);
  need(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=maxWorkbookBytes,'WORKBOOK_SIZE_INVALID');
  let scope={type,year:null,period:null};
  if(SCHEDULE.has(type)){
   const parsed=xlsx.read(bytes,{type:'buffer'});
   const inferred=roster.inferRosterTypeFromWorkbook(parsed);
   need(!inferred||inferred===type,'WORKBOOK_TYPE_MISMATCH');
   const rows=roster.parseWorkbook(parsed,type,fileName);
   need(Array.isArray(rows)&&rows.length>0,'WORKBOOK_ROWS_REQUIRED');
   const dates=[...new Set(rows.map(r=>String(r.date||'')))].sort();
   const bounds=assertOfficialPeriodDates(dates);
   scope={type,year:bounds.year,period:bounds.period};key(scope);
   need(rows.every(r=>r.period===scope.period&&r.year===scope.year),'WORKBOOK_SCOPE_MISMATCH');
  }
  const result=await validateWorkbook(scope,{fileName,source:'google_drive',rosterType:type,fileContentBase64:bytes.toString('base64')});
  need(result?.valid===true&&sameScope(scope,result)&&HASH.test(result.contentHash||''),'WORKBOOK_CANONICAL_VALIDATION_FAILED');
  return {...scope,key:key(scope),fileName,contentHash:result.contentHash};
 }
 function plan({incoming,inventory,folderId,complete}){
  need(complete===true&&Array.isArray(inventory)&&ID.test(folderId||''),'WORKBOOK_INVENTORY_UNVERIFIED');
  const scope=incoming;key(scope);need(classify(incoming.fileName)===scope.type&&HASH.test(incoming.contentHash||''),'WORKBOOK_INCOMING_UNVERIFIED');
  const ids=new Set(),candidates=[],names=new Set();
  for(const row of inventory){
   need(ID.test(row?.id||'')&&!ids.has(row.id)&&row.trashed===false&&Array.isArray(row.parents)&&row.parents.length===1&&row.parents[0]===folderId&&typeof row.name==='string','WORKBOOK_INVENTORY_UNVERIFIED');ids.add(row.id);
   names.add(row.name.normalize('NFC').toLowerCase());
   if(row.mimeType!==MIME||row.name.startsWith('~$'))continue;
   let type;
   try{type=classify(row.name)}catch(e){if(e.message==='WORKBOOK_TYPE_UNSUPPORTED')continue;throw e;}
   if(type!==scope.type)continue;
   // Inventory must contain validation for the exact observed content revision.
   need(typeof row.revision==='string'&&row.revision.length>0&&typeof row.version==='string'&&row.version.length>0&&row.verified?.revision===row.revision&&row.verified?.version===row.version&&row.verified.fileName===row.name&&row.verified.type===type&&HASH.test(row.verified.contentHash||''),'WORKBOOK_EXISTING_SCOPE_UNVERIFIED');key(row.verified);
   if(sameScope(row.verified,scope))candidates.push(row);
  }
  need(candidates.length<=1,'WORKBOOK_DUPLICATE_SCOPE');
  if(candidates.length===1){
   const r=candidates[0];
   return {action:r.verified.contentHash===incoming.contentHash?'unchanged':'update_existing',scopeKey:key(scope),fileId:r.id,fileName:r.name,expectedRevision:r.revision,expectedVersion:r.version};
  }
  let name=incoming.fileName;
  if(names.has(name.normalize('NFC').toLowerCase())){
   // Only disambiguate an actual name collision. Do not impose a naming template.
   need(SCHEDULE.has(scope.type),'WORKBOOK_NAME_COLLISION');
   name=name.slice(0,-5)+' (Period '+scope.period+' '+scope.year+').xlsx';
   need(validName(name)&&classify(name)===scope.type&&!names.has(name.normalize('NFC').toLowerCase()),'WORKBOOK_NAME_COLLISION');
  }
  return {action:'create',scopeKey:key(scope),fileName:name};
 }
 return {resolve,plan};
}
module.exports={createLegacyNamedWorkbookRouting};
