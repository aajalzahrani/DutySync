'use strict';
// Independent linkage proof. It does not replace accessPrincipal, resolveSourceAccess,
// transaction generation fencing, the trusted import receipt or publication checks.
const a=require('node:assert/strict'),crypto=require('node:crypto');
const digest=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
const requiredKeys=['displayName','gender','level','phoneNumber','kfmcEmail','startDate','finishDate','orienteeActive'];
function checkSchema(s){a(s&&typeof s.authority==='string'&&/^[a-z][a-z0-9_-]{1,80}$/i.test(s.authority),'AUTHORITY_SCHEMA');a(Number.isSafeInteger(s.version)&&s.version>0,'AUTHORITY_VERSION');for(const k of ['writerKeys','cutoverKeys']){a(Array.isArray(s[k])&&s[k].length===9&&new Set(s[k]).size===9&&s[k][0]==='orienteeId'&&requiredKeys.every(n=>s[k].includes(n)),'PROFILE_HASH_KEYS');}for(const k of ['idKind','emailKind'])a(typeof s[k]==='string'&&/^[a-z][a-z0-9_-]{1,80}$/i.test(s[k]),'CLAIM_KIND');a.notEqual(s.idKind,s.emailKind,'CLAIM_KINDS');return s;}
function verifyInternalAuthority({settings,directory,employees,claims,schema,canonicalId,maxRows=1000}={}){
 const out={contract:'app_managed_orientee_linkage_v1',identityLinkageOnly:true,accessGranted:false,publicationAuthorized:false,verified:false,reason:null,directoryCount:0,employeeCount:0,verifiedLinks:0};
 const fail=reason=>({...out,reason});
 try{checkSchema(schema);}catch{return fail('SCHEMA_UNVERIFIED');}
 if(typeof canonicalId!=='function'||settings?.appAuthorityCutoverComplete!==true||settings?.sourceOfTruth!==schema.authority)return fail('APP_CUTOVER_UNPROVEN');
 if(!Array.isArray(directory)||!Array.isArray(employees)||!Array.isArray(claims)||!Number.isSafeInteger(maxRows)||maxRows<1||maxRows>5000||directory.length>maxRows||employees.length>maxRows||claims.length>maxRows*2)return fail('BOUNDED_SNAPSHOT_REQUIRED');
 out.directoryCount=directory.length;out.employeeCount=employees.length;
 const ids=new Map(),dirs=new Set(),emails=new Set(),claimMap=new Map();
 const text=v=>typeof v==='string'&&v.length>0&&v===v.trim();
 const date=v=>text(v)&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
 const canonical=v=>{try{return text(v)?canonicalId(v):null;}catch{return null;}};
 const validDoc=v=>text(v)&&v.length<=300&&!v.includes('/')&&v!=='.'&&v!=='..';
 for(const e of employees){if(!validDoc(e?.id)||!e.data||typeof e.data!=='object')return fail('EMPLOYEE_SHAPE');const d=e.data;const id=canonical(d.employeeIdNormalized||d.employeeId);if(!id||canonical(d.employeeId)!==id||canonical(d.employeeIdNormalized)!==id||ids.has(id))return fail('EMPLOYEE_CANONICAL_DUPLICATE_OR_INVALID');ids.set(id,e);}
 for(const c of claims){if(!c||![schema.idKind,schema.emailKind].includes(c.kind)||!text(c.key)||!c.data||c.data.kind!==c.kind||!text(c.data.ownerOrienteeId))return fail('CLAIM_SHAPE');const key=c.kind+'\0'+c.key;if(claimMap.has(key))return fail('DUPLICATE_CLAIM');claimMap.set(key,c.data);}
 for(const item of directory){if(!validDoc(item?.id)||!item.data||typeof item.data!=='object')return fail('DIRECTORY_SHAPE');const d=item.data,id=canonical(d.orienteeIdNormalized||d.orienteeId);if(!id||item.id!==id||d.orienteeId!==id||d.orienteeIdNormalized!==id||dirs.has(id))return fail('DIRECTORY_CANONICAL_DUPLICATE_OR_INVALID');dirs.add(id);
  if(d.profileAuthority!==schema.authority||d.profileAuthorityVersion!==schema.version||!Number.isSafeInteger(d.profileRevision)||d.profileRevision<1||!Number.isSafeInteger(d.profileUpdatedAtMs)||d.profileUpdatedAtMs<1)return fail('DIRECTORY_AUTHORITY_OR_REVISION');
  const profile={orienteeId:id};for(const k of requiredKeys){if(k==='orienteeActive'){if(typeof d[k]!=='boolean')return fail('PROFILE_SHAPE');}else if(!text(d[k])||d[k].length>300)return fail('PROFILE_SHAPE');profile[k]=d[k];}
  if(!date(profile.startDate)||!date(profile.finishDate)||profile.finishDate<profile.startDate||!/^\S+@\S+\.\S+$/.test(profile.kfmcEmail)||profile.kfmcEmail!==profile.kfmcEmail.toLowerCase()||emails.has(profile.kfmcEmail))return fail('PROFILE_DATES_OR_EMAIL');emails.add(profile.kfmcEmail);
  const e=ids.get(id)?.data;if(!e||e.profileAuthority!==schema.authority||e.profileAuthorityVersion!==schema.version||e.orienteeProfileRef!=='orienteeDirectory/'+item.id)return fail('EMPLOYEE_MIRROR_AUTHORITY');
  if(e.orienteeProfileUpdatedAtMs!==d.profileUpdatedAtMs)return fail('EMPLOYEE_MIRROR_STALE');
  const summary=e.orienteeProfileSummary;for(const k of ['displayName','phoneNumber','kfmcEmail','startDate','finishDate','level'])if(!summary||summary[k]!==profile[k])return fail('EMPLOYEE_MIRROR_PROFILE');
  // Match the exact serialization orders used by the pinned app writer and the
  // historical cutover. No alternate arbitrary hashes, no fake imported receipt.
  const expected=[schema.writerKeys,schema.cutoverKeys].map(keys=>digest(Object.fromEntries(keys.map(k=>[k,profile[k]]))));if(typeof e.orienteeProfileHash!=='string'||!expected.includes(e.orienteeProfileHash))return fail('EMPLOYEE_MIRROR_HASH');
  const ic=claimMap.get(schema.idKind+'\0'+id),ec=claimMap.get(schema.emailKind+'\0'+profile.kfmcEmail);if(ic?.ownerOrienteeId!==id||ec?.ownerOrienteeId!==id||ec?.email!==profile.kfmcEmail)return fail('IDENTITY_CLAIM_MISSING_OR_FOREIGN');
  out.verifiedLinks++;
 }
 for(const [id,e] of ids){const d=e.data;const managed=d.profileAuthority===schema.authority||typeof d.orienteeProfileRef==='string'&&d.orienteeProfileRef.startsWith('orienteeDirectory/')||d.orienteeSourceActive===true;if(managed&&!dirs.has(id))return fail('ORPHAN_ORIENTEE_MIRROR');}
 // A complete claim snapshot is required; orphan claims are not ignored.
 if(claimMap.size!==directory.length*2)return fail('ORPHAN_OR_MISSING_CLAIMS');
 return {...out,verified:true,reason:'APP_DIRECTORY_MIRROR_AND_CLAIMS_LINKED'};
}
function sourceSchema(ts,hub,cutover,F){const h=F.parse(ts,'educatorHub.js',hub),c=F.parse(ts,'cutover.js',cutover),one=F.one,all=F.all;
 function constant(sf,name){const n=one(all(ts,sf,q=>ts.isVariableDeclaration(q)&&q.name.getText(sf)===name),'V78_CONST_'+name);const i=n.initializer;a(i&&(ts.isStringLiteralLike(i)||ts.isNumericLiteral(i)),'V78_CONST_LITERAL');return ts.isNumericLiteral(i)?Number(i.text):i.text;}
 function fn(sf,name){return one(all(ts,sf,q=>ts.isFunctionDeclaration(q)&&q.name?.text===name),'V78_FN_'+name);}
 function keys(sf,name){const f=fn(sf,name);const ret=all(ts,f.body,q=>ts.isReturnStatement(q)&&q.expression&&ts.isObjectLiteralExpression(q.expression));let candidates=ret.map(q=>q.expression).filter(q=>q.properties.some(p=>p.name?.getText(sf)==='displayName')&&q.properties.some(p=>p.name?.getText(sf)==='orienteeActive'));if(!candidates.length){candidates=all(ts,f.body,q=>ts.isObjectLiteralExpression(q)&&q.properties.some(p=>p.name?.getText(sf)==='displayName')&&q.properties.some(p=>p.name?.getText(sf)==='orienteeActive'));}const o=one(candidates,'V78_PROFILE_OBJECT');a(o.properties.every(p=>ts.isShorthandPropertyAssignment(p)||ts.isPropertyAssignment(p)),'V78_PROFILE_OBJECT_KEYS');return o.properties.map(p=>p.name.getText(sf).replace(/^['"]|['"]$/g,''));}
 const authority=constant(h,'ORIENTEE_PROFILE_AUTHORITY'),version=constant(h,'ORIENTEE_PROFILE_AUTHORITY_VERSION');a.equal(constant(c,'AUTHORITY'),authority,'V78_CUTOVER_AUTHORITY');a.equal(constant(c,'AUTHORITY_VERSION'),version,'V78_CUTOVER_VERSION');
 const writerHash=fn(h,'orienteeProfileHash');a.equal(F.sha(writerHash.getText(h)),'DD438AA0919EF8BE67D8BDE724B78CD2C3B6CD69152B7BEDF13C7BE52192E6F7','V78_WRITER_HASH_PIN');const mirror=fn(h,'buildOrienteeEmployeeMirror');a.equal(F.sha(mirror.getText(h)),'F1CDBF7622F572DBB4E38E895A9DB78555FCA3180FBB2E0212D425113E69D9D3','V78_MIRROR_PIN');const cut=fn(c,'profileFromDirectory');a.equal(F.sha(cut.getText(c)),'7A05758B677DFC132BF1A847647E85DDBE0D8DF74E39EED0B271F2CB16E464B0','V78_CUTOVER_PROFILE_PIN');
 const wk=keys(h,'normalizeOrienteeProfileInput');a(!wk.includes('orienteeId'),'V78_WRITER_PROFILE_DUPLICATE_ID');const ck=keys(c,'profileFromDirectory');const create=fn(h,'handleOrienteeDirectoryCreate');const idKinds=all(ts,create,q=>ts.isCallExpression(q)&&q.expression.getText(h)==='orienteeClaimRef'&&q.arguments.length===2&&ts.isStringLiteralLike(q.arguments[0]));const kind=rhs=>one(idKinds.filter(q=>q.arguments[1].getText(h)===rhs),'V78_CLAIM_CALL').arguments[0].text;
 const schema=checkSchema({authority,version,writerKeys:['orienteeId',...wk],cutoverKeys:ck,idKind:kind('orienteeId'),emailKind:kind('profile.kfmcEmail')});return schema;
}
module.exports={verifyInternalAuthority,sourceSchema,checkSchema};
