'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const {productionFunction}=require('./helpers/production-source-harness.cjs');
async function main(){
  const pkg=JSON.parse(fs.readFileSync('package.json'));
  const native=JSON.parse(fs.readFileSync('node_modules/expo/bundledNativeModules.json'));
  for(const name of ['expo-sharing','expo-file-system','expo-camera'])assert.equal(pkg.dependencies[name],native[name],name+' must match the installed SDK contract');
  let available=true,fail=false;const writes=[],deleted=[],shared=[];
  const share=productionFunction('app/educationalActivities/educationalActivityService.ts','shareEducationalSessionQr',{
    FileSystem:{cacheDirectory:'cache://',EncodingType:{UTF8:'utf8'},writeAsStringAsync:async(uri,body)=>{writes.push({uri,body});},deleteAsync:async(uri,options)=>{assert.equal(options.idempotent,true);deleted.push(uri);}},
    Sharing:{isAvailableAsync:async()=>available,shareAsync:async(uri)=>{shared.push(uri);if(fail)throw Error('Synthetic OS failure');}},
    buildEducationalQrSvg:payload=>'<svg>'+payload+'</svg>',
  });
  assert.equal(await share('SYNTHETIC-QR-TOKEN',{}),true);assert(!writes[0].uri.includes('SYNTHETIC'));assert.equal(deleted[0],writes[0].uri);
  fail=true;await assert.rejects(()=>share('SYNTHETIC-QR-TOKEN',{}),/Synthetic OS failure/);assert.equal(deleted.length,2);
  available=false;assert.equal(await share('SYNTHETIC',{}),false);assert.equal(writes.length,2);
  assert.equal(await share('',{}),false);assert.equal(shared.length,2);
  console.log('PASS SDK-native versions and actual QR share function: success, OS failure cleanup, no-token filename, unavailable/empty fail-closed');
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={main};
