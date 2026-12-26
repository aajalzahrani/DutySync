'use strict';

const {createHash}=require('node:crypto');
const HASH=/^[a-f0-9]{64}$/;
const ID=/^[A-Za-z0-9_-]{10,200}$/;
const MIME='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const API='https://www.googleapis.com/drive/v3';

function createPrivateDriveWriter({readToken,folderId,maxWorkbookBytes,fetchImpl=fetch}) {
  if(!ID.test(folderId||'')||!Number.isSafeInteger(maxWorkbookBytes)||maxWorkbookBytes<1)throw Error('GOOGLE_PRIVATE_STAGING_UNCONFIGURED');
  async function request(url,options={}) {
    const token=await readToken();
    if(typeof token!=='string'||!token)throw Error('GOOGLE_PRIVATE_TOKEN_UNAVAILABLE');
    return fetchImpl(url,{...options,redirect:'error',signal:AbortSignal.timeout(45000),
      headers:{...options.headers,Authorization:'Bearer '+token}});
  }
  async function allocate(){
    const res=await request(API+'/files/generateIds?count=1&space=drive&type=files');
    if(!res.ok)throw Error('GOOGLE_PRIVATE_ID_HTTP_'+res.status);
    const ids=(await res.json()).ids;
    if(!Array.isArray(ids)||ids.length!==1||!ID.test(ids[0]))throw Error('GOOGLE_PRIVATE_ID_UNVERIFIED');
    return ids[0];
  }
  async function metadata(id) {
    const fields='id,mimeType,trashed,parents,headRevisionId,sha256Checksum,size';
    const res=await request(API+'/files/'+id+'?supportsAllDrives=true&fields='+encodeURIComponent(fields));
    if(res.status===404)return null;
    if(!res.ok)throw Error('GOOGLE_PRIVATE_READ_HTTP_'+res.status);
    return res.json();
  }
  async function verify(id,digest,size){
    const before=await metadata(id);
    if(!before)return null;
    if(before.id!==id||before.trashed!==false||before.mimeType!==MIME||
        before.parents?.length!==1||before.parents[0]!==folderId||before.sha256Checksum!==digest||
        Number(before.size)!==size||!before.headRevisionId)throw Error('GOOGLE_PRIVATE_CONTENT_CONFLICT');
    const res=await request(API+'/files/'+id+'?supportsAllDrives=true&alt=media');
    if(!res.ok)throw Error('GOOGLE_PRIVATE_MEDIA_HTTP_'+res.status);
    const chunks=[];
    let observed=0;
    for await (const part of res.body) {
      observed+=part.length;
      if(observed>size||observed>maxWorkbookBytes)throw Error('GOOGLE_PRIVATE_MEDIA_LENGTH');
      chunks.push(Buffer.from(part));
    }
    if(observed!==size||sha(Buffer.concat(chunks))!==digest)throw Error('GOOGLE_PRIVATE_MEDIA_INTEGRITY');
    const after=await metadata(id);
    if(after?.headRevisionId!==before.headRevisionId||after.sha256Checksum!==digest||
        after.trashed!==false||after.parents?.length!==1||after.parents[0]!==folderId)throw Error('GOOGLE_PRIVATE_REVISION_CHANGED');
    return {fileId:id,folderId,revision:before.headRevisionId,sha256:digest};
  }
  async function upload({id,receiptId,bytes,digest}){
    if(!ID.test(id||'')||!HASH.test(receiptId||'')||!Buffer.isBuffer(bytes)||!bytes.length||
        bytes.length>maxWorkbookBytes||sha(bytes)!==digest)throw Error('GOOGLE_PRIVATE_INPUT_INVALID');
    const existing=await verify(id,digest,bytes.length);
    if(existing)return existing;
    const marker='duty-sync-'+receiptId;
    const metadata=JSON.stringify({id,name:'staged-'+receiptId+'.xlsx',parents:[folderId],mimeType:MIME});
    const body=Buffer.concat([Buffer.from('--'+marker+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+metadata+
      '\r\n--'+marker+'\r\nContent-Type: '+MIME+'\r\n\r\n'),bytes,Buffer.from('\r\n--'+marker+'--\r\n')]);
    let res;
    try {
      res=await request('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true',{
        method:'POST',headers:{'Content-Type':'multipart/related; boundary='+marker},body});
    }catch(_){
      const verified=await verify(id,digest,bytes.length);
      if(verified)return verified;
      throw Error('GOOGLE_PRIVATE_UPLOAD_UNCONFIRMED');
    }
    if(!res.ok&&![409,429,500,502,503,504].includes(res.status))throw Error('GOOGLE_PRIVATE_UPSERT_HTTP_'+res.status);
    const result=await verify(id,digest,bytes.length);
    if(!result)throw Error('GOOGLE_PRIVATE_UPLOAD_UNCONFIRMED');
    return result;
  }
  return {allocate,upload,verify,folderId};
}
module.exports={createPrivateDriveWriter};


