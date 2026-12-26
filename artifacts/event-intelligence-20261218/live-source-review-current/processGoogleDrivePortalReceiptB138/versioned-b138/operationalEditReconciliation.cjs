'use strict';

const {isDeepStrictEqual:equal}=require('node:util');
const {createHash}=require('node:crypto');
const SET=new Set(['employeeRosters','rosterDailyCoverage','swapAvailabilityIndex']);
const SKIP=new Set(['updatedAt','lastScheduleChangeAt']);
const UNSAFE=new Set(['__proto__','constructor','prototype']);
const MAX_ATOMIC=160;
const PAGE=8;
const WRITE_BYTES=3*1024*1024;

function fail(code){throw Object.assign(Error(code),{code});}
const plain=value=>value!==null&&typeof value==='object'&&Object.getPrototypeOf(value)===Object.prototype;
const safeKey=key=>typeof key==='string'&&key.length>0&&!UNSAFE.has(key);
function pack(value){return value===undefined?{exists:false}:{exists:true,value};}
function unpack(cell){return cell.exists?cell.value:undefined;}
function valueAt(value,path){
  return path.reduce((node,key)=>node&&Object.hasOwn(node,key)?node[key]:undefined,value);
}
function assign(value,path,data){
  if(!path.length)return data;
  const [key,...rest]=path;
  if(!safeKey(key)||value!==undefined&&!plain(value))fail('OPERATIONAL_EDIT_FIELD_CONFLICT');
  const next={...value};
  const changed=assign(next[key],rest,data);
  if(changed===undefined)delete next[key];else next[key]=changed;
  return next;
}
function deltas(before,after,path=[],out=[]){
  if(equal(before,after))return out;
  if(plain(before)&&plain(after)){
    for(const key of new Set([...Object.keys(before),...Object.keys(after)])){
      if(!safeKey(key))fail('OPERATIONAL_EDIT_FIELD_INVALID');
      if(path.length===0&&SKIP.has(key))continue;
      deltas(before[key],after[key],[...path,key],out);
    }
  }else out.push({path,before:pack(before),after:pack(after)});
  return out;
}
function logicalRow(row){
  if(!plain(row))return row;
  return Object.fromEntries(Object.entries(row).filter(([key])=>!SKIP.has(key)));
}
function applyWrites(before,writes){
  let row=logicalRow(before);
  for(const {method,args} of writes){
    if(method==='delete'){row=undefined;continue;}
    const [data,options]=args;
    if(!plain(data)||method==='create'||options?.mergeFields)fail('OPERATIONAL_EDIT_UNSUPPORTED_WRITE');
    if(method==='set'&&!options?.merge){row=logicalRow(data);continue;}
    row??={};
    for(const [field,value] of Object.entries(data)){
      const parts=method==='update'?field.split('.'):[field];
      if(SKIP.has(parts[0]))continue;
      row=assign(row,parts,value);
    }
  }
  return row;
}
function mergeValue(before,after,target){
  if(equal(target,after))return target;
  if(equal(target,before))return after;
  if(!plain(before)||!plain(after)||!plain(target))fail('OPERATIONAL_EDIT_REQUIRES_CONFLICT_REVIEW');
  let result=target;
  for(const patch of deltas(before,after)){
    result=assign(result,patch.path,mergeValue(unpack(patch.before),unpack(patch.after),valueAt(result,patch.path)));
  }
  return result;
}
function journalPatches(queued,snapshots){
  return queued.flatMap(({key,writes},index)=>{
    const before=snapshots[index].data();
    const after=applyWrites(before,writes);
    return deltas(logicalRow(before),after).map(delta=>({key,...delta}));
  });
}
function validRoute(key){
  const parts=typeof key==='string'?key.split('/'):[];
  return parts.length===2&&SET.has(parts[0])&&safeKey(parts[1])&&!['.','..'].includes(parts[1]);
}
function supportedValue(value){
  if(value===null||['string','boolean'].includes(typeof value))return true;
  if(typeof value==='number')return Number.isFinite(value);
  if(Array.isArray(value))return value.every(supportedValue);
  return plain(value)&&Object.entries(value).every(([key,entry])=>safeKey(key)&&supportedValue(entry));
}
function stable(value){
  if(Array.isArray(value))return value.map(stable);
  return plain(value)?Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])])):value;
}
function patchDigest(patches){return createHash('sha256').update(JSON.stringify(stable(patches))).digest('hex');}

