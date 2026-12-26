'use strict';

const {randomUUID,createHash}=require('node:crypto');
const {parseInstant}=require('./workbookFreshness.cjs');

const ID=/^[A-Za-z0-9_!.-]{1,200}$/;
const HEX=/^[a-f0-9]{64}$/;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const failure=code=>{throw Error(code);};

function createPowerAutomateWorkbookReader({discover,classify,driveId,folderId,maxWorkbookBytes,now=Date.now}) {
  if(typeof discover!=='function'||!ID.test(driveId||'')||!ID.test(folderId||'')||
      !Number.isSafeInteger(maxWorkbookBytes)||maxWorkbookBytes<1)failure('GRAPH_FLOW_BINDING_UNAVAILABLE');
  return async function read(scope,{wantBytes=false,expected}={}) {
    const requestId=randomUUID();
    const start=now();
    const result=await discover({requestId,driveId,folderId,type:scope.type,wantBytes});
    if(result?.status==='unavailable')failure('GRAPH_FLOW_SOURCE_UNAVAILABLE');
    if(result?.requestId!==requestId||result.driveId!==driveId||result.folderId!==folderId||
        result.complete!==true||!Array.isArray(result.items)||result.items.length>2000||
        !Number.isSafeInteger(result.observedAtMs)||result.observedAtMs<start-15000||
        result.observedAtMs>now()+15000)failure('GRAPH_FLOW_SNAPSHOT_UNVERIFIED');
    const seen=new Set();
    const matching=[];
    for(const item of result.items){
      if(!ID.test(item?.id||'')||seen.has(item.id)||item.parentId!==folderId)failure('GRAPH_FLOW_DISCOVERY_INVALID');
      seen.add(item.id);
      if(item.kind==='folder')continue;
      if(item.kind!=='file'||typeof item.name!=='string')failure('GRAPH_FLOW_DISCOVERY_INVALID');
      if(!/\.xlsx$/i.test(item.name)||item.name.startsWith('~$')||
         classify({fileName:item.name}).rosterType!==scope.type)continue;
      matching.push(item);
    }
    if(matching.length>1)failure('GRAPH_FLOW_AMBIGUOUS_WORKBOOK');
    if(!matching.length){
      if(expected)failure('GRAPH_FLOW_WINNER_CHANGED');
      return {status:'verified_empty',candidates:[]};
    }
    const item=matching[0];
    const before=item.before,after=item.after;
    const version=metadata=>JSON.stringify([metadata?.id,metadata?.contentRevision,
      metadata?.contentChangedAt,metadata?.size,metadata?.sha256]);
    if(before?.id!==item.id||after?.id!==item.id||version(before)!==version(after)||
        before?.evidence!=='provider_content_revision'||after?.evidence!==before.evidence||
        !ID.test(before?.contentRevision||'')||!HEX.test(before?.sha256||'')||
        !Number.isSafeInteger(before?.size)||before.size<1||before.size>maxWorkbookBytes)failure('GRAPH_FLOW_REVISION_UNVERIFIED');
    const freshnessAt=parseInstant(before.contentChangedAt).utc;
    if(Date.parse(freshnessAt)>now()+15000)failure('GRAPH_FLOW_REVISION_TIME_INVALID');
    const candidate={...scope,source:'onedrive',evidenceKind:'power_automate_content_revision',
      revision:driveId+'/'+item.id+'/'+before.contentRevision,sha256:before.sha256,freshnessAt,validation:'unvalidated'};
    if(expected&&(expected.revision!==candidate.revision||expected.sha256!==candidate.sha256||
        expected.freshnessAt!==candidate.freshnessAt))failure('GRAPH_FLOW_WINNER_CHANGED');
    if(!wantBytes)return {status:'verified',candidates:[candidate],fileName:item.name};
    if(typeof item.base64!=='string'||item.base64.length>Math.ceil(maxWorkbookBytes/3)*4)failure('GRAPH_FLOW_MEDIA_UNVERIFIED');
    const bytes=Buffer.from(item.base64,'base64');
    if(bytes.length!==before.size||bytes.toString('base64')!==item.base64||sha(bytes)!==before.sha256)failure('GRAPH_FLOW_MEDIA_UNVERIFIED');
    return {status:'verified',candidates:[candidate],fileName:item.name,bytes};
  };
}
module.exports={createPowerAutomateWorkbookReader};

