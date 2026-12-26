'use strict';
// Execute the actual reviewed backend helper and educator approval handler.
// All data and Firestore-like objects below are synthetic and offline.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const backend=fs.readFileSync(path.join(root,'functions/educatorHub.js'),'utf8');
const ui=fs.readFileSync(path.join(root,'app/dailyClinicalProgress/ClinicalProgressWorkspace.tsx'),'utf8');
const service=fs.readFileSync(path.join(root,'app/educatorHub/educatorHubService.ts'),'utf8');
const reports=fs.readFileSync(path.join(root,'app/educatorHub/EducationQualityReportsWorkspace.tsx'),'utf8');
const from=backend.indexOf('// BEGIN EDUCATION QUALITY REPORT HELPERS v1.0.0');
const to=backend.indexOf('// END EDUCATION QUALITY REPORT HELPERS v1.0.0',from);
assert(from>=0&&to>from);
const source=backend.slice(from,to);
const core=new Function(`const DAILY_PROGRESS_STATUS={PENDING_EDUCATOR:'pending_educator'};\n${source}\nreturn { validateEducationQualityReview, validateLatePreceptorProcessing, wasPreceptorAutoForwarded, hadPreceptorAutoForwarded, resolveEducationQualityApprovalContract, aggregateEducationQualityEvidence };`)();
class HttpsError extends Error {constructor(code,message){super(message);this.code=code;}}
const V1='daily_progress_educator_decide';
const V2='daily_progress_educator_decide_v2';
const V3='daily_progress_educator_decide_v3';
const V4='daily_progress_educator_decide_v4';
const Q={assignmentQuality:2,statisticsAccuracy:1,preceptorComments:2,feedback:'Verify all clinical statistics against source observations.'};
const L={decision:'justified',comment:'Reviewed documented exceptional circumstances and accepted the reason.'};
const resolve=(a,body,auto=false,req=true,decision='approve')=>core.resolveEducationQualityApprovalContract(a,body,req,decision,HttpsError,auto);
const reject=(f,code='invalid-argument')=>assert.throws(f,e=>e instanceof HttpsError&&e.code===code);
const AUTO={status:'pending_educator',requiresTrainer:true,lastActionType:'system_timeout_transition',lastActionAtMs:1000};
const NORMAL={...AUTO,lastActionType:'preceptor_approved'};
let passed=0;
async function check(name,run){await run();console.log(`PASS ${String(++passed).padStart(2,'0')} ${name}`);}
const handlerStart=backend.indexOf('  async function handleDailyProgressEducatorDecision(');
const handlerEnd=backend.indexOf('\n  async function handleDailyProgressDelete(',handlerStart);
assert(handlerStart>=0&&handlerEnd>handlerStart,'Real approval handler not found');
const handlerSource=backend.slice(handlerStart,handlerEnd);
function transaction(input,recordChanges={},action=V3,decision='approve'){
 const record={id:'RECORD',directoryId:'DIRECTORY',status:'pending_educator',revision:7,dateKey:'2026-10-12',orienteeId:'ORIENTEE',traineeName:'Synthetic Orientee',requiresTrainer:true,trainerEmployeeId:'PRECEPTOR',trainerName:'Synthetic Preceptor',trainerApprovedAtMs:0,trainerRatings:{},educatorVerifiedStatistics:{},educatorRatings:{},educatorCriterionComments:{},...recordChanges};
 const ops=[];
 const ref=id=>({id});
 const deps={
  DAILY_PROGRESS_EDUCATOR_MONITOR_ACTION:V3,DAILY_PROGRESS_EDUCATOR_MONITOR_V4_ACTION:V4,DAILY_PROGRESS_EDUCATOR_QUALITY_ACTION:V2,
  // These unit fixtures are trusted historical records; the Emulator floor
  // suite independently verifies missing, forged and current provenance.
  readDailyProgressApprovalContract:async()=>({ref:ref('contract'),policy:{minimumVersion:1,revision:1}}),
  clean:(x,n=200)=>String(x??'').trim().slice(0,n),
  DAILY_PROGRESS_STATUS:{PENDING_EDUCATOR:'pending_educator',RETURNED_TRAINER:'returned_to_trainer',RETURNED_TRAINEE:'returned_to_trainee',FINALIZED:'finalized'},
  DAILY_PROGRESS_EVALUATION_DOMAINS:[{id:'communication',label:'Communication'}],
  dailyProgressRecordRef:()=>ref('daily'),dailyProgressEducatorQueue:()=>({doc:()=>ref('queue')}),
  dailyProgressRecordDto:(_,raw)=>({...raw}),
  dailyProgressOptionalNote:v=>String(v??'').trim(),
  dailyProgressRequiredNote:(v,name)=>{if(!String(v??'').trim())throw new HttpsError('invalid-argument',`${name} required`);return String(v).trim();},
  sanitizeDailyNumericMap:v=>v||{},sanitizeDailyRatings:v=>v||{},sanitizeDailyCriterionComments:v=>v||{},dailyProgressTemplateItemIds:()=>[],
  wasPreceptorAutoForwarded:core.wasPreceptorAutoForwarded,
  hadPreceptorAutoForwarded:core.hadPreceptorAutoForwarded,
  resolveEducationQualityApprovalContract:core.resolveEducationQualityApprovalContract,
  HttpsError,
  db:{runTransaction:fn=>fn({get:async()=>({exists:true,id:'RECORD',data:()=>record}),set:(x,p)=>ops.push({type:'set',ref:x.id,patch:p}),update:(x,p)=>ops.push({type:'update',ref:x.id,patch:p}),create:(x,p)=>ops.push({type:'create',ref:x.id,patch:p}),delete:x=>ops.push({type:'delete',ref:x.id})})},
  applyDailyProgressTimeout:()=>0,appendDailyProgressTimeline:()=>({lastWorkflowSnapshot:{verified:true}}),
  admin:{firestore:{FieldValue:{serverTimestamp:()=> 'server_timestamp'}}},
  educationQualityReviewRef:()=>ref('privateQuality'),dailyProgressTraineeRoot:()=>ref('trainee'),dailyProgressTrainerQueue:()=>({doc:()=>ref('trainer')}),
  dailyProgressQueueProjection:()=>({}),applyDailyProgressSummaryTransition:()=>{},
  scheduleDailyProgressTimeoutAfterCommit:async()=>{},notifyDailyProgress:async()=>{},loadDailyProgressTimeline:async()=>[],console:{info:()=>{}},
 };
 const fn=new Function('deps',`with (deps) { ${handlerSource} return handleDailyProgressEducatorDecision; }`)(deps);
 const body={directoryId:'DIRECTORY',recordId:'RECORD',decision,educatorComment:'Educator verified the submitted information.',expectedRevision:7,...input};
 return {result:fn(body,{employeeId:'EDUCATOR',name:'Synthetic Educator'},action),ops};
}
(async()=>{
 await check('1 and 2 retain strict numerical meaning for new review',()=>{assert.equal(resolve(V3,{preceptorQuality:Q}).review.schemaVersion,2);});
 await check('New quality rejects historical Not Assessed',()=>reject(()=>resolve(V3,{preceptorQuality:{...Q,preceptorComments:'not_assessed'}})));
 await check('New quality rejects zero, three and text scores',()=>{for(const x of [0,3,'2',null])reject(()=>resolve(V3,{preceptorQuality:{...Q,assignmentQuality:x}}));});
 await check('All three criteria are required',()=>reject(()=>resolve(V3,{preceptorQuality:{assignmentQuality:2,statisticsAccuracy:2}})));
 await check('One star requires non-empty improvement feedback',()=>reject(()=>resolve(V3,{preceptorQuality:{...Q,feedback:'  '}})));
 await check('Two stars in all criteria can omit improvement feedback',()=>assert.equal(resolve(V3,{preceptorQuality:{...Q,statisticsAccuracy:2,feedback:''}}).review.feedback,''));
 await check('Legacy v2 still accepts explicit historic N/A',()=>assert.equal(resolve(V2,{preceptorQuality:{...Q,preceptorComments:'not_assessed'}}).review.ratings.preceptorComments,'not_assessed'));
 await check('Legacy v1 still records unrated, without fabricated quality',()=>assert.equal(resolve(V1,{}).state,'legacy_unrated'));
 await check('Unknown version fails closed',()=>reject(()=>resolve('unknown',{})));
 await check('Real auto forward is recognized only for Preceptor pending Educator',()=>assert.equal(core.wasPreceptorAutoForwarded(AUTO),true));
 await check('Normal Preceptor-approved record is not flagged late',()=>assert.equal(core.wasPreceptorAutoForwarded(NORMAL),false));
 await check('Mere passage of time cannot trigger Late Preceptor Processing',()=>assert.equal(core.wasPreceptorAutoForwarded({...NORMAL,lastActionAtMs:1}),false));
 await check('Auto-processing of an independent track is excluded',()=>assert.equal(core.wasPreceptorAutoForwarded({...AUTO,requiresTrainer:false}),false));
 await check('Unrelated auto-resubmit to Preceptor is excluded',()=>assert.equal(core.wasPreceptorAutoForwarded({...AUTO,status:'pending_trainer'}),false));
 await check('Zero server event time cannot claim timeout processing',()=>assert.equal(core.wasPreceptorAutoForwarded({...AUTO,lastActionAtMs:0}),false));
 await check('Historic timed forwarding persists after Preceptor resubmits',()=>{const x={...NORMAL,preceptorAutoProcessedAtMs:1000};assert.equal(core.wasPreceptorAutoForwarded(x),false);assert.equal(core.hadPreceptorAutoForwarded(x),true);});
 await check('Historic late marker does not waive Preceptor approval',async()=>{const x=transaction({preceptorQuality:Q,latePreceptorProcessing:L},{...NORMAL,preceptorAutoProcessedAtMs:1000});await assert.rejects(x.result,e=>e.code==='failed-precondition');assert.equal(x.ops.length,0);});
 await check('Historic lateness still needs explicit late decision after valid Preceptor re-review',async()=>{const x=transaction({preceptorQuality:Q},{...NORMAL,preceptorAutoProcessedAtMs:1000,trainerApprovedAtMs:1100,trainerRatings:{communication:'meets'}});await assert.rejects(x.result,e=>e.code==='invalid-argument');assert.equal(x.ops.length,0);});
 await check('Historic lateness retains earliest verified system timestamp on approval',async()=>{const x=transaction({preceptorQuality:Q,latePreceptorProcessing:L},{...NORMAL,preceptorAutoProcessedAtMs:1000,lastActionAtMs:5000,trainerApprovedAtMs:1100,trainerRatings:{communication:'meets'}});await x.result;const patch=x.ops.find(op=>op.type==='set'&&op.ref==='daily').patch;assert.equal(patch.preceptorAutoProcessedAtMs,1000);});
 await check('Late review required on V3 auto-approved record',()=>reject(()=>resolve(V3,{preceptorQuality:Q},true)));
 await check('Auto late decision needs justified or unjustified',()=>{for(const d of ['late','maybe',''])reject(()=>resolve(V3,{preceptorQuality:Q,latePreceptorProcessing:{decision:d,comment:'text'}},true));});
 await check('Late decision requires comment for Justified',()=>reject(()=>resolve(V3,{preceptorQuality:Q,latePreceptorProcessing:{decision:'justified',comment:'  '}},true)));
 await check('Late decision requires comment for Unjustified',()=>reject(()=>resolve(V3,{preceptorQuality:Q,latePreceptorProcessing:{decision:'unjustified',comment:''}},true)));
 await check('Late comment capped at 500 characters',()=>reject(()=>resolve(V3,{preceptorQuality:Q,latePreceptorProcessing:{...L,comment:'x'.repeat(501)}},true)));
 await check('Both justified and unjustified are accepted with comments',()=>{for(const decision of ['justified','unjustified'])assert.equal(resolve(V3,{preceptorQuality:Q,latePreceptorProcessing:{...L,decision}},true).lateReview.decision,decision);});
 await check('Normal review rejects a forged Late Preceptor Processing payload',()=>reject(()=>resolve(V3,{preceptorQuality:Q,latePreceptorProcessing:L})));
 await check('Legacy contracts cannot inject late review payload',()=>{reject(()=>resolve(V1,{latePreceptorProcessing:L},true));reject(()=>resolve(V2,{preceptorQuality:Q,latePreceptorProcessing:L},true));});
 await check('Return and direct approvals do not accept quality or late payload',()=>{reject(()=>resolve(V3,{preceptorQuality:Q},false,true,'return'));reject(()=>resolve(V3,{preceptorQuality:Q},false,false));});
 await check('V3 auto transaction can finalize without missing Preceptor approval and ratings',async()=>{const x=transaction({preceptorQuality:Q,latePreceptorProcessing:L},AUTO);const result=await x.result;assert.equal(result.record.status,'finalized');});
 await check('Auto approval stores late verdict, comment, identity and source revision atomically',async()=>{const x=transaction({preceptorQuality:Q,latePreceptorProcessing:L},AUTO);await x.result;const q=x.ops.find(p=>p.type==='create'&&p.ref==='privateQuality');assert(q);assert.equal(q.patch.latePreceptorProcessing.decision,'justified');assert.equal(q.patch.latePreceptorProcessing.comment,L.comment);assert.equal(q.patch.preceptorEmployeeId,'PRECEPTOR');assert.equal(q.patch.finalizedRevision,8);assert.equal(q.patch.schemaVersion,2);});
 await check('Auto finalized Daily record exposes only classification state, not private comment',async()=>{const x=transaction({preceptorQuality:Q,latePreceptorProcessing:L},AUTO);await x.result;const d=x.ops.find(p=>p.type==='set'&&p.ref==='daily');assert.equal(d.patch.latePreceptorReviewState,'reviewed');assert.equal(d.patch.preceptorAutoProcessedAtMs,1000);assert(!JSON.stringify(d.patch).includes(L.comment));});
 await check('Missing auto late review rejects without ANY Firestore mutation',async()=>{const x=transaction({preceptorQuality:Q},AUTO);await assert.rejects(x.result,e=>e.code==='invalid-argument');assert.equal(x.ops.length,0);});
 await check('Invalid auto comment rejects without any Firestore mutation',async()=>{const x=transaction({preceptorQuality:Q,latePreceptorProcessing:{...L,comment:''}},AUTO);await assert.rejects(x.result,e=>e.code==='invalid-argument');assert.equal(x.ops.length,0);});
 await check('Normal record without Preceptor approval still fails closed',async()=>{const x=transaction({preceptorQuality:Q},NORMAL);await assert.rejects(x.result,e=>e.code==='failed-precondition');assert.equal(x.ops.length,0);});
 await check('Auto record without assigned Preceptor still fails closed',async()=>{const x=transaction({preceptorQuality:Q,latePreceptorProcessing:L},{...AUTO,trainerEmployeeId:''});await assert.rejects(x.result,e=>e.code==='failed-precondition');assert.equal(x.ops.length,0);});
 await check('Normal record with proper approval and ratings still finalizes',async()=>{const x=transaction({preceptorQuality:Q},{...NORMAL,trainerApprovedAtMs:1100,trainerRatings:{communication:'meets'}});await x.result;assert.equal(x.ops.filter(o=>o.type==='create').length,1);});
 await check('Late item submitted for normal approval rejects without writes',async()=>{const x=transaction({preceptorQuality:Q,latePreceptorProcessing:L},{...NORMAL,trainerApprovedAtMs:1100,trainerRatings:{communication:'meets'}});await assert.rejects(x.result,e=>e.code==='invalid-argument');assert.equal(x.ops.length,0);});
 await check('Legacy v1 can finish true timeout with no quality while tracking historic gap',async()=>{const x=transaction({},AUTO,V1);await x.result;const d=x.ops.find(o=>o.type==='set'&&o.ref==='daily').patch;assert.equal(d.latePreceptorReviewState,'legacy_unreviewed');assert.equal(x.ops.filter(o=>o.type==='create').length,0);});
 await check('Prior v2 can finish timeout without mandatory new late fields',async()=>{const x=transaction({preceptorQuality:{...Q,preceptorComments:'not_assessed'}},AUTO,V2);await x.result;const d=x.ops.find(o=>o.type==='set'&&o.ref==='daily').patch;assert.equal(d.latePreceptorReviewState,'legacy_unreviewed');});
 await check('Optimistic concurrency still blocks mismatched revision',async()=>{const x=transaction({preceptorQuality:Q,latePreceptorProcessing:L},{...AUTO,revision:8});await assert.rejects(x.result,e=>e.code==='aborted');assert.equal(x.ops.length,0);});
 await check('Report groups timeout decisions with true Preceptor identity',()=>{const item={type:'daily_statistics',status:'finalized',directoryId:'D',preceptorEmployeeId:'P',preceptorName:'P',educatorEmployeeId:'E',educatorName:'E',preceptorAutoProcessed:true,latePreceptorProcessing:{decision:'unjustified',comment:'Synthetic'},quality:Q,qualitySchemaVersion:2};const groups=core.aggregateEducationQualityEvidence([item],[{directoryId:'D',displayName:'O'}]);for(const key of ['preceptor','orientee','educator']){assert.equal(groups[key][0].lateProcessing.unjustified,1);assert.equal(groups[key][0].quality.statisticsAccuracy.rate,0);}});
 await check('Historical stars not relabeled Justified / Valid in current rate',()=>{const item={type:'daily_statistics',status:'finalized',directoryId:'D',preceptorEmployeeId:'P',preceptorName:'P',educatorEmployeeId:'E',educatorName:'E',quality:{assignmentQuality:2,statisticsAccuracy:1,preceptorComments:'not_assessed'},qualitySchemaVersion:1};const g=core.aggregateEducationQualityEvidence([item],[]).preceptor[0];assert.equal(g.qualityReviews,1);assert.equal(g.historicalQualityReviews,1);assert.equal(g.quality.assignmentQuality.rated,0);});
 await check('Unreviewed auto transitions count separately without false unjustified label',()=>{const item={type:'daily_statistics',status:'finalized',directoryId:'D',preceptorEmployeeId:'P',preceptorName:'P',preceptorAutoProcessed:true,quality:null};const g=core.aggregateEducationQualityEvidence([item],[]).preceptor[0];assert.equal(g.lateProcessing.notRecorded,1);assert.equal(g.lateProcessing.unjustified,0);});
 await check('Normal reviews never enter Late Preceptor Processing totals',()=>{const item={type:'daily_statistics',status:'finalized',directoryId:'D',preceptorEmployeeId:'P',preceptorName:'P',preceptorAutoProcessed:false,quality:{assignmentQuality:2,statisticsAccuracy:2,preceptorComments:2},qualitySchemaVersion:2};const g=core.aggregateEducationQualityEvidence([item],[]).preceptor[0];assert.equal(g.lateProcessing.autoProcessed,0);assert.equal(g.quality.assignmentQuality.rate,100);});
 await check('Client always invokes strict V4 without fallback',()=>{assert.match(service,/'daily_progress_educator_decide_v4', input as any/);assert.doesNotMatch(service,/'daily_progress_educator_decide_v2', input as any/);});
 await check('Client only displays auto-processing review inside its quality card',()=>{
  assert.match(ui,/record\.preceptorAutoProcessed === true/);
  assert.match(ui,/requiresLateReview \? <View style=\{s\.qualityLateSection\}>/);
  const qualityStart = ui.indexOf('<Text style={s.cardTitle}>Preceptor Quality Review</Text>');
  const lateSection = ui.indexOf('requiresLateReview ? <View style={s.qualityLateSection}>');
  assert(qualityStart >= 0 && lateSection > qualityStart, 'Quality heading must precede conditional Late review');
  assert(!ui.slice(qualityStart,lateSection).includes('</PremiumCard>'), 'Late review must be inside the Quality PremiumCard');
  assert(!ui.includes('requiresLateReview ? <PremiumCard>'), 'No duplicate Late PremiumCard');
  assert.equal((ui.match(/<Text style=\{s\.cardKicker\}>FINAL APPROVAL<\/Text>/g)||[]).length,1,'Final Approval heading must not repeat');
});
 await check('Premium quality choices use branded gradient, verdict labels and 44pt late touch targets',()=>{
  for(const token of ['qualityStarSurface','qualityVerdict','qualityStatusPill','qualityHeaderMark','qualityLateChoice','qualityLateHeader'])assert(ui.includes('s.'+token));
  assert.match(ui,/colors=\{selected \? \['#7860D5', '#5845AB'\]/);
  assert.match(ui,/qualityLateChoice: \{[^\n]*minHeight: 48/);
  assert.match(ui,/qualityStarSurface: \{[^\n]*minHeight: 70/);
  assert.match(ui,/lateDecision === choice/);
  assert.match(ui,/onChangeText=\{setLateComment\}/);
});
 await check('New UI removes Not Assessed selection and gives criterion-specific words',()=>{assert.doesNotMatch(ui,/Not Assessed|not_assessed/);for(const word of ['Assignment Justification','Unjustified','Justified','Invalid','Valid'])assert(ui.includes(word));});
 await check('New UI requires late decision and category when unjustified; comment optional',()=>{assert.match(ui,/lateComplete/);assert.match(ui,/!qualityComplete\|\|!lateComplete/);assert.match(ui,/latePreceptorProcessing: \{ decision: lateDecision, comment: lateComment\.trim\(\)/);assert.match(ui,/Comment · Optional/);assert.match(ui,/lateClassification/);});
 await check('Quality detail cannot be added to generic Orientee/Preceptor record DTO',()=>{const block=backend.slice(backend.indexOf('  function dailyProgressRecordDto('),backend.indexOf('  function dailyProgressQueueDto('));assert(!block.includes('latePreceptorProcessing:'));assert(!block.includes('preceptorQualityReviewState:'));});
 await check('Reports remain access controlled, not View As or raw direct Firestore',()=>{assert.match(backend,/if \(actor\.viewAsPreview\) throw new HttpsError/);assert.match(backend,/if \(action === 'education_quality_report'\) return handleEducationQualityReport/);assert(!/VIEW_AS_READ_ACTIONS = new Set\([^\n]*education_quality_report/.test(backend));});
 await check('Reports present late counts only after verified auto processing',()=>{assert.match(reports,/item\.lateProcessing\.autoProcessed > 0/);assert.match(reports,/entry\.preceptorAutoProcessed \?/);assert(!reports.includes('not assessed'));});
 await check('Server does not allow V3 quality contract on Return',()=>reject(()=>resolve(V3,{preceptorQuality:Q},false,true,'return')));
 await check('Published report status labels and evidence mapping survive rebase',()=>{const types=fs.readFileSync(path.join(root,'app/educatorHub/educationQualityTypes.ts'),'utf8');assert.match(types,/export function educationQualityEvidenceStatusLabel\(/);for(const label of ['Awaiting Orientee','Awaiting Preceptor','Awaiting Educator','Returned to Orientee','Returned to Preceptor','Completed','Status unavailable'])assert(types.includes(label));assert.match(reports,/educationQualityEvidenceStatusLabel\(entry\.type, entry\.status\)/);});
 await check('Only expected new Callable action is added; no new Function exported',()=>{assert.match(backend,/DAILY_PROGRESS_EDUCATOR_MONITOR_ACTION/);assert.match(backend,/if \(\[DAILY_PROGRESS_EDUCATOR_LEGACY_ACTION, DAILY_PROGRESS_EDUCATOR_QUALITY_ACTION, DAILY_PROGRESS_EDUCATOR_MONITOR_ACTION, DAILY_PROGRESS_EDUCATOR_MONITOR_V4_ACTION\]/);});
 await check('V4 justified accepts empty comment',()=>{const result=resolve(V4,{preceptorQuality:Q,latePreceptorProcessing:{decision:'justified'}},true);assert.equal(result.lateReview.comment,'');assert.equal(result.lateReview.classification,null);});
 await check('V4 unjustified must have one of two categories',()=>{for(const classification of [undefined,'other',''])reject(()=>resolve(V4,{preceptorQuality:Q,latePreceptorProcessing:{decision:'unjustified',classification}},true));});
 await check('V4 justified rejects a hidden category',()=>reject(()=>resolve(V4,{preceptorQuality:Q,latePreceptorProcessing:{decision:'justified',classification:'missed'}},true)));
 await check('V4 direct auto-forward finalizes and stores subtype without comment',async()=>{const x=transaction({educatorComment:'',preceptorQuality:Q,latePreceptorProcessing:{decision:'unjustified',classification:'technical_missed'}},AUTO,V4);await x.result;const q=x.ops.find(o=>o.ref==='privateQuality');assert.equal(q.patch.latePreceptorProcessing.classification,'technical_missed');assert.equal(q.patch.latePreceptorProcessing.comment,'');});
 await check('V4 return and re-review finalizes with missed subtype',async()=>{const x=transaction({educatorComment:'',preceptorQuality:Q,latePreceptorProcessing:{decision:'unjustified',classification:'missed'}},{...NORMAL,preceptorAutoProcessedAtMs:1000,trainerApprovedAtMs:1100,trainerRatings:{communication:'meets'}},V4);await x.result;assert.equal(x.ops.find(o=>o.ref==='privateQuality').patch.latePreceptorProcessing.classification,'missed');});
 await check('V4 invalid subtype never writes',async()=>{const x=transaction({preceptorQuality:Q,latePreceptorProcessing:{decision:'unjustified'}},AUTO,V4);await assert.rejects(x.result,e=>e.code==='invalid-argument');assert.equal(x.ops.length,0);});
 console.log('DUTYSYNC PRECEPTOR DAILY MONITORING v1.1.1: '+passed+'/'+passed+' PASS');
})().catch(e=>{console.error(e);process.exitCode=1});