function validatePatches(patches){
  if(!Array.isArray(patches)||patches.length>1200)fail('OPERATIONAL_EDIT_EVIDENCE_INVALID');
  for(const patch of patches){
    if(!validRoute(patch.key)||!Array.isArray(patch.path)||!patch.path.every(safeKey)||
        ![patch.before,patch.after].every(cell=>plain(cell)&&typeof cell.exists==='boolean'&&
          (cell.exists?supportedValue(cell.value):!Object.hasOwn(cell,'value')))){
      fail('OPERATIONAL_EDIT_EVIDENCE_INVALID');
    }
  }
}

function validateCoverageIntents(intents){
  if(!Array.isArray(intents)||intents.length>40||intents.some(intent=>
    !plain(intent)||typeof intent.employeeId!=='string'||!intent.employeeId||
    typeof intent.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(intent.date)||
    !plain(intent.rosterData)||!supportedValue(intent))){
    fail('OPERATIONAL_EDIT_EVIDENCE_INVALID');
  }
}

function validateAvailabilityIntent(intent){
  if(!plain(intent)||typeof intent.swapId!=='string'||!safeKey(intent.swapId)||intent.swapId.includes('/')||
    !Array.isArray(intent.employees)||!intent.employees.length||intent.employees.length>40||
    !intent.employees.every(id=>typeof id==='string'&&/^[A-Z0-9]+$/.test(id))||
    !Array.isArray(intent.affectedDates)||!intent.affectedDates.length||intent.affectedDates.length>40||
    !intent.affectedDates.every(date=>typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date))){
    fail('OPERATIONAL_EDIT_EVIDENCE_INVALID');
  }
}

async function planAvailabilityReplay({tx,db,root,row,rosterRows,maxWrites}){
  const canonical=require('./swapCoverageBusiness.cjs');
  const {prepareSwapAvailabilityPlan}=canonical;
  const collection=name=>db.collection(root+'/'+name);
  const participants=[];
  let reads=0;
  for(const employeeId of row.availability.employees){
    const source=await tx.get(collection('employeeRosters').where('employeeIdNormalized','==',employeeId).limit(80));
    reads+=source.size;
    if(source.empty||reads>4*MAX_ATOMIC)fail('OPERATIONAL_AVAILABILITY_SOURCE_UNVERIFIED');
    const rosterDocuments=source.docs.flatMap(doc=>{
      const key='employeeRosters/'+doc.id;
      const data=rosterRows.has(key)?rosterRows.get(key):doc.data();
      return data?[{id:doc.id,data}]:[];
    });
    for(const [key,data] of rosterRows){
      if(key.startsWith('employeeRosters/')&&data?.employeeIdNormalized===employeeId&&
        !rosterDocuments.some(doc=>doc.id===key.split('/')[1]))fail('OPERATIONAL_AVAILABILITY_SOURCE_UNVERIFIED');
    }
    participants.push({employeeId,rosterDocuments});
  }
  const originals=new Map(),writes=[];
  const timestamp=row.recordedAt;
  if(!timestamp||typeof timestamp.toDate!=='function')fail('OPERATIONAL_AVAILABILITY_SOURCE_UNVERIFIED');
  const plan=await prepareSwapAvailabilityPlan({
    tx:{
      async getAll(...refs){
        if(refs.length>4*MAX_ATOMIC)fail('OPERATIONAL_AVAILABILITY_SOURCE_UNVERIFIED');
        const snapshots=await tx.getAll(...refs);
        snapshots.forEach((snapshot,i)=>originals.set(refs[i].path,snapshot.data()));
        return snapshots;
      },
      set(ref,result){writes.push({ref,result,original:originals.get(ref.path)});},
      delete(ref){writes.push({ref,result:undefined,original:originals.get(ref.path)});}
    },
    db:{collection},
    admin:{firestore:{FieldValue:{serverTimestamp:()=>timestamp}}},
    swapId:row.availability.swapId,changes:[],
    validation:{affectedDates:row.availability.affectedDates,availabilityParticipants:participants},
    nowIso:timestamp.toDate().toISOString()
  });
  plan.apply();
  if(writes.length>maxWrites)fail('OPERATIONAL_EDIT_TRANSACTION_SIZE_LIMIT');
  return writes;
}

