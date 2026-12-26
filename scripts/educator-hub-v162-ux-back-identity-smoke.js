'use strict';
const assert=require('assert');
const fs=require('fs');
const path=require('path');
const root=path.resolve(__dirname,'..');
let checks=0; function check(name, fn){ fn(); checks++; console.log(`PASS ${name}`); }
const hub=require(path.join(root,'functions','educatorHub.js'));
const sum=require(path.join(root,'functions','educatorSummative.js'));
check('Summative admin delete remains available for finalized records',()=>{
  const s=fs.readFileSync(path.join(root,'functions','educatorSummative.js'),'utf8');
  assert(s.includes("canDelete: admin && item.status !== STATUS.DELETED"));
  assert(!s.includes("Cannot delete a finalized evaluation"));
});
check('finalized delete reverses aggregate totals and latest/previous scores',()=>{
  const canonical={traineeKey:'t',directoryId:'d',traineeName:'T',orienteeId:'o',responses:{'communication.patientInteraction':'excellent'},score:{totalPoints:5,ratedCount:1,sections:{communication:{totalPoints:5,ratedCount:1}}}};
  const current={finalizedCount:2,totalPoints:9,ratedCount:2,sections:{communication:{totalPoints:9,ratedCount:2}},latestScore:5,previousScore:4};
  const remain=[{responses:{'communication.patientInteraction':'above_average'},finalizedAtMs:100}];
  const next=sum.summaryAfterFinalizedDelete(current,canonical,remain);
  assert.strictEqual(next.finalizedCount,1); assert.strictEqual(next.totalPoints,4); assert.strictEqual(next.ratedCount,1); assert.strictEqual(next.latestScore,4); assert.strictEqual(next.previousScore,0);
});
check('finalized delete also removes the trainer review projection',()=>{ const source=fs.readFileSync(path.join(root,'functions','educatorSummative.js'),'utf8'); assert(source.includes("trainerReviewProjectionId('summative', id)")); assert(source.includes('tx.delete(trainerProjectionRef)')); });
check('deleting last finalized evaluation removes performance summary',()=>{
  const canonical={traineeKey:'t',responses:{'communication.patientInteraction':'excellent'},score:{totalPoints:5,ratedCount:1,sections:{communication:{totalPoints:5,ratedCount:1}}}};
  const current={finalizedCount:1,totalPoints:5,ratedCount:1,sections:{communication:{totalPoints:5,ratedCount:1}}};
  assert.strictEqual(sum.summaryAfterFinalizedDelete(current,canonical,[]),null);
});
check('Hub atomic operational lock applies code change to exact employee identity and shift',()=>{
  const snapshot={trainees:[],staff:[{employeeId:'1001',identities:['1001'],displayName:'Trainer',shift:'Day',section:'Critical Care',category:'cc',shiftCode:'D12',coverageArea:'cc',sourceMember:{employeeId:'1001',shift:'day',area:'cc',shiftCode:'D12'}}]};
  const out=hub.applyOperationalLocksToDutySnapshot(snapshot,[{kind:'employee',employeeIdNormalized:'1001',date:'2026-09-10',shift:'day',reservedGroup:'gc',reservedCode:'D7',conflicted:false,removeEventId:''}], (value)=>String(value||'').trim());
  assert.strictEqual(out.staff[0].employeeId,'1001'); assert.strictEqual(out.staff[0].shiftCode,'D7'); assert.strictEqual(out.staff[0].coverageArea,'gc');
});
check('atomic operational lock never falls back to name/code identity',()=>{
  const snapshot={trainees:[],staff:[{employeeId:'1001',identities:['1001'],displayName:'Same Name',shift:'Day',section:'Critical Care',category:'cc',shiftCode:'D12',coverageArea:'cc',sourceMember:{employeeId:'1001',shift:'day',area:'cc',shiftCode:'D12'}}]};
  const out=hub.applyOperationalLocksToDutySnapshot(snapshot,[{kind:'employee',employeeIdNormalized:'9999',shift:'day',reservedGroup:'gc',reservedCode:'D7'}], (value)=>String(value||'').trim());
  assert.strictEqual(out.staff[0].shiftCode,'D12');
});
check('conflicted or removed operational lock fails closed for trainer matching',()=>{
  const snapshot={trainees:[],staff:[{employeeId:'1001',identities:['1001'],displayName:'Trainer',shift:'Day',section:'Critical Care',category:'cc',shiftCode:'D12',coverageArea:'cc',sourceMember:{employeeId:'1001',shift:'day',area:'cc',shiftCode:'D12'}}]};
  const canonical=(value)=>String(value||'').trim();
  assert.strictEqual(hub.applyOperationalLocksToDutySnapshot(snapshot,[{kind:'employee',employeeIdNormalized:'1001',shift:'day',reservedCode:'D7',reservedGroup:'gc',conflicted:true}],canonical).staff.length,0);
  assert.strictEqual(hub.applyOperationalLocksToDutySnapshot(snapshot,[{kind:'employee',employeeIdNormalized:'1001',shift:'day',reservedCode:'',reservedGroup:'',removeEventId:'e2'}],canonical).staff.length,0);
});
check('Hub and Summative read the same bounded atomic operational lock projection',()=>{
  const hubSource=fs.readFileSync(path.join(root,'functions/educatorHub.js'),'utf8');
  const shared=fs.readFileSync(path.join(root,'functions/sharedEducationDutyReads.cjs'),'utf8');
  const summative=fs.readFileSync(path.join(root,'functions/educatorSummative.js'),'utf8');
  assert(hubSource.includes('educationDutyReadsFactory({db, limit: DUTY_OPERATIONAL_LOCK_LIMIT, HttpsError})'));
  assert(shared.includes("collection('shiftEventOperationalLocks').where('date', '==', date).limit(limit + 1)"));
  assert(shared.includes('if (rows.size > limit)'));
  assert(summative.includes("db.collection('shiftEventOperationalLocks')"));
  assert(summative.includes('DUTY_OPERATIONAL_LOCK_LIMIT + 1'));
});
check('Education 9D authorization is derived from the effective lock-backed duty snapshot',()=>{ const source=fs.readFileSync(path.join(root,'functions','educatorHub.js'),'utf8'); assert(source.includes('collectEducation9DIdsFromDutySnapshot(effectiveDutySnapshot')); const summative=fs.readFileSync(path.join(root,'functions','educatorSummative.js'),'utf8'); assert(summative.includes('collectEducation9DIdsFromDutySnapshot(effectiveDutySnapshot')); });

