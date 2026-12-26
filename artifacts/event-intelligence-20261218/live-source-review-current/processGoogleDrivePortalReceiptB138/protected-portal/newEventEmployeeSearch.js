'use strict';
// PATCH02 V3: staged, NOT EXPORTED or deployed; prerequisites must be satisfied.
// The authority callback MUST be a verified server resolver, not a client role.
// This module never scans/downloads the workforce to a mobile client.
// A trusted, versioned scope resolver and a verified private index publisher
// are REQUIRED. There is no permissive fallback to a directory scan.
const crypto = require('node:crypto');
const PAGE = 20, SCAN = 100, MAX_NAME = 160, CURSOR_MS = 5 * 60 * 1000;
const PERMITTED_EVENT_ROLES = new Set(['owner','operation','line_manager','supervisor']);
function foldName(value) {
  return String(value || '').normalize('NFKC').normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/ـ/g, '').replace(/[أإآٱ]/g, 'ا').replace(/[ىی]/g, 'ي')
    .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').toLowerCase().trim().replace(/\s+/gu, ' ');
}
function canonicalId(value) {
  const raw = String(value || '').normalize('NFKC').trim().toUpperCase();
  if (!/^[A-Z0-9]{1,40}$/.test(raw)) return '';
  return /^\d+$/.test(raw) ? raw.replace(/^0+(?=\d)/, '') : raw;
}
function grams(value) {
  const chars = [...foldName(value)], found = new Set();
  for (const n of [2,3]) for (let i=0;i+n<=chars.length;i++) found.add(chars.slice(i,i+n).join(''));
  return [...found].sort();
}
function validDate(value) { try { return typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value; } catch { return false; } }
function sha(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
function buildPreviewEntries(records, scopeKey, epoch) {
  const unique = new Map();
  for (const row of records) {
    if (!row.identityKey || !canonicalId(row.employeeIdExact) || !row.fullName || row.fullName.length>MAX_NAME) throw Error('unverified_index_input');
    unique.set(row.identityKey,row);
  }
  const collisions = new Map();
  for (const row of unique.values()) {const id=canonicalId(row.employeeIdExact);collisions.set(id,(collisions.get(id)||0)+1);}
  return [...unique.values()].map(row => ({
    id:sha(scopeKey+'|'+epoch+'|'+row.identityKey), scopeKey, epoch,
    identityKey:row.identityKey, employeeIdExact:row.employeeIdExact,
    employeeIdCanonical:canonicalId(row.employeeIdExact), displayName:row.fullName,
    nameKey:foldName(row.fullName), sortName:foldName(row.fullName),
    grams:grams(row.fullName+' '+row.employeeIdExact+' '+canonicalId(row.employeeIdExact)),
    ambiguousIdentity:collisions.get(canonicalId(row.employeeIdExact))!==1,
  }));
}
function createNewEventEmployeeSearch({db,HttpsError,resolveAuthority,readDuty,cursorKey,now=Date.now}) {
  if (!db || typeof HttpsError!=='function' || typeof resolveAuthority!=='function' || typeof readDuty!=='function'
    || !Buffer.isBuffer(cursorKey) || cursorKey.length!==32) throw Error('verified_search_dependencies_required');
  const fail=(code)=>{throw new HttpsError(code,'Employee search is unavailable.');};
  function sign(value) {return crypto.createHmac('sha256',cursorKey).update(value).digest('base64url');}
  function binding(authority, query, form, allowed) {
    return sha(JSON.stringify([authority.uid,authority.role,authority.scopeKey,authority.epoch,authority.policyVersion,query,form,allowed]));
  }
  function open(token, expected) {
    try {
      if (typeof token!=='string'||token.length>2000) return fail('invalid-argument');
      const [encoded,mac,extra]=token.split('.');if(extra!==undefined||!encoded||!mac)return fail('invalid-argument');
      const a=Buffer.from(sign(encoded)),b=Buffer.from(mac);if(a.length!==b.length||!crypto.timingSafeEqual(a,b))return fail('invalid-argument');
      const value=JSON.parse(Buffer.from(encoded,'base64url').toString('utf8'));
      if(value.binding!==expected||!Number.isSafeInteger(value.expires)||value.expires<=now()
        ||typeof value.name!=='string'||value.name.length>MAX_NAME||!/^[a-f0-9]{64}$/.test(value.id))return fail('invalid-argument');
      return value;
    } catch { return fail('invalid-argument'); }
  }
  return async function searchNewEventEmployees(payload={},context={}) {
    if(!context.auth?.uid||context.auth?.token?.firebase?.tenant)return fail('permission-denied');
    if(payload.viewAsPreview||payload.showcase)return fail('permission-denied');
    if(Object.keys(payload).some(k=>!['version','query','form','cursor','allowedEmployeeIds'].includes(k))||payload.version!==1)return fail('invalid-argument');
    if(payload.query!==undefined&&typeof payload.query!=='string')return fail('invalid-argument');
    const raw=String(payload.query||'').trim();if(raw.length>80)return fail('invalid-argument');
    const form=payload.form;
    if(!form||!validDate(form.date)||!['day','night'].includes(form.shift)
      ||typeof form.area!=='string'||form.area.length>48||typeof form.eventType!=='string'||form.eventType.length>64||!Number.isSafeInteger(form.durationDays)||form.durationDays<1)return fail('invalid-argument');
    if(payload.allowedEmployeeIds!==undefined&&(!Array.isArray(payload.allowedEmployeeIds)||payload.allowedEmployeeIds.length>500||payload.allowedEmployeeIds.some(v=>typeof v!=='string'||v.length>40)))return fail('invalid-argument');
    const allowed=payload.allowedEmployeeIds===undefined?null:[...new Set(payload.allowedEmployeeIds.map(canonicalId))].sort();
    if(allowed&&(!Array.isArray(payload.allowedEmployeeIds)||allowed.length>500||allowed.includes('')))return fail('invalid-argument');
    const authority=await resolveAuthority(context,form);
    if(!authority||authority.uid!==context.auth.uid||!authority.scopeKey||!authority.epoch
      ||!authority.policyVersion||authority.ready!==true||authority.principalFresh!==true)return fail('failed-precondition');
    // All standard Event creators have the same visibility. Acting access
    // requires its own date/shift/area-bound authority and index, never a
    // client-supplied allowlist as a substitute for server authorization.
    if (PERMITTED_EVENT_ROLES.has(authority.role)) {
      if (authority.scopeKey !== 'event_global') return fail('permission-denied');
    } else if (authority.role !== 'employee' || authority.actingVerified !== true
        || !authority.scopeKey.startsWith('event_acting:')) return fail('permission-denied');
    const query=foldName(raw), numeric=/^\d+$/.test(raw), exact=canonicalId(raw);
    if(!raw) return {version:1,state:'ENTER_QUERY',items:[],nextCursor:null};
    if(!numeric&&[...query].length<2)return {version:1,state:'ENTER_QUERY',items:[],nextCursor:null};
    const fingerprint=binding(authority,query,form,allowed),cursor=payload.cursor?open(payload.cursor,fingerprint):null;
    let q=db.collection('newEventEmployeeSearchEntries').where('scopeKey','==',authority.scopeKey).where('epoch','==',authority.epoch);
    q=numeric?q.where('employeeIdCanonical','==',exact):q.where('grams','array-contains',[...query].slice(0,[...query].length===2?2:3).join(''));
    q=q.orderBy('sortName','asc').orderBy('__name__','asc');if(cursor)q=q.startAfter(cursor.name,cursor.id);
    const snapshot=await q.limit(SCAN+1).get(),items=[],seen=new Set();let consumed=null,scanned=0,ambiguous=false;
    for(const doc of snapshot.docs.slice(0,SCAN)) {
      const row=doc.data();consumed={name:row.sortName,id:doc.id};scanned++;
      if(row.scopeKey!==authority.scopeKey||row.epoch!==authority.epoch)return fail('failed-precondition');
      const matches=numeric?row.employeeIdCanonical===exact:(row.nameKey.includes(query)||row.employeeIdCanonical===exact||row.employeeIdExact===raw);
      if(!matches||(allowed&&!allowed.includes(row.employeeIdCanonical)))continue;
      if(row.ambiguousIdentity){ambiguous=true;continue;}
      if(seen.has(row.identityKey))continue;seen.add(row.identityKey);
      const proof=await readDuty(row.identityKey,form,authority,row);
      if(proof?.identityCurrent!==true)return fail('failed-precondition');
      // Absence from a missing/stale source is never OFF.
      const duty=proof?.complete===true&&proof?.fresh===true&&['ON_DUTY','OFF_DUTY'].includes(proof.status)?proof.status:'UNKNOWN';
      items.push({identityKey:row.identityKey,scopeKey:authority.scopeKey,epoch:authority.epoch,employeeId:row.employeeIdExact,
        employeeName:row.displayName,duty,shiftCode:duty==='ON_DUTY'?String(proof.code||''):''});
      if(items.length===PAGE)break;
    }
    // Re-resolve after reads so revoked accounts, changed scopes/epochs and
    // stale async results cannot reuse a preflight authority snapshot.
    const current=await resolveAuthority(context,form);
    if(!current||current.ready!==true||current.principalFresh!==true
      ||binding(current,query,form,allowed)!==fingerprint)return fail('permission-denied');
    const more=snapshot.size>scanned;
    const nextCursor=more&&consumed?(()=>{const value=Buffer.from(JSON.stringify({binding:fingerprint,expires:now()+CURSOR_MS,...consumed})).toString('base64url');return value+'.'+sign(value);})():null;
    return {version:1,state:items.length||more?'MATCHES':ambiguous&&numeric?'AMBIGUOUS_ID':'NO_MATCH',items,nextCursor,
      refineRecommended:more&&items.length===0,sourceVersion:authority.epoch};
  };
}
module.exports={foldName,canonicalId,grams,buildPreviewEntries,createNewEventEmployeeSearch};
