'use strict';
const assert=require('node:assert/strict');
const {productionModule}=require('./helpers/production-source-harness.cjs');
async function main(){
  const calls=[];
  const client=productionModule('app/personnelSubmissionService.ts',{
    '@react-native-ml-kit/text-recognition':{},'expo-document-picker':{},'expo-camera':{Camera:{}},'expo-file-system/legacy':{},
    './firebaseConfig':{cloudFunctions:{}},'./viewAs/guardedFunctions':{httpsCallable:(_functions,name)=>async payload=>{assert.equal(name,'personnelFileControlApi');calls.push(payload);return{data:{submission:{id:'synthetic'}}};}},
  });
  const evidence={fileName:'synthetic.pdf',contentType:'application/pdf',byteSize:4,fileContentBase64:'VEVTVA==',ocrText:'synthetic',barcodeValues:[]};
  await client.submitPersonnelEvidence({submissionKind:'booking',requirementKey:'fire_response_certificate',bookingDate:'2027-01-01',evidence});
  assert.equal(calls[0].action,'submit_booking');assert.equal(calls[0].bookingDate,'2027-01-01');assert.equal('fileContentBase64' in calls[0],false,'Fire date-only booking must not transmit a stale attachment');
  await client.submitPersonnelEvidence({submissionKind:'booking',requirementKey:'bls_certificate',bookingDate:'2027-01-01',evidence});
  assert.equal(calls[1].fileContentBase64,evidence.fileContentBase64,'Life Support attachment is preserved');
  await client.submitPersonnelEvidence({submissionKind:'credential',requirementKey:'fire_response_certificate',evidence});assert.equal(calls[2].fileName,evidence.fileName);
  await assert.rejects(()=>client.submitPersonnelEvidence({submissionKind:'credential',requirementKey:'fire_response_certificate'}),/Select a certificate/);assert.equal(calls.length,3);
  console.log('PASS Actual Personnel client payloads: date-only Fire, stale attachment omitted, Life Support and credential preserved, missing credential denied');
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={main};
