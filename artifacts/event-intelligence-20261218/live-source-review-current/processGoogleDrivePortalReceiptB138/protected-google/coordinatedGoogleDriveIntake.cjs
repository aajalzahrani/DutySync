'use strict';
const {bindGoogleDriveHead}=require('./sourceFreshnessEvidence.cjs');
const {inspectPeriodInventory,selectScope,snapshot}=require('./periodInventory.cjs');
const https=require('node:https'),crypto=require('node:crypto'),S=Object.freeze({folder:'1ZIjc9fsHH-RjWXbcTKmf0hKHSGrnCcGw',reader:'dutysync-drive-pilot@dutysync-drive-pilot-b7058bf5.iam.gserviceaccount.com',maxBytes:16*1024*1024}),R=require('./coordinatedGoogleDriveReadRetry.cjs');
const need=(x,c)=>{if(!x)throw Error(c);};const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',folderMime='application/vnd.google-apps.folder';
const tokenOk=t=>typeof t==='string'&&t.length>=20&&t.length<=8192&&/^[A-Za-z0-9._~+\/-]+=*$/.test(t);
const TYPES=Object.freeze(['cc','gc','ambulatory','admin','staff_data','personnel_file']);
function folderFor(type){
 if(!TYPES.includes(type)) throw Error('GOOGLE_INVALID_REQUEST');
 return S.folder;
}
function descriptor(m){return {id:m.id,fileName:m.name,version:m.version,size:m.size,md5:m.md5Checksum.toLowerCase(),sha256:(m.sha256Checksum||'').toLowerCase()};}
const fields='id,name,mimeType,parents,trashed,version,size,md5Checksum,sha256Checksum,capabilities(canDownload),modifiedTime,driveId,headRevisionId';
function createRequest(send=(opts,callback)=>https.request(opts,callback)){
 return function request({host,path,method,token,body,limit,timeoutMs=45000}){
 need((host==='iamcredentials.googleapis.com'&&method==='POST'&&path==='/v1/projects/-/serviceAccounts/'+S.reader+':generateAccessToken'&&body===JSON.stringify({scope:['https://www.googleapis.com/auth/drive.readonly'],lifetime:'300s'}))||(host==='www.googleapis.com'&&method==='GET'&&/^\/drive\/v3\/files(?:\/[A-Za-z0-9_-]{10,200}(?:\/revisions\/[A-Za-z0-9_-]{1,200})?)?\?/.test(path)&&body===undefined),'REQUEST_SCOPE');
 need(tokenOk(token)&&Number.isInteger(limit)&&limit>0&&limit<=S.maxBytes,'REQUEST_LIMIT');need(Number.isInteger(timeoutMs)&&timeoutMs>=1&&timeoutMs<=45000,'REQUEST_TIMEOUT_LIMIT');
 return new Promise((resolve,reject)=>{let done=false,timer,req;const finish=(err,data)=>{if(done)return;done=true;clearTimeout(timer);err?reject(err):resolve(data);};const headers={Authorization:'Bearer '+token,Accept:'application/json','Accept-Encoding':'identity'};if(body!==undefined){headers['Content-Type']='application/json';headers['Content-Length']=Buffer.byteLength(body);}
 try{req=send({hostname:host,port:443,path,method,headers,agent:false,servername:host,rejectUnauthorized:true},res=>{res.on('error',e=>finish(R.networkError('GOOGLE_RESPONSE_ERROR',e)));res.on('aborted',()=>finish(Error('GOOGLE_RESPONSE_ABORTED')));res.on('close',()=>{if(!done)finish(Error('GOOGLE_RESPONSE_CLOSED'));});if(done){res.destroy();return;}if(res.statusCode!==200){const e=Error('GOOGLE_HTTP_'+res.statusCode);e.retryAfter=res.headers['retry-after'];finish(e);res.destroy();return;}if(res.headers['content-encoding']&&res.headers['content-encoding']!=='identity'){finish(Error('CONTENT_ENCODING'));res.destroy();return;}const declared=res.headers['content-length'];if(declared!==undefined&&(!/^\d+$/.test(declared)||Number(declared)>limit)){finish(Error('RESPONSE_LIMIT'));res.destroy();return;}let count=0;const chunks=[];res.on('data',b=>{if(done)return;count+=b.length;if(count>limit){finish(Error('RESPONSE_LIMIT'));res.destroy();}else chunks.push(b);});res.on('end',()=>{if(done)return;if(declared!==undefined&&count!==Number(declared))finish(Error('RESPONSE_LENGTH'));else finish(null,Buffer.concat(chunks,count));});});req.on('error',e=>finish(R.networkError('GOOGLE_TRANSPORT',e)));timer=setTimeout(()=>{finish(Error('GOOGLE_TIMEOUT'));req.destroy();},timeoutMs);req.end(body);}catch(e){finish(R.networkError('GOOGLE_TRANSPORT',e));try{req?.destroy();}catch{}}
 });};
}
const request=createRequest();
function parse(b){try{return JSON.parse(b.toString('utf8'));}catch{throw Error('GOOGLE_JSON');}}
function version(v){return typeof v==='string'&&/^[1-9]\d{0,25}$/.test(v);}
function isId(v){return typeof v==='string'&&/^[A-Za-z0-9_-]{10,200}$/.test(v);}

