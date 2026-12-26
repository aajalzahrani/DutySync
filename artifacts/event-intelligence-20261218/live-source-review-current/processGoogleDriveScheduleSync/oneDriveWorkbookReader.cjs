'use strict';

const {createHash}=require('node:crypto');
const {bindGraphContentRevision}=require('./sourceFreshnessEvidence.cjs');
const ID=/^[A-Za-z0-9_!.-]{1,200}$/;
const SHA=/^[a-f0-9]{64}$/;
const XLSX='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const GRAPH='https://graph.microsoft.com';
const graphFields='id,name,parentReference,file,cTag,size,deleted';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
function ensure(ok,code){if(!ok)throw Error(code);}
function id(value){ensure(typeof value==='string'&&ID.test(value)&&!['.','..'].includes(value),'GRAPH_ID_UNVERIFIED');return encodeURIComponent(value);}

function createOneDriveWorkbookReader({driveId,folderId,downloadHosts,readToken,classify,knownDigest,recordDigest,maxWorkbookBytes,fetchImpl=fetch}) {
  const root='/v1.0/drives/'+id(driveId)+'/items/';
  const listPath=root+id(folderId)+'/children';
  ensure(Array.isArray(downloadHosts)&&downloadHosts.length>0&&downloadHosts.every(x=>/^[A-Za-z0-9.-]+$/.test(x)),'GRAPH_DOWNLOAD_ORIGIN_REQUIRED');
  ensure(Number.isSafeInteger(maxWorkbookBytes)&&maxWorkbookBytes>0,'GRAPH_WORKBOOK_LIMIT_REQUIRED');

  async function response(url,token,redirect) {
    return fetchImpl(url,{redirect,signal:AbortSignal.timeout(20000),
      headers:token?{Authorization:'Bearer '+token,Accept:'application/json'}:{}});
  }
  async function readJson(url,token){
    const r=await response(url,token,'error');
    ensure(r.status===200,'GRAPH_METADATA_HTTP_'+r.status);
    let size=0;
    const chunks=[];
    for await (const part of r.body) {
      size+=part.length;
      ensure(size<=2*1024*1024,'GRAPH_METADATA_LIMIT');
      chunks.push(Buffer.from(part));
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }
  function selectedItem(rows,type) {
    return rows.filter(row=>{
      if(!row.file||row.deleted||row.file.mimeType!==XLSX||typeof row.name!=='string'||!/\.xlsx$/i.test(row.name))return false;
      const picked=classify({fileName:row.name});
      return picked.rosterType===type&&!picked.fileName.startsWith('~$');
    });
  }
  async function list(type,token){
    let next=GRAPH+listPath+'?'+new URLSearchParams({'$select':graphFields,'$top':'100'});
    const rows=[],pages=new Set();
    while(next){
      const url=new URL(next);
      ensure(url.origin===GRAPH&&url.pathname===listPath&&!url.username&&!url.password&&!pages.has(next)&&pages.size<20,'GRAPH_LIST_UNVERIFIED');
      pages.add(next);
      const page=await readJson(url,token);
      ensure(Array.isArray(page.value),'GRAPH_LIST_UNVERIFIED');
      rows.push(...selectedItem(page.value,type));
      ensure(rows.length<=1,'GRAPH_AMBIGUOUS_WORKBOOK');
      next=page['@odata.nextLink'];
    }
    return rows[0];
  }
  async function item(itemId,token) {
    const route=root+id(itemId);
    const row=await readJson(GRAPH+route+'?'+new URLSearchParams({'$select':graphFields}),token);
    ensure(row.id===itemId&&row.parentReference?.id===folderId&&row.parentReference?.driveId===driveId&&row.file?.mimeType===XLSX&&
      !row.deleted&&typeof row.cTag==='string'&&row.cTag.length<=512&&Number.isSafeInteger(row.size)&&
      row.size>0&&row.size<=maxWorkbookBytes,'GRAPH_ITEM_UNVERIFIED');
    const version=await readJson(GRAPH+route+'/versions/current',token);
    ensure(version.id&&typeof version.lastModifiedDateTime==='string','GRAPH_CONTENT_REVISION_UNVERIFIED');
    return {row:{...row,currentVersionId:version.id},version};
  }
  async function media(itemId,expectedSize,token){
    const reply=await response(GRAPH+root+id(itemId)+'/content',token,'manual');
    let r=reply;
    if(reply.status===302){
      await reply.body?.cancel();
      const url=new URL(reply.headers.get('location')||'');
      ensure(url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&downloadHosts.includes(url.hostname),'GRAPH_DOWNLOAD_ORIGIN_REJECTED');
      // The Graph bearer is deliberately scoped to graph.microsoft.com.
      r=await response(url,null,'error');
    }
    ensure(r.status===200,'GRAPH_MEDIA_HTTP_'+r.status);
    let size=0;
    const chunks=[];
    for await (const part of r.body){
      size+=part.length;
      ensure(size<=expectedSize,'GRAPH_MEDIA_SIZE_CHANGED');
      chunks.push(Buffer.from(part));
    }
    ensure(size===expectedSize,'GRAPH_MEDIA_SIZE_CHANGED');
    return Buffer.concat(chunks,size);
  }
  return async function read(scope,{wantBytes=false,expected=null}={}){
    const token=await readToken();
    ensure(typeof token==='string'&&/^[A-Za-z0-9._~+/=-]+$/.test(token),'GRAPH_AUTHORITY_UNAVAILABLE');
    const selected=await list(scope.type,token);
    if(!selected)return {status:'verified_empty',candidates:[]};
    const before=await item(selected.id,token);
    ensure(before.row.name===selected.name&&before.row.cTag===selected.cTag,'GRAPH_ITEM_CHANGED');
    const binding={itemId:before.row.id,cTag:before.row.cTag,versionId:before.version.id};
    const metadataHash=String(before.row.file.hashes?.sha256Hash||'').toLowerCase();
    const knownHash=String(await knownDigest(binding)||'').toLowerCase();
    let digest=SHA.test(metadataHash)?metadataHash:knownHash;
    if(SHA.test(metadataHash)&&SHA.test(knownHash))ensure(metadataHash===knownHash,'GRAPH_DIGEST_CHANGED');
    let bytes;
    if(wantBytes||!SHA.test(digest)){
      bytes=await media(selected.id,before.row.size,token);
      const observed=sha(bytes);
      ensure(!SHA.test(digest)||digest===observed,'GRAPH_MEDIA_DIGEST_CHANGED');
      digest=observed;
    }
    const after=await item(selected.id,token);
    ensure(before.version.lastModifiedDateTime===after.version.lastModifiedDateTime,'GRAPH_CONTENT_REVISION_CHANGED');
    const candidate=bindGraphContentRevision(scope,before.row,before.version,after.row,{...binding,sha256:digest});
    if(bytes) {
      const last=await list(scope.type,token);
      ensure(last?.id===selected.id&&last.cTag===selected.cTag,'GRAPH_SELECTION_CHANGED');
      await recordDigest(binding,digest);
    }
    ensure(!expected||(expected.revision===candidate.revision&&expected.sha256===candidate.sha256&&
      expected.freshnessAt===candidate.freshnessAt),'GRAPH_WINNER_CHANGED');
    return {status:'verified',candidates:[candidate],fileName:before.row.name,...(wantBytes?{bytes}:{})};
  };
}
module.exports={createOneDriveWorkbookReader};
