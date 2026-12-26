'use strict';
// The transport does not enable imports or create any control documents.
const types=['cc','gc','ambulatory','admin','staff_data','personnel_file'];
const BUCKET='dutysync-onedrive-sync-440521834388';
const ORIGIN='https://dutysync-upload-440521834388.web.app';
const MAX=16*1024*1024;
const {readQualifiedRelease}=require('./googleOnlyPortalChannel.cjs');
const {checkSlotName}=require('./portalSlotValidation.cjs');
function qualified(state){try{readQualifiedRelease(state);return true;}catch(_){return false;}}
function createHandler({origin=ORIGIN,files,principal,readControl,runtimeFor,liveEnabled=process.env.PORTAL_LIVE_ENABLED==='true',maxTransportBytes=MAX,classifyName=input=>require('./portal-classifier.cjs').classifyOneDriveFile(input)}){
 if(!Number.isSafeInteger(maxTransportBytes)||maxTransportBytes<1||maxTransportBytes>MAX)throw Error('PORTAL_TRANSPORT_LIMIT_INVALID');
 const json=(res,code,data)=>res.status(code).json(data);
 return async function(req,res){
  res.set('Cache-Control','no-store');res.set('X-Content-Type-Options','nosniff');
  res.set('Referrer-Policy','no-referrer');res.set('X-Frame-Options','DENY');
  res.set('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  res.set('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
  const route=req.path;
  if(req.method==='GET'){
   if(route==='/healthz') return json(res,200,{service:'DutySync Workbook Portal',release:'B138',transport:'ready'});
   const f=files[route];if(!f)return json(res,404,{status:'NOT_FOUND'});
   return res.status(200).type(f.type).send(f.body);
  }
  if(route!=='/workbook-channel-intake')return json(res,404,{status:'NOT_FOUND'});
  if(req.method!=='POST')return json(res,405,{status:'METHOD_NOT_ALLOWED'});
  if(req.get('Origin')!==origin || (req.get('Sec-Fetch-Site')&&req.get('Sec-Fetch-Site')!=='same-origin'))return json(res,403,{status:'UPLOADER_NOT_AUTHORIZED'});
  const token=/^Bearer ([^\s]+)$/.exec(req.get('Authorization')||'')?.[1];
  if(!token||token.length>8192)return json(res,401,{status:'AUTH_REQUIRED'});
  if(!Buffer.isBuffer(req.rawBody)||!req.rawBody.length||req.rawBody.length>maxTransportBytes)return json(res,413,{status:'WORKBOOK_SIZE_INVALID'});
  try{
   // Authenticate before reading or staging workbook content. Re-evaluated by the
   // pinned channel runtime again at intake and before the receipt is committed.
   await principal(token);
   const state=await readControl(); const ready=liveEnabled===true&&qualified(state);
   if(req.get('Content-Type')==='application/json'){
    if(req.rawBody.length>2048)return json(res,400,{status:'WORKBOOK_INPUT_INVALID'});
    let body;try{body=JSON.parse(req.rawBody.toString('utf8'))}catch{return json(res,400,{status:'WORKBOOK_INPUT_INVALID'})}
    if(body?.action==='access'&&Object.keys(body).length===1)return json(res,200,{status:'ACCESS_VERIFIED',uploadReady:ready,maxBytes:ready?Math.min(readQualifiedRelease(state).limit,maxTransportBytes):0});
    if(body?.action==='validateName'){
     if(Object.keys(body).sort().join(',')!=='action,fileName,size,type')return json(res,400,{status:'WORKBOOK_INPUT_INVALID'});
     const limit=ready?Math.min(readQualifiedRelease(state).limit,maxTransportBytes):maxTransportBytes;
     if(!Number.isSafeInteger(body.size)||body.size<1||body.size>limit)return json(res,413,{status:'WORKBOOK_SIZE_INVALID'});
     const result=checkSlotName({fileName:body.fileName,type:body.type,classifyName});
     return json(res,result.status==='WORKBOOK_NAME_VERIFIED'?200:422,{...result,uploadReady:ready,maxBytes:limit});
    }
    if(!['status','statusSummary','ownerCapability','ownerHistory','ownerList','ownerDetail','ownerRetry','ownerRecover','ownerCancel','ownerClearObsolete','ownerSyncNow'].includes(body?.action)||req.rawBody.length>512)return json(res,400,{status:'WORKBOOK_INPUT_INVALID'});
   } else if(req.get('Content-Type')!=='application/octet-stream')return json(res,415,{status:'WORKBOOK_INPUT_INVALID'});
   if(!ready)return json(res,503,{status:'INTAKE_UNAVAILABLE'});
   if(req.get('Content-Type')==='application/octet-stream'){
    let name;try{name=decodeURIComponent(req.get('X-Workbook-Name')||'')}catch{return json(res,400,{status:'WORKBOOK_INPUT_INVALID'})}
    // The qualified Drive admission module only admits .xlsx, so never accept
    // legacy/macro formats into a queue that cannot consume them.
    if(!/\.xlsx$/i.test(name))return json(res,422,{status:'WORKBOOK_INVALID'});
    const result=checkSlotName({fileName:name,type:req.get('X-Workbook-Type'),classifyName});
    if(result.status!=='WORKBOOK_NAME_VERIFIED')return json(res,422,result);
    const limit=Math.min(readQualifiedRelease(state).limit,maxTransportBytes);
    if(req.rawBody.length>limit)return json(res,413,{status:'WORKBOOK_SIZE_INVALID'});
   }
   const runtime=await runtimeFor(state);return await runtime.web(req,res);
  }catch(error){
   if(error?.message==='UPLOADER_NOT_AUTHORIZED')return json(res,403,{status:'UPLOADER_NOT_AUTHORIZED'});
   if(error?.message==='AUTH_REQUIRED'||['auth/id-token-expired','auth/id-token-revoked','auth/argument-error','auth/invalid-id-token','auth/user-disabled'].includes(error?.code))return json(res,401,{status:'AUTH_REQUIRED'});
   return json(res,503,{status:'INTAKE_UNAVAILABLE'});
  }
 };
}
module.exports={qualified,createHandler,ORIGIN,MAX,BUCKET};