async function planJournalReplay({tx,db,root,after,through,paged=false,baselineRoot=null}){
  if(!Number.isSafeInteger(after)||!Number.isSafeInteger(through)||after<0||through<after)fail('OPERATIONAL_EDIT_WATERMARK_INVALID');
  if(through===after)return {through,apply(){}};
  if(!paged&&through-after>MAX_ATOMIC)fail('OPERATIONAL_EDIT_REPLAY_REQUIRES_BATCH_RECONCILIATION');
  const expected=paged?Math.min(through,after+PAGE):through;
  const snapshot=await tx.get(db.collection('scheduleOperationalEditJournal')
    .where('editSequence','>',after).where('editSequence','<=',expected).orderBy('editSequence').limit(MAX_ATOMIC+1));
  let cursor=after;
  const histories=new Map();
  const coverageHistory=new Map();
  let pageBytes=0;
  const pageProof=[];
  let availabilityRow=null;
  for(const doc of snapshot.docs){
    const row=doc.data();
    if(paged&&cursor>after&&(row.schema===4||availabilityRow))break;
    if(row.type==='personnel_settings'){
      const payload=row.schema===2?[row.patch,row.changes]:row.patch;
      if(row.editSequence!==++cursor||![1,2].includes(row.schema)||!plain(row.patch)||!supportedValue(payload)||
        row.patchDigest!==patchDigest(payload))fail('OPERATIONAL_EDIT_JOURNAL_DIGEST_MISMATCH');
      pageProof.push([row.editSequence,row.patchDigest]);
      continue;
    }
    const evidence=row.schema===4?[row.patches,row.coverageIntents,row.availability]:
      row.schema===3?[row.patches,row.coverageIntents]:row.patches;
    const bytes=Buffer.byteLength(JSON.stringify(evidence??null));
    const touched=new Set([...histories.keys(),...(Array.isArray(row.patches)?row.patches.map(patch=>patch?.key):[])]);
    if(paged&&cursor>after&&(pageBytes+bytes>500000||touched.size>MAX_ATOMIC))break;
    pageBytes+=bytes;
    if(row.editSequence!==++cursor||![2,3,4].includes(row.schema)||row.type!=='swap')fail('OPERATIONAL_EDIT_JOURNAL_GAP');
    validatePatches(row.patches);
    if(row.schema>=3)validateCoverageIntents(row.coverageIntents);
    if(row.schema===4){
      if(!paged)fail('OPERATIONAL_EDIT_REPLAY_REQUIRES_BATCH_RECONCILIATION');
      validateAvailabilityIntent(row.availability);
      availabilityRow=row;
    }
    if(row.patchDigest!==patchDigest(evidence))fail('OPERATIONAL_EDIT_JOURNAL_DIGEST_MISMATCH');
    for(const key of new Set(row.patches.filter(patch=>patch.key.startsWith('rosterDailyCoverage/')).map(patch=>patch.key))){
      if(!coverageHistory.has(key))coverageHistory.set(key,[]);
      coverageHistory.get(key).push(row.schema>=3?row.coverageIntents:null);
    }
    pageProof.push([row.editSequence,row.patchDigest]);
    for(const patch of row.patches){
      if(availabilityRow&&patch.key.startsWith('swapAvailabilityIndex/'))continue;
      if(!histories.has(patch.key))histories.set(patch.key,[]);
      histories.get(patch.key).push(patch);
    }
  }
  if(cursor>expected||cursor===after||!paged&&cursor!==expected||histories.size>MAX_ATOMIC){
    fail('OPERATIONAL_EDIT_JOURNAL_GAP');
  }
  const refs=[...histories.keys()].map(key=>db.doc(root+'/'+key));
  const current=refs.length?await tx.getAll(...refs):[];
  const baseline=baselineRoot&&refs.length?await tx.getAll(...[...histories.keys()].map(key=>db.doc(baselineRoot+'/'+key))):null;
  const results=[];
  const rosterRows=new Map();
  let writeBytes=0;
  for(const [index,[route,history]] of [...histories].entries()){
    const original=current[index].data();
    if(baseline&&equal(logicalRow(original),logicalRow(baseline[index].data())))continue;
    const target=logicalRow(original);
    const active=baseline?logicalRow(baseline[index].data()):null;
    const patches=baseline?history.filter(patch=>!equal(valueAt(target,patch.path),valueAt(active,patch.path))):history;
    // A copied generation can already contain a suffix of the history.
    // Try a complete contiguous suffix only, never skip a conflicting patch.
    let result,matched=false;
    for(let start=0;start<=patches.length&&!matched;start++){
      if(start>0){
        const prefix=patches.slice(0,start);
        const latest=new Map(prefix.map(patch=>[JSON.stringify(patch.path),patch]));
        if(![...latest.values()].every(patch=>equal(valueAt(target,patch.path),unpack(patch.after))))continue;
      }
      try{
        result=target;
        for(const patch of patches.slice(start)){
          result=assign(result,patch.path,mergeValue(unpack(patch.before),unpack(patch.after),valueAt(result,patch.path)));
        }
        matched=true;
      }catch(error){
        if(!['OPERATIONAL_EDIT_REQUIRES_CONFLICT_REVIEW','OPERATIONAL_EDIT_FIELD_CONFLICT'].includes(error.code))throw error;
      }
    }
    if(!matched&&coverageHistory.has(route)&&coverageHistory.get(route).every(Array.isArray)){
      const canonical=require('./swapCoverageBusiness.cjs');
      const {rebaseSwapCoverage}=require('./swapCoverageReconciliation.cjs');
      const id=route.split('/')[1];
      const pages=coverageHistory.get(route).map(intents=>intents.filter(intent=>
        canonical.coverageDocumentId(intent.date,intent.rosterData)===id));
      if(pages.every(intents=>intents.length)){
        result=pages.reduce((row,intents)=>rebaseSwapCoverage(row,id,intents,canonical),target);
        matched=true;
      }
    }
    if(!matched)fail('OPERATIONAL_EDIT_REQUIRES_CONFLICT_REVIEW');
    if(route.startsWith('employeeRosters/'))rosterRows.set(route,result);
    if(!equal(result,target)){
      if(result!==undefined&&original)for(const key of SKIP)if(Object.hasOwn(original,key))result[key]=original[key];
      const writtenBytes=Buffer.byteLength(JSON.stringify(result??null));
      // Conservative guard also counts deleted-document payload for index cost.
      writeBytes+=writtenBytes+Buffer.byteLength(JSON.stringify(original??null));
      if(writeBytes>WRITE_BYTES)fail('OPERATIONAL_EDIT_TRANSACTION_SIZE_LIMIT');
      results.push({ref:refs[index],result});
    }
  }
  if(availabilityRow){
    const generated=await planAvailabilityReplay({tx,db,root,row:availabilityRow,rosterRows,
      maxWrites:MAX_ATOMIC-results.length});
    for(const write of generated){
      writeBytes+=Buffer.byteLength(JSON.stringify(write.result??null))+
        Buffer.byteLength(JSON.stringify(write.original??null));
      if(writeBytes>WRITE_BYTES)fail('OPERATIONAL_EDIT_TRANSACTION_SIZE_LIMIT');
      results.push(write);
    }
  }
  return {through:cursor,pageDigest:patchDigest(pageProof),apply(){
    for(const {ref,result} of results){
      if(result===undefined)tx.delete(ref);else tx.set(ref,result);
    }
  }};
}

module.exports={validatePatches,validateCoverageIntents,validateAvailabilityIntent,patchDigest,journalPatches,planJournalReplay,MAX_ATOMIC};




