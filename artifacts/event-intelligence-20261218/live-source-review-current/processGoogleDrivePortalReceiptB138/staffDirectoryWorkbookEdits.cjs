'use strict';
const {isDeepStrictEqual}=require('node:util');
const STAFF_REVISION='scheduleStaffDirectoryAuthority/current';
const STAFF_EDIT_LOG='scheduleStaffDirectoryEdits';
// Import snapshots are never an authority for sessions, role or revocation.
const PROFILE_FIELDS=new Set(['fullName','employeeName','fullNameKey','employeeNameKey','department','phone',
  'workingArea','workingAreaNormalized','position','lineManagerEmployeeId','lineManagerId','lineManager','lineManagerName']);
const docId=id=>typeof id==='string'&&id.length>0&&!id.includes('/');
const canonical=value=>String(value??'').trim().normalize('NFKC').toUpperCase().replace(/^0+(?=[0-9]+$)/,'');

function explicitProfileFields(fields){
  return Object.fromEntries(Object.entries(fields).filter(([field])=>PROFILE_FIELDS.has(field)));
}
function staffRevision(snapshot){
  const value=snapshot.data()?.sequence??0;
  if(!Number.isSafeInteger(value)||value<0)throw Error('STAFF_DIRECTORY_EDIT_REVISION_INVALID');
  return value;
}

async function prepareStaffEdits({db,tx,edits,admin}){
  const rows=edits.map(row=>({...row,fields:explicitProfileFields(row.fields)}))
    .filter(row=>Object.keys(row.fields).length||row.create);
  if(!rows.length)return ()=>{};
  const ref=db.doc(STAFF_REVISION);
  const [current,cutover]=await tx.getAll(ref,db.doc('scheduleImportCutover/current'));
  const mode=cutover.data()?.mode||'legacy';
  if(!['legacy','draining','versioned'].includes(mode))throw Error('STAFF_DIRECTORY_EDIT_MODE_UNAVAILABLE');
  if(rows.some(row=>!docId(row.documentId)||!row.employeeId))throw Error('STAFF_DIRECTORY_EDIT_IDENTITY_INVALID');
  const sequence=staffRevision(current)+1;
  if(!Number.isSafeInteger(sequence))throw Error('STAFF_DIRECTORY_EDIT_REVISION_INVALID');
  const stamp=admin.firestore.FieldValue.serverTimestamp();
  return ()=>{
    tx.set(ref,{sequence,updatedAt:stamp});
    for(let at=0;at<rows.length;at+=20){
      const id=String(sequence).padStart(16,'0')+'_'+String(at/20).padStart(3,'0');
      tx.create(db.collection(STAFF_EDIT_LOG).doc(id),{sequence,pageIndex:at/20,pageCount:Math.ceil(rows.length/20),
        rows:rows.slice(at,at+20),recordedAt:stamp});
    }
  };
}

async function prepareStaffPage({db,tx,target,progress,admin}){
  let query=db.collection(STAFF_EDIT_LOG).where('sequence','<=',progress.staffEditRevision)
    .orderBy('sequence').orderBy(admin.firestore.FieldPath.documentId()).limit(1);
  const cursor=progress.staffEditCursor;
  if(cursor)query=query.startAfter(cursor.sequence,cursor.id);
  const page=(await tx.get(query)).docs[0];
  if(!page){
    if(progress.staffEditRevision>0&&(cursor?.sequence!==progress.staffEditRevision||cursor.pageIndex+1!==cursor.pageCount))
      throw Error('STAFF_DIRECTORY_EDIT_HISTORY_INCOMPLETE');
    return {staffEditProjectionComplete:true,digestInput:[]};
  }
  const {rows,sequence,pageIndex,pageCount}=page.data();
  const continues=cursor&&cursor.pageIndex+1<cursor.pageCount;
  const expectedSequence=continues?cursor.sequence:(cursor?.sequence??0)+1;
  const expectedPage=continues?cursor.pageIndex+1:0;
  if(!Array.isArray(rows)||!rows.length||rows.length>20||
    sequence!==expectedSequence||pageIndex!==expectedPage||!Number.isSafeInteger(pageCount)||
    pageCount<1||pageCount>13||pageIndex>=pageCount||continues&&pageCount!==cursor.pageCount||
    page.id!==String(sequence).padStart(16,'0')+'_'+String(pageIndex).padStart(3,'0')||
    rows.some(row=>!docId(row.documentId)||!row.employeeId||
      Object.keys(explicitProfileFields(row.fields||{})).length!==Object.keys(row.fields||{}).length)){
    throw Error('STAFF_DIRECTORY_EDIT_HISTORY_INVALID');
  }
  const live=await tx.getAll(...rows.map(row=>db.collection('employees').doc(row.documentId)));
  const targets=await tx.getAll(...rows.map(row=>target.collection('employees').doc(row.documentId)));
  const applied=[];
  for(const [i,row] of rows.entries()){
    const latest=live[i].data(),staged=targets[i].data();
    const identify=record=>canonical(record.employeeIdNormalized||record.employeeId||row.documentId);
    if(!latest||identify(latest)!==row.employeeId)continue;
    if(staged&&identify(staged)!==row.employeeId)throw Error('STAFF_DIRECTORY_EDIT_TARGET_CONFLICT');
    if(!staged&&!row.create)continue;
    const current=Object.fromEntries(Object.entries(row.fields).filter(([key,value])=>isDeepStrictEqual(latest[key],value)));
    if(!staged||Object.keys(current).length){
      const fields=!staged?{employeeId:row.employeeId,employeeIdNormalized:row.employeeId,...current}:current;
      tx.set(targets[i].ref,fields,{merge:true});
      applied.push([row.documentId,fields]);
    }
  }
  return {staffEditCursor:{sequence,id:page.id,pageIndex,pageCount},staffEditProjectionComplete:false,digestInput:applied};
}
module.exports={STAFF_REVISION,staffRevision,prepareStaffEdits,prepareStaffPage};
