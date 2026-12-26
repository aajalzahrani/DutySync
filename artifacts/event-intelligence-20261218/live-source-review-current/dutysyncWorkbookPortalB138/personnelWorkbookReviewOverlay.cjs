'use strict';

const reviewEpochPath='schedulePersonnelReviewAuthority/current';
const certificateFields=[
  'evidenceSubmissionId','expiryDate','expirySource','expiryReviewEvidence','verificationStatus',
  'verificationMethod','documentDetails','verifiedAt','verifiedBy',
];
const bookingFields=['bookingEvidenceSubmissionId','bookingDate','bookingVerificationStatus','bookingVerifiedAt','bookingVerifiedBy'];
const operationalFields=['employeeVisibleStatus','status','blocksSwap','blocksDaysOff','blocksBooking'];
const fieldSet=(row,fields)=>Object.fromEntries(fields.filter(field=>Object.hasOwn(row,field)).map(field=>[field,row[field]]));
const canonicalId=value=>String(value??'').trim().toUpperCase().replace(/^0+(?=[0-9]+$)/,'');
const validKey=value=>typeof value==='string'&&/^[a-z0-9_]{1,100}$/.test(value);

function readContribution(reviewed,targetItems,verifiedEvidence,keyFor){
  const rows=targetItems.slice();
  for(const item of reviewed.items||[]){
    const key=item?.certificateKey;
    if(!validKey(key))continue;
    const certificate=verifiedEvidence.has('credential:'+item.evidenceSubmissionId);
    const booking=verifiedEvidence.has('booking:'+item.bookingEvidenceSubmissionId);
    if(!certificate&&!booking)continue;
    const matches=rows.map((value,index)=>keyFor(value.certificateKey)===key?index:-1).filter(index=>index>=0);
    if(matches.length>1)throw Error('PERSONNEL_REVIEW_CREDENTIAL_KEY_CONFLICT');
    const previous=rows[matches[0]]||fieldSet(item,['certificateKey','certificateName','certificate','itemType','required']);
    const override={
      ...(certificate?fieldSet(item,certificateFields):{}),
      ...(booking?fieldSet(item,bookingFields):{}),
      ...fieldSet(item,operationalFields),
    };
    if(certificate&&!booking&&item.bookingDate===null)override.bookingDate=null;
    const result={...previous,...override,certificateKey:key};
    if(matches.length)rows[matches[0]]=result;
    else rows.push(result);
  }
  return rows;
}

function projectNewApprovedItem(item,targetItems,kind,keyFor){
  return readContribution({items:[item]},targetItems,
    new Set([kind+':'+(kind==='booking'?item.bookingEvidenceSubmissionId:item.evidenceSubmissionId)]),keyFor);
}

async function prepareReviewedProjection({tx,db,source,target,settings,calculator}){
  if(!source.exists)return null;
  const authority=source.data();
  const employeeId=canonicalId(authority.employeeIdNormalized||authority.employeeId);
  if(employeeId!==source.id||target.id!==source.id)throw Error('PERSONNEL_REVIEW_EMPLOYEE_IDENTITY_CHANGED');
  const checks=[];
  for(const item of authority.items||[]){
    if(!validKey(item.certificateKey))continue;
    for(const [type,id,collection] of [
      ['credential',item.evidenceSubmissionId,'personnelCredentialSubmissions'],
      ['booking',item.bookingEvidenceSubmissionId,'personnelBookingSubmissions'],
    ]){
      if(typeof id==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(id))checks.push({type,id,key:item.certificateKey,ref:db.collection(collection).doc(id)});
    }
  }
  if(!checks.length)return null;
  const documents=await tx.getAll(...checks.map(check=>check.ref));
  const verified=new Set();
  for(const [i,check] of checks.entries()){
    const row=documents[i].data();
    if(!row||row.status!=='approved'||canonicalId(row.employeeId)!==employeeId||
      calculator.key(row.requirementKey)!==check.key||check.type==='credential'&&!row.storagePath)continue;
    verified.add(check.type+':'+check.id);
  }
  if(!verified.size)return null;
  const original=target.data()||{};
  const items=readContribution(authority,original.items||[],verified,calculator.key);
  return {
    employeeId,employeeIdNormalized:employeeId,staffName:original.staffName||authority.staffName||employeeId,
    items,...calculator.summarize(items,settings),
    ...(authority.lastPersonnelReviewAt?{lastPersonnelReviewAt:authority.lastPersonnelReviewAt}:{}),
  };
}
module.exports={reviewEpochPath,prepareReviewedProjection,projectNewApprovedItem};
