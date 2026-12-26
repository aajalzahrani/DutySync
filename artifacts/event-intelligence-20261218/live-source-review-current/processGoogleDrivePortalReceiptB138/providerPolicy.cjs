'use strict';
// The policy is server-owned and tied to the cutover release, never a caller flag.
const DUAL='dual_v1', GOOGLE='google_only_v1';
function policy(value){
  if(value===undefined||value===null||value===DUAL)return DUAL;
  if(value===GOOGLE)return GOOGLE;
  throw Error('PROVIDER_POLICY_INVALID');
}
function sources(value){return policy(value)===GOOGLE?['google_drive','manual_upload']:['google_drive','onedrive','manual_upload'];}
function samePolicy(a,b){return policy(a)===policy(b);}
function writerBinding(value){
  if(value?.transport!=='apps_script_owner_v1'||!((value.owner==='dutysyncapp@gmail.com'&&value.folderId==='1ij5aMf3nsCQqt0JWr48HybI-jwMPEGZj')||(value.owner==='aajalzahrani@gmail.com'&&value.folderId==='1QttpqPRawRFD1MDJTwJItsHibiny-Dyj'))||value.qualifiedWriter!==true||
    !/^[A-Za-z0-9_-]{10,200}$/.test(value.folderId||'')||value.folderId==='1ZIjc9fsHH-RjWXbcTKmf0hKHSGrnCcGw'||
    !/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,250}\/exec$/.test(value.endpoint||'')||
    !/^projects\/440521834388\/secrets\/dutysync-b138-owner-drive-writer\/versions\/[1-9]\d*$/.test(value.secretVersion||''))throw Error('GOOGLE_OWNER_WRITER_BINDING_UNVERIFIED');
  return value;
}
module.exports={DUAL,GOOGLE,policy,sources,samePolicy,writerBinding};