check('Summative submit narrows the validated non-empty level at the typed submit boundary',()=>{ const s=fs.readFileSync(path.join(root,'app','EducatorSummativeScreen.tsx'),'utf8'); assert(s.includes('level: level as SummativeLevel')); });
check('Summative uses inline validation and visible long-text counters',()=>{ const s=fs.readFileSync(path.join(root,'app','EducatorSummativeScreen.tsx'),'utf8'); assert(s.includes('fieldErrors')); assert(s.includes('/4000')); assert(s.includes('Rating required')); });
check('Spot Check uses inline validation and visible long-text counters',()=>{ const s=fs.readFileSync(path.join(root,'app','EducatorSpotCheckScreen.tsx'),'utf8'); assert(s.includes('fieldErrors')); assert(s.includes('/4000')); assert(s.includes('inlineError')); });
check('Trainee reflection validates beside field and shows counter',()=>{ const s=fs.readFileSync(path.join(root,'app','MyEvaluationDetailsScreen.tsx'),'utf8'); assert(s.includes('reflectionError')); assert(s.includes('Minimum 20 characters')); assert(s.includes('/4000')); });
check('Trainee Spot Check response validates beside field and shows counter',()=>{ const s=fs.readFileSync(path.join(root,'app','educatorHub','MySpotCheckDetailsView.tsx'),'utf8'); assert(s.includes('commentError')); assert(s.includes('Minimum 10 characters')); assert(s.includes('/4000')); });
check('Reject/Delete decision reason shows long-text counter',()=>{ const s=fs.readFileSync(path.join(root,'app','EducatorEvaluationDetailsScreen.tsx'),'utf8'); assert(s.includes('/4000')); assert(s.includes('deleteFinalWarning')); });
check('Android no-history fallback is focus-scoped, resets to a safe parent, and preserves normal stack back',()=>{ const s=fs.readFileSync(path.join(root,'app','navigation','navigationBackPolicy.ts'),'utf8'); assert(s.includes("Platform.OS !== 'android'")); assert(s.includes('navigation.canGoBack?.() === true')); assert(s.includes("addListener?.('focus'")); assert(s.includes("addListener?.('blur'")); assert(s.includes("BackHandler.addEventListener('hardwareBackPress'")); assert(s.includes("typeof navigation.reset === 'function'")); assert(s.includes('routes: [{ name: fallbackRef.current.name')); });
check('all Education Hub route screens install Android no-history fallback',()=>{ for(const rel of ['EducatorHubScreen.tsx','EducatorTraineeProfileScreen.tsx','EducatorSpotCheckScreen.tsx','EducatorSpotCheckDetailsScreen.tsx','EducatorEvaluationCenterScreen.tsx','EducatorSummativeScreen.tsx','EducatorEvaluationDetailsScreen.tsx','EducatorTrainingDashboardScreen.tsx','MyEvaluationsScreen.tsx','MyEvaluationDetailsScreen.tsx']){ const s=fs.readFileSync(path.join(root,'app',rel),'utf8'); assert(s.includes('useAndroidNoHistoryBackFallback'),rel); } });
check('nearest safe fallbacks are documented for Education Hub children',()=>{ const csv=fs.readFileSync(path.join(root,'docs','navigation-route-back-matrix.csv'),'utf8'); for(const pair of [['EducatorSpotCheckDetails','EducatorTraineeProfile'],['EducatorSummative','EducatorEvaluationCenter'],['MyEvaluationDetails','MyEvaluations']]) assert(csv.split('\n').some(l=>l.startsWith(pair[0]+',')&&l.split(',')[9]===pair[1])); });
console.log(`EDUCATOR HUB v1.6.2 UX + BACK + IDENTITY PARITY SMOKE: ${checks} checks passed`);
