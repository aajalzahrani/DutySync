'use strict';
const {createHash}=require('node:crypto');
const HASH=/^[a-f0-9]{64}$/;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

const PRIVATE_BUCKET='dutysync-onedrive-sync-440521834388';
function createPrivateWorkbookBlobs({bucket,maxWorkbookBytes}){
  if(bucket?.name!==PRIVATE_BUCKET || !Number.isSafeInteger(maxWorkbookBytes)||maxWorkbookBytes<1)throw Error('PRIVATE_WORKBOOK_STORAGE_UNVERIFIED');
  function accept(object){
    if(typeof object!=='string'||!/^unifiedWorkbookInput\/(?:(?:manual|onedrive)\/[A-Za-z0-9_-]{1,80}|channel\/[a-f0-9]{64})\/[a-f0-9]{64}$/.test(object))throw Error('WORKBOOK_BLOB_SCOPE_INVALID');
  }
  async function pinned(path,generation,digest){
    accept(path);
    if(!HASH.test(digest||'') || (path.startsWith('unifiedWorkbookInput/channel/')&&!path.endsWith('/'+digest)))throw Error('WORKBOOK_BLOB_SCOPE_INVALID');
    if(!/^[1-9]\d*$/.test(String(generation)))throw Error('WORKBOOK_BLOB_GENERATION_UNVERIFIED');
    const file=bucket.file(path,{generation:String(generation)});
    const [metadata]=await file.getMetadata();
    if(String(metadata.generation)!==String(generation)||Number(metadata.size)<1||Number(metadata.size)>maxWorkbookBytes||
       metadata.metadata?.sourceSha256!==digest)throw Error('WORKBOOK_BLOB_METADATA_UNVERIFIED');
    const [bytes]=await file.download({validation:'crc32c'});
    if(bytes.length!==Number(metadata.size)||hash(bytes)!==digest)throw Error('WORKBOOK_BLOB_INTEGRITY_CHANGED');
    return bytes;
  }
  async function storeCreateOnly(path,bytes,digest) {
    accept(path);
    if(!HASH.test(digest||'') || (path.startsWith('unifiedWorkbookInput/channel/')&&!path.endsWith('/'+digest)))throw Error('WORKBOOK_BLOB_SCOPE_INVALID');
    if(!HASH.test(digest)||!Buffer.isBuffer(bytes)||bytes.length<1||bytes.length>maxWorkbookBytes||
       hash(bytes)!==digest)throw Error('WORKBOOK_BLOB_INPUT_INVALID');
    const file=bucket.file(path);
    try {
      await file.save(bytes,{resumable:false,validation:'crc32c',preconditionOpts:{ifGenerationMatch:0},
        metadata:{contentType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',metadata:{sourceSha256:digest}}});
    } catch(error) {
      if(![408,412,429,500,502,503,504,'ETIMEDOUT','ECONNRESET'].includes(error?.code))throw error;
      // Reconcile the object through its generation and hashes. Do not retry
      // a possibly committed create from this code path.
    }
    const [head]=await file.getMetadata();
    await pinned(path,head.generation,digest);
    return {generation:String(head.generation),sha256:digest};
  }
  return {storeCreateOnly,readPrivateBlob:(blob,digest)=>pinned(blob.path,blob.generation,digest)};
}
module.exports={createPrivateWorkbookBlobs,PRIVATE_BUCKET};

