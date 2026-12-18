'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const candidate=path.join(process.argv[2],'versioned-serving-candidate');
function change(name, edits) {
  const file=path.join(candidate,name);
  let content=fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n');
  for(const [before,after] of edits) {
    assert.equal(content.indexOf(before),content.lastIndexOf(before),before); assert.ok(content.includes(before),before);
    content=content.replace(before,()=>after);
  }
  fs.writeFileSync(file,content);
}
fs.copyFileSync(path.resolve(__dirname, '../functions/scheduleSeedEventAuthority.cjs'),path.join(candidate,'scheduleSeedEventAuthority.cjs'));
change('scheduleSeedStager.cjs',[
  ["      const record=family==='roster'?generation.collection('rosterUploads').doc(type):generation.collection('settings').doc(SOURCE_SETTINGS[family]);",
   "      if(binding?.uploadDocumentId!==undefined)requireState(family==='roster'&&new RegExp('^'+type+'_20[0-9]{2}_p(?:[1-9]|10)$').test(binding.uploadDocumentId),'SEED_WORKBOOK_SCOPE_INVALID');\n      const record=family==='roster'?generation.collection('rosterUploads').doc(binding?.uploadDocumentId||type):generation.collection('settings').doc(SOURCE_SETTINGS[family]);"],
  ['workbooks[type]={workbookHash:binding.workbookHash,version:families[family],','workbooks[type]={workbookHash:binding.workbookHash,activationId:binding.activationId,version:families[family],']
]);
change('scheduleCutoverControl.cjs',[
  ["const {readQualifiedRelease}=require('./googleOnlyPortalChannel.cjs');","const {readQualifiedRelease}=require('./googleOnlyPortalChannel.cjs');\nconst {verifySeedEventAuthority}=require('./scheduleSeedEventAuthority.cjs');\nconst calendar=require('./newEventCalendarProof.cjs');"],
  ["      const sequence=(old.data()?.sequence||0)+1;","      const eventsSource=await verifySeedEventAuthority({db,tx,seed,calendar});\n      const sequence=(old.data()?.sequence||0)+1;"],
  ['      tx.set(manifest,{schema:1,sequence,families,workbooks:seed.workbooks,','      tx.set(manifest,{schema:1,sequence,families,workbooks:seed.workbooks,eventsSource,']
]);


