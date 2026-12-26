'use strict';
const {createHmac,createHash,randomBytes,timingSafeEqual}=require('node:crypto');
const {writerBinding}=require('./providerPolicy.cjs');
const {MODE,validatePlan,verifyProof}=require('./canonicalInPlace.cjs');
const ID=/^[A-Za-z0-9_-]{10,200}$/, HASH=/^[a-f0-9]{64}$/, NONCE=/^[a-f0-9]{32}$/;
const MAX=16*1024*1024;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const sign=(key,kind,payload)=>createHmac('sha256',key).update('dutysync-owner-drive-v1\n'+kind+'\n'+payload).digest('hex');
function signatureMatches(a,b){return HASH.test(a||'')&&HASH.test(b||'')&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));}
async function boundedJson(response,limit=32768){
  if(!response?.ok){
    const status=response?.status;
    if(!Number.isInteger(status)||status<100||status>599)throw Error('GOOGLE_OWNER_WRITER_HTTP_FAILED');
    const error=Object.assign(Error('GOOGLE_OWNER_WRITER_HTTP_'+status),{status});
    const retry=response.headers?.get?.('Retry-After');if(typeof retry==='string'&&retry.length<=128)error.retryAfter=retry;
    throw error;
  }
  if(!response.body)throw Error('GOOGLE_OWNER_WRITER_HTTP_FAILED');
  const chunks=[];let total=0;
  for await(const part of response.body){total+=part.length;if(total>limit)throw Error('GOOGLE_OWNER_WRITER_RESPONSE_LIMIT');chunks.push(Buffer.from(part));}
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch(_){throw Error('GOOGLE_OWNER_WRITER_RESPONSE_INVALID');}
}
async function secretFromRuntime(version){
  const {GoogleAuth}=require('google-auth-library');
  const token=await new GoogleAuth({scopes:['https://www.googleapis.com/auth/cloud-platform']}).getAccessToken();
  if(!token)throw Error('GOOGLE_OWNER_WRITER_SECRET_UNAVAILABLE');
  const r=await fetch('https://secretmanager.googleapis.com/v1/'+version+':access',{
    method:'GET',redirect:'error',signal:AbortSignal.timeout(12000),headers:{Authorization:'Bearer '+token}});
  const data=await boundedJson(r,8192);
  if(data.name!==version||typeof data.payload?.data!=='string')throw Error('GOOGLE_OWNER_WRITER_SECRET_UNVERIFIED');
  const key=Buffer.from(data.payload.data,'base64').toString('ascii');
  if(!HASH.test(key))throw Error('GOOGLE_OWNER_WRITER_SECRET_UNVERIFIED');
  return key;
}
function createOwnerDriveWriter({binding,maxWorkbookBytes,readSecret=secretFromRuntime,fetchImpl=fetch,now=Date.now,nonce=()=>randomBytes(16).toString('hex')}){
  const b=writerBinding(binding);
  const folderId=b.folderId, endpoint=b.endpoint, secretVersion=b.secretVersion;
  if(!Number.isSafeInteger(maxWorkbookBytes)||maxWorkbookBytes<1||maxWorkbookBytes>MAX)throw Error('GOOGLE_OWNER_WRITER_LIMIT');
  async function call(action,args){
    const key=await readSecret(secretVersion), n=nonce(), at=now();
    if(!HASH.test(key||'')||!NONCE.test(n||'')||!Number.isSafeInteger(at))throw Error('GOOGLE_OWNER_WRITER_REQUEST_INVALID');
    const payload=JSON.stringify({action,nonce:n,at,folderId,args});
    const body=JSON.stringify({payload,signature:sign(key,'request',payload)});
    const signal=AbortSignal.timeout(40000);
    let response;
    try{
      response=await fetchImpl(endpoint,{method:'POST',redirect:'manual',headers:{'Content-Type':'application/json'},body,signal});
      // ContentService returns its result via a one-time Google-controlled URL.
      // Never resend the signed request, workbook or secrets on the redirect.
      if([302,303].includes(response.status)){
        const location=response.headers.get('location');
        if(!location||location.length>8192)throw Error('REDIRECT');
        const u=new URL(location);
        if(u.protocol!=='https:'||u.hostname!=='script.googleusercontent.com'||u.username||u.password||u.port||u.hash)throw Error('REDIRECT');
        response=await fetchImpl(u.toString(),{method:'GET',redirect:'error',signal});
      }
    }catch(_){throw Error('GOOGLE_OWNER_WRITER_TRANSPORT_UNCONFIRMED');}
    const envelope=await boundedJson(response);
    if(typeof envelope.payload!=='string'||!signatureMatches(envelope.signature,sign(key,'response',envelope.payload)))throw Error('GOOGLE_OWNER_WRITER_RESPONSE_UNVERIFIED');
    let result;try{result=JSON.parse(envelope.payload);}catch(_){throw Error('GOOGLE_OWNER_WRITER_RESPONSE_INVALID');}
    if(result.nonce!==n||result.action!==action||result.folderId!==folderId||result.owner!==b.owner)throw Error('GOOGLE_OWNER_WRITER_RESPONSE_UNVERIFIED');
    if(result.ok!==true){const code=result.code;if(typeof code==='string'&&/^GOOGLE_OWNER_[A-Z0-9_]{1,70}$/.test(code))throw Error(code);throw Error('GOOGLE_OWNER_WRITER_REJECTED');}
    return result.value;
  }
  function proof(value,id,digest,size){
    if(!value||value.fileId!==id||value.folderId!==folderId||value.sha256!==digest||value.size!==size||
      typeof value.revision!=='string'||!/^[A-Za-z0-9_-]{1,200}$/.test(value.revision))throw Error('GOOGLE_OWNER_WRITER_PROOF_INVALID');
    return {fileId:id,folderId,revision:value.revision,sha256:digest};
  }
  function identity(id,digest,size){if(!ID.test(id||'')||!HASH.test(digest||'')||!Number.isSafeInteger(size)||size<1||size>maxWorkbookBytes)throw Error('GOOGLE_OWNER_WRITER_INPUT_INVALID');}
  return {folderId,
    async allocate(){const id=await call('allocate',{});if(!ID.test(id||''))throw Error('GOOGLE_OWNER_WRITER_ID_INVALID');return id;},
    async verify(id,digest,size){identity(id,digest,size);const value=await call('verify',{id,digest,size});return value===null?null:proof(value,id,digest,size);},
    async upload({id,receiptId,bytes,digest}){
      if(!Buffer.isBuffer(bytes)||!HASH.test(receiptId||''))throw Error('GOOGLE_OWNER_WRITER_INPUT_INVALID');
      identity(id,digest,bytes.length);if(hash(bytes)!==digest)throw Error('GOOGLE_OWNER_WRITER_INPUT_INVALID');
      const value=await call('upload',{id,receiptId,digest,size:bytes.length,bytes:bytes.toString('base64')});
      if(value?.receiptId!==receiptId)throw Error('GOOGLE_OWNER_WRITER_RECEIPT_MISMATCH');
      return proof(value,id,digest,bytes.length);
    },
    async publishScope({plan,stage}){
      validatePlan(plan);identity(plan.fileId,plan.digest,plan.size);
      if(b.publicationMode!==MODE||!stage||stage.fileId===plan.fileId||stage.folderId!==folderId||stage.sha256!==plan.digest||!ID.test(stage.fileId||'')||!/^[A-Za-z0-9_-]{1,200}$/.test(stage.revision||''))throw Error('GOOGLE_OWNER_WRITER_INPUT_INVALID');
      return verifyProof(plan,await call('publishScope',{plan,stageId:stage.fileId,stageRevision:stage.revision}));
    }
  };
}
module.exports={createOwnerDriveWriter};
