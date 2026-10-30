'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
const contextAddition=`      // These are non-secret routing context fields. The legacy UID-less path
      // below deliberately continues to send only {type:'notification'}.
      recordId: String(notification.recordId || notification.data?.recordId || ""),
      dateKey: String(notification.dateKey || notification.data?.dateKey || ""),
      dailyClinicalAudience: String(notification.dailyClinicalAudience || notification.data?.dailyClinicalAudience || ""),
      directoryId: String(notification.directoryId || notification.data?.directoryId || ""),
      timeBalanceSubtype: String(notification.timeBalanceSubtype || notification.data?.timeBalanceSubtype || ""),
      timeBackRequestId: String(notification.timeBackRequestId || notification.data?.timeBackRequestId || ""),
      claimId: String(notification.claimId || notification.data?.claimId || ""),
`;
module.exports=function originalReviewedBytes(file,bytes){
 let text=bytes.toString('utf8'),before;
 if(file==='functions/index.js'){
  assert.equal(sha(bytes),'A50AF51EF204483742E301E640E4959B8E233A7DF3814BE85A23AA0B794526CB','Unreviewed Function source');
  assert.equal(text.split(contextAddition).length,2,'Exactly one approved payload addition');
  text=text.replace(contextAddition,'');before='A821BC287C7EA3E385923D92121CC4A4332ED1F62BE0EF63FD13C011FFA77BAA';
 }else if(file==='app.json'){
  assert.equal(sha(bytes),'1E666EC44473E86A6E847CE36443DEC38AF49965A920C630AA61B9E42B2B3050','Unreviewed native metadata');
  for(const[from,to]of [['"version": "1.28.87"','"version": "1.28.86"'],['"buildNumber": "137"','"buildNumber": "136"'],['"versionCode": 137','"versionCode": 136']]){assert.equal(text.split(from).length,2);text=text.replace(from,to);}
  before='19C2B947E78E40C62C95C6DDC1EB38A972E1D3C369E100FC8C904A233FDD9188';
 }else throw Error('Unreviewed delta path');
 const original=Buffer.from(text);assert.equal(sha(original),before,'Immutable original bytes must be reconstructed exactly');return original;
};
