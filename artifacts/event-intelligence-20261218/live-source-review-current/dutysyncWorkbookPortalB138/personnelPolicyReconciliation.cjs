'use strict';

const policyFields=['enabled','employeeHomeCardEnabled','legacyImportEnabled','enforcement','rules','blockingCertificateKeys'];
const setting='settings/personnelFile';
const versionPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const validKey=key=>typeof key==='string'&&key.length>0&&!['__proto__','constructor','prototype'].includes(key);
const blocked=()=>Error('PERSONNEL_POLICY_RECOVERY_CONFLICT');

function personnelPolicy(data){
  return Object.fromEntries(policyFields.filter(field=>Object.hasOwn(data,field)).map(field=>[field,data[field]]));
}

function policyValue(data,path){
  const value=path.reduce((row,key)=>row?.[key],data);
  if(value!==undefined&&typeof value!=='boolean')throw blocked();
  return value??null;
}

function policyChangeList(before,patch){
  return Object.entries(patch).flatMap(([key,value])=>{
    const fields=typeof value==='boolean'?[[[key],value]]:
      Object.entries(value).map(([child,entry])=>[[key,child],entry]);
    return fields.map(([path,after])=>({path,before:policyValue(before,path),after}));
  });
}

async function writePersonnelPolicy({db,admin,patch,fields,actor,audit,HttpsError,ownerAccess}){
  const {patchDigest}=require('./operationalEditReconciliation.cjs');
  const target=db.doc(setting);
  return db.runTransaction(async tx=>{
    const modeSnap=await tx.get(db.doc('scheduleImportCutover/current'));
    const mode=modeSnap.data()?.mode||'legacy';
    if(mode==='legacy'){
      tx.set(target,fields,{merge:true});
      await audit(tx);
      return;
    }
    if(!['draining','versioned'].includes(mode)||actor.ref?.path!=='employees/'+actor.id){
      throw new HttpsError('failed-precondition','The Personnel policy transition is unavailable.');
    }
    const edits=db.doc('scheduleOperationalEdits/current');
    const [employee,edit,head,legacyPolicy]=await tx.getAll(actor.ref,edits,db.doc('scheduleImportManifests/current'),target);
    if(!ownerAccess(employee.data(),actor))throw new HttpsError('permission-denied','Personnel File enforcement settings are Owner-only.');
    const current=edit.data()?.sequence;
    const version=head.data()?.families?.personnel?.version;
    if(!Number.isSafeInteger(current)||current<0||current>=Number.MAX_SAFE_INTEGER||
       mode==='versioned'&&(head.data()?.schema!==1||!versionPattern.test(version||''))){
      throw new HttpsError('failed-precondition','The Personnel policy transition is unavailable.');
    }
    const staged=mode==='versioned'?db.doc('scheduleDatasets/'+version+'/'+setting):null;
    const stagedPolicy=staged?await tx.get(staged):null;
    if(staged&&!stagedPolicy.exists)throw new HttpsError('failed-precondition','Committed Personnel settings are unavailable.');
    const changes=policyChangeList(stagedPolicy?.data()||legacyPolicy.data()||{},patch);
    const next=current+1;
    tx.set(target,fields,{merge:true});
    if(staged)tx.set(staged,fields,{merge:true});
    const journal={schema:2,type:'personnel_settings',mode,editSequence:next,patch,changes,
      patchDigest:patchDigest([patch,changes]),recordedAt:admin.firestore.FieldValue.serverTimestamp()};
    tx.create(db.collection('scheduleOperationalEditJournal').doc(String(next).padStart(16,'0')+'_personnel_settings'),journal);
    tx.update(edits,{sequence:next});
    await audit(tx);
  });
}

async function replayPersonnelPolicyToLegacy({db,admin,from,through,generation,verifyFence}){
  const {patchDigest}=require('./operationalEditReconciliation.cjs');
  if(!Number.isSafeInteger(from)||!Number.isSafeInteger(through)||through<from||!versionPattern.test(generation))throw blocked();
  const history=new Map();
  let cursor=from;
  while(cursor<through){
    const page=await db.collection('scheduleOperationalEditJournal').where('editSequence','>',cursor)
      .where('editSequence','<=',through).orderBy('editSequence').limit(40).get();
    if(page.empty)throw blocked();
    for(const entry of page.docs){
      const row=entry.data();
      if(row.editSequence!==++cursor)throw blocked();
      if(row.type!=='personnel_settings'||row.schema===1)continue;
      if(row.schema!==2||!Array.isArray(row.changes)||row.patchDigest!==patchDigest([row.patch,row.changes]))throw blocked();
      for(const {path,before,after} of row.changes){
        if(!Array.isArray(path)||!policyFields.includes(path[0])||path.length<1||path.length>2||!path.every(validKey)||
          (before!==null&&typeof before!=='boolean')||typeof after!=='boolean')throw blocked();
        const key=JSON.stringify(path);
        const change=history.get(key)||{path,ever:new Set([before]),latest:before};
        if(change.latest!==before)throw blocked();
        change.ever.add(after);
        change.latest=after;
        history.set(key,change);
      }
    }
  }
  const target=db.doc(setting);
  const active=db.doc('scheduleDatasets/'+generation+'/'+setting);
  return db.runTransaction(async tx=>{
    await verifyFence(tx);
    const [destination,authoritative]=await tx.getAll(target,active);
    if(!destination.exists||!authoritative.exists)throw blocked();
    const update=[];
    for(const {path,ever,latest} of history.values()){
      const current=policyValue(destination.data(),path);
      if(policyValue(authoritative.data(),path)!==latest||!ever.has(current))throw blocked();
      if(current!==latest)update.push(new admin.firestore.FieldPath(...path),latest);
    }
    if(update.length)tx.update(target,...update);
    return {updatedFields:update.length/2,editSequence:through};
  });
}

module.exports={personnelPolicy,writePersonnelPolicy,replayPersonnelPolicyToLegacy};