// Exactly one eligible workbook for the requested type in the known schedule folder.
// No date inference, workbook parsing, source certification, or Drive writes here.
function validateFile(m,type,classify,folder){
 need(m&&isId(m.id)&&typeof m.name==='string'&&m.name.length<=240&&/\.xlsx$/i.test(m.name)&&!/[\\/\x00-\x1f]/.test(m.name)&&classify({fileName:m.name}).rosterType===type&&m.mimeType===mime&&m.trashed===false&&Array.isArray(m.parents)&&m.parents.length===1&&m.parents[0]===folder&&version(m.version)&&m.capabilities?.canDownload===true,'GOOGLE_FILE_METADATA');
 need(typeof m.size==='string'&&/^[1-9]\d{0,8}$/.test(m.size)&&Number(m.size)<=S.maxBytes&&/^[a-f0-9]{32}$/i.test(m.md5Checksum||'')&&(!m.sha256Checksum||/^[a-f0-9]{64}$/i.test(m.sha256Checksum)),'GOOGLE_FILE_INTEGRITY');
 return JSON.stringify([m.id,m.name,m.mimeType,m.parents,m.version,m.size,m.md5Checksum,m.sha256Checksum||'',m.modifiedTime||'',m.driveId||'',m.headRevisionId||'']);
}
async function readSchedule({type,classify,operatorToken,wire=request,policy={},metadataOnly=false,expectedMetadata=null,folder=folderFor(type),freshnessScope=null,scopeResolver=null,inventoryOnly=false}){
 need(TYPES.includes(type)&&typeof classify==='function'&&tokenOk(operatorToken)&&isId(folder),'GOOGLE_INPUT');
 const session=R.session(wire,()=>{}, {budget:90000,maxAttempts:scopeResolver?150:24,...policy}),tx=session.tx;
 const grant=parse(await tx({host:'iamcredentials.googleapis.com',path:'/v1/projects/-/serviceAccounts/'+S.reader+':generateAccessToken',method:'POST',token:operatorToken,body:JSON.stringify({scope:['https://www.googleapis.com/auth/drive.readonly'],lifetime:'300s'}),limit:65536},'TOKEN'));
 need(tokenOk(grant.accessToken)&&Date.parse(grant.expireTime)>Date.now()+20000,'GOOGLE_TOKEN_RESPONSE');session.tokenWindow(grant.expireTime);const token=grant.accessToken;
 async function get(id,params,op,limit=1024*1024){need(id===null||isId(id),'GOOGLE_ID');return tx({host:'www.googleapis.com',path:'/drive/v3/files'+(id?'/'+id:'')+'?'+new URLSearchParams({...params,supportsAllDrives:'true'}).toString(),method:'GET',token,limit},op);}
 async function list(){const rows=[],seen=new Set();let p;for(let i=0;i<5;i++){
 const x=parse(await get(null,{q:"'"+folder+"' in parents and trashed = false and mimeType = '"+mime+"'",fields:'nextPageToken,incompleteSearch,files('+fields+')',pageSize:'100',includeItemsFromAllDrives:'true',...(p?{pageToken:p}:{})},'LIST'));
 need(x.incompleteSearch!==true&&Array.isArray(x.files),'GOOGLE_LIST_INCOMPLETE');for(const m of x.files){need(isId(m.id)&&!seen.has(m.id),'GOOGLE_LIST_DUPLICATE');seen.add(m.id);const match=classify({fileName:m.name});if(typeof m.name==='string'&&/\.xlsx$/i.test(m.name)&&!match.fileName.startsWith('~$')&&match.rosterType===type){validateFile(m,type,classify,folder);rows.push(m);}}need(rows.length<=1,'GOOGLE_MULTIPLE_FILES');if(!x.nextPageToken){need(rows.length===1,'GOOGLE_FILE_NOT_FOUND');return rows[0];}need(typeof x.nextPageToken==='string'&&x.nextPageToken.length<=2048&&x.nextPageToken!==p,'GOOGLE_PAGINATION');p=x.nextPageToken;
 }throw Error('GOOGLE_PAGE_LIMIT');}
 // Period-aware inspection is opt-in, only for the coordinated Google-only path.
 // The old one-file behavior and its failure modes remain for legacy/dual mode.
 async function listInventory(){const rows=[],seen=new Set(),tokens=new Set();let p;
  for(let i=0;i<5;i++){
   const x=parse(await get(null,{q:"'"+folder+"' in parents and trashed = false",fields:'nextPageToken,incompleteSearch,files('+fields+')',pageSize:'100',includeItemsFromAllDrives:'true',...(p?{pageToken:p}:{})},'LIST'));
   need(x.incompleteSearch!==true&&Array.isArray(x.files),'GOOGLE_LIST_INCOMPLETE');
   for(const row of x.files){need(isId(row.id)&&!seen.has(row.id),'GOOGLE_LIST_DUPLICATE');seen.add(row.id);rows.push(row);}
   if(!x.nextPageToken)return rows;
   need(typeof x.nextPageToken==='string'&&x.nextPageToken.length<=2048&&!tokens.has(x.nextPageToken),'GOOGLE_PAGINATION');tokens.add(x.nextPageToken);p=x.nextPageToken;
  }throw Error('GOOGLE_PAGE_LIMIT');
 }
 async function readVerified(row){const sig=validateFile(row,type,classify,folder);
  const meta=async()=>validateFile(parse(await get(row.id,{fields},'METADATA')),type,classify,folder);
  need(await meta()===sig,'GOOGLE_FILE_CHANGED');
  const b=await get(row.id,{alt:'media'},'MEDIA',Number(row.size));
  need(Buffer.isBuffer(b)&&b.length===Number(row.size)&&crypto.createHash('md5').update(b).digest('hex')===row.md5Checksum.toLowerCase()&&crypto.createHash('sha256').update(b).digest('hex')===row.sha256Checksum,'GOOGLE_MEDIA_HASH');
  need(await meta()===sig,'GOOGLE_FILE_CHANGED');return b;
 }
 let verifiedInventory=null;
 if(scopeResolver){need(typeof scopeResolver==='function'&&(inventoryOnly||freshnessScope?.type===type),'GOOGLE_SCOPE_REQUIRED');
  verifiedInventory=await inspectPeriodInventory({folder,type,list:listInventory,readVerified,resolve:scopeResolver,classify});
  if(inventoryOnly)return {...verifiedInventory,...session.stats()};
 }else need(!inventoryOnly,'GOOGLE_SCOPE_REQUIRED');
 const m=verifiedInventory?selectScope(verifiedInventory.inventory,freshnessScope):await list(),sig=validateFile(m,type,classify,folder);
 async function readHead(){return parse(await get(m.id,{fields},'METADATA'));}
 async function meta(){return validateFile(await readHead(),type,classify,folder);}
 const before=await readHead();
 need(validateFile(before,type,classify,folder)===sig,'GOOGLE_FILE_CHANGED');
 let freshness;
 if(freshnessScope){
  need(freshnessScope.type===type&&typeof before.headRevisionId==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(before.headRevisionId),'GOOGLE_HEAD_REVISION_UNVERIFIED');
  const revision=parse(await tx({host:'www.googleapis.com',path:'/drive/v3/files/'+m.id+'/revisions/'+before.headRevisionId+'?fields=id%2CmodifiedTime%2Cmd5Checksum%2Csize',method:'GET',token,limit:65536},'METADATA'));
  freshness=bindGoogleDriveHead(freshnessScope,folder,before,revision,await readHead());
 }
 const metadata=descriptor(m);need(!expectedMetadata||JSON.stringify(metadata)===JSON.stringify(expectedMetadata),'GOOGLE_FILE_CHANGED');if(metadataOnly){if(verifiedInventory)need(snapshot(await listInventory(),folder)===verifiedInventory.inventoryDigest,'GOOGLE_FILE_CHANGED');return {fileName:m.name,metadata,...(freshness?{freshness}:{}),...session.stats()};}const b=await get(m.id,{alt:'media'},'MEDIA',Number(m.size));need(Buffer.isBuffer(b)&&b.length===Number(m.size)&&crypto.createHash('md5').update(b).digest('hex')===m.md5Checksum.toLowerCase(),'GOOGLE_MEDIA_HASH');const sha=crypto.createHash('sha256').update(b).digest('hex');need(!m.sha256Checksum||sha===m.sha256Checksum.toLowerCase(),'GOOGLE_MEDIA_HASH');need(await meta()===sig&&(verifiedInventory?snapshot(await listInventory(),folder)===verifiedInventory.inventoryDigest:validateFile(await list(),type,classify,folder)===sig),'GOOGLE_FILE_CHANGED');return {fileName:m.name,bytes:b,sha256:sha,metadata,...(freshness?{freshness}:{}),...session.stats()};
}
async function runtimeRead({type,classify,metadataOnly=false,expectedMetadata=null,freshnessScope=null,scopeResolver=null,inventoryOnly=false}){
 // ADC from the deployed runtime; no stored refresh token, key, or user token.
 const {GoogleAuth}=require('google-auth-library');const auth=new GoogleAuth({scopes:['https://www.googleapis.com/auth/cloud-platform']});const t=await auth.getAccessToken();return readSchedule({type,classify,operatorToken:t,metadataOnly,expectedMetadata,freshnessScope,scopeResolver,inventoryOnly});
}

// Verify the same provider revision just before sending the atomic Firestore write.
async function verifyRuntimeHead(expected,type){
 if(!TYPES.includes(type)||!isId(expected?.id))return false;
 const {GoogleAuth}=require('google-auth-library');
 const operatorToken=await new GoogleAuth({scopes:['https://www.googleapis.com/auth/cloud-platform']}).getAccessToken();
 const response=await request({host:'iamcredentials.googleapis.com',path:'/v1/projects/-/serviceAccounts/'+S.reader+':generateAccessToken',
  method:'POST',token:operatorToken,body:JSON.stringify({scope:['https://www.googleapis.com/auth/drive.readonly'],lifetime:'300s'}),limit:65536,timeoutMs:6000}).catch(error=>{throw Error('GOOGLE_IMPORT_UNCONFIRMED',{cause:error});});
 const grant=parse(response);
 if(!tokenOk(grant.accessToken))throw Error('GOOGLE_IMPORT_UNCONFIRMED');
 let head;
 try{head=parse(await request({host:'www.googleapis.com',path:'/drive/v3/files/'+expected.id+'?'+new URLSearchParams({fields,supportsAllDrives:'true'}),
  method:'GET',token:grant.accessToken,limit:65536,timeoutMs:6000}));}
 catch(error){if(error.message==='GOOGLE_HTTP_404')return false;throw Error('GOOGLE_IMPORT_UNCONFIRMED',{cause:error});}
 return head.id===expected.id&&head.name===expected.fileName&&head.mimeType===mime&&head.trashed===false&&
  head.parents?.length===1&&head.parents[0]===S.folder&&head.capabilities?.canDownload===true&&
  head.headRevisionId===expected.revision&&head.version===expected.version&&head.size===expected.size&&
  head.sha256Checksum===expected.sha256&&head.md5Checksum===expected.md5;
}
module.exports={readSchedule,runtimeRead,createRequest,TYPES,SCOPE:S,folderFor,verifyRuntimeHead};

