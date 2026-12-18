#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
function loadTypescript() {
  try { return require('typescript'); } catch (_error) {
    try {
      const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
      const globalModules = execFileSync(npm, ['root', '-g'], { encoding:'utf8', timeout:8000 }).trim();
      return require(path.join(globalModules, 'typescript'));
    } catch (_globalError) {
      throw new Error('TypeScript is required for the Events authority smoke test (run npm install on this project first).');
    }
  }
}
const ts = loadTypescript();
const { createTraineeAttendanceHandler } = require('../functions/traineeAttendance');
const { coverageDocumentId } = require('../functions/eventTraineeCoverage');

const date = '2026-11-12';
const trainee = { employeeId: 'T100', employeeName: 'Test Orientee', orienteeCode: 'OC1', shiftCode: 'OC1', sourceRosterType: 'cc', rosterType: 'cc', sourceShift: 'day' };
const trainerA = { employeeId: 'A100', employeeName: 'Trainer A', shiftCode: 'D1', shift: 'day', rosterType: 'cc' };
const trainerB = { employeeId: 'B100', employeeName: 'Trainer B', shiftCode: 'D2', shift: 'day', rosterType: 'cc' };
const collections = {
  rosterDailyCoverage: [{ id: `${date}_cc`, data: { date, rosterType: 'cc', orienteeStaff: [trainee], onDutyStaffDay: [trainerA, trainerB] } }],
  orienteeManualAssignments: [], shiftEventOperationalLocks: [], traineeEventTrainerCoverage: [],
  traineeEvents: [],
};
const snap = (record) => ({ id: record?.id || '', exists: !!record, data: () => record?.data || {} });
const qSnap = (records) => ({ docs: records.map(snap), size: records.length, empty: !records.length });
const db = { async runTransaction(use, options) { assert.equal(options?.readOnly, true); const tx = { get: ref => ref.get(), getAll: (...refs) => Promise.all(refs.map(ref => ref.get())) }; return use(tx); }, collection(name) {
  return {
    doc(id) {
      return { get: async () => snap((collections[name] || []).find((r) => r.id === id)),
        collection: (child) => db.collection(child) };
    },
    where(field, op, value) {
      assert.ok(op === '==' || op === 'array-contains');
      const filtered = (collections[name] || []).filter((record) => op === '==' ? record.data?.[field] === value
        : (record.data?.[field] || []).includes(value));
      return { limit(n) { return { get: async () => qSnap(filtered.slice(0, n)) }; } };
    },
  };
} };
class FakeHttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
const actors = {
  manager: { employeeId: '7838', role: 'operation', fullName: 'Test Manager' },
  educator: { employeeId: '8994', role: 'employee', fullName: 'Test Educator' },
  outsider: { employeeId: 'outsider', role: 'employee', fullName: 'Not Allowed' },
};
let verifiedCalls = 0;
const handler = createTraineeAttendanceHandler({
  admin: {}, db, HttpsError: FakeHttpsError,
  resolveAuthenticatedEmployee: async ({auth}) => ({ data: actors[auth.uid], callerUid: auth.uid, id: actors[auth.uid].employeeId }),
  normalizeRole: (v) => String(v || '').toLowerCase(),
  canonicalEmployeeId: (v) => String(v || '').trim().toLowerCase(),
  evaluateEmployeeAccess: () => ({ allowed: true }),
  todayIsoRiyadh: () => date,
  verifyEducatorHubReadAccess: async ({auth}) => { verifiedCalls += 1; return { allowed: auth.uid === 'educator' }; },
});
const call = (uid, override = {}) => handler({ action: 'education_effective_matches', dateKey: date, ...override }, {auth:{uid}});
const passing = [];
async function check(name, cb) { await cb(); passing.push(name); console.log('PASS',name); }

const source = fs.readFileSync(path.resolve(__dirname, '../app/educationOperations/educationEffectiveTrainerView.ts'),'utf8');
const js = ts.transpileModule(source, { compilerOptions:{ module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022 } }).outputText;
const exportsObj = {};
vm.runInNewContext(`(function(exports,require){${js}\n})`, { Map, String, Array, Object })(exportsObj, (name) => {
  if (name.includes('coverageSelectors')) return { normalizeCoverageEmployeeId: (v) => String(v || '').trim().toLowerCase() };
  throw Error('Unexpected dependency '+name);
});
const project = exportsObj.applyEffectiveEducationTrainerMatches;
const baseRow = { key:'fixture-row',orienteeName:'Test Orientee',orienteeCode:'OC1',targetArea:'cc',targetShift:'day',
  trainerName:'Stale Instructor',trainerCode:'D9',trainerEmployeeId:'Z999',status:'matched',hasTrainer:true,
  entry:trainee, manualAssignment:null };
(async () => {
  await check('attendance projection confirms roster without Events', async()=>{
    const result=await call('manager');
    assert.equal(result.contractVersion,1); assert.equal(result.dateKey,date);assert.equal(result.items.length,1);
    assert.equal(result.items[0].trainer.employeeId,'a100');
    assert.equal(result.items[0].eventCoverageApplied,false);
    assert.ok(!JSON.stringify(result).includes('secret')); assert.ok(!JSON.stringify(result).includes('authUid'));
  });
  const baseline=await call('manager'); const key=baseline.items[0].orienteeKey;
  await check('transferred trainer matches Home authority across screens', async()=>{
    collections.traineeEventTrainerCoverage = [{ id: coverageDocumentId(date,key),data:{date,orienteeKey:key,revision:2,layers:[{
      sourceEventId:'event-1',sourceEventRevision:1,displacedTrainerEmployeeId:'a100',replacementTrainerEmployeeId:'b100',
      replacementTrainerName:'Trainer B', replacementTrainerShiftCode:'D2',replacementTrainerArea:'cc',
      eventEmployeeId:'a100',eventType:'sick_leave',targetShift:'day',targetArea:'cc',
    }]}}];
    const result=await call('manager');const item=result.items[0];
    assert.equal(item.eventCoverageApplied,true);assert.equal(item.trainer.employeeId,'b100');
    const row=project([baseRow],result.items)[0];
    assert.equal(row.trainerName,'Trainer B');assert.equal(row.trainerCode,'D2');assert.equal(row.eventCoverageApplied,true);
  });
  await check('Education access permits verified 8994 only',async()=>{
    assert.equal((await call('educator')).items[0].trainer.employeeId,'b100');
    await assert.rejects(()=>call('outsider'),(err)=>err.code==='permission-denied');
    assert.ok(verifiedCalls>=2);
  });
  await check('out-of-window Education read denied before fetching',async()=>{
    await assert.rejects(()=>call('educator',{dateKey:'2026-11-22'}),(err)=>err.code==='permission-denied');
    await assert.rejects(()=>call('manager',{dateKey:'2025-01-01'}),(err)=>err.code==='invalid-argument');
    await assert.rejects(()=>call('manager',{dateKey:'2026-11-31'}),(err)=>err.code==='invalid-argument');
  });
  await check('ambiguous active layers fail closed',async()=>{
    collections.traineeEventTrainerCoverage[0].data.layers.push({
      sourceEventId:'event-2',sourceEventRevision:1,displacedTrainerEmployeeId:'a100',replacementTrainerEmployeeId:'c100',
      replacementTrainerName:'Trainer C',replacementTrainerShiftCode:'D3',replacementTrainerArea:'cc',eventType:'sick_leave',targetShift:'day',targetArea:'cc',
    });
    const result=await call('manager'); assert.equal(result.items[0].trainer,null);
    const row=project([baseRow],result.items)[0]; assert.equal(row.hasTrainer,false);assert.equal(row.trainerName,'Not assigned');
  });
  await check('failed read clears old preceptor',()=>{
    const row=project([baseRow],null)[0];assert.equal(row.hasTrainer,false);assert.equal(row.trainerName,'Not verified');
    assert.equal(row.authorityVerified,false);
  });
  await check('unmatched identities do not inherit another trainer',()=>{
    const row=project([{...baseRow,entry:{employeeId:'other'}}],[{...baseline.items[0]}])[0];
    assert.equal(row.authorityVerified,false);assert.equal(row.trainerName,'Not verified');
  });
  await check('duplicate identity with ambiguous context does not guess',()=>{
    const item=baseline.items[0];const row=project([baseRow],[item,{...item,orienteeKey:'another',targetArea:'cc',targetShift:'day'}])[0];
    assert.equal(row.authorityVerified,false);
  });
  await check('committed roster is preferred; stale legacy roster is not used',async()=>{
    const version='12345678-1234-1234-1234-123456789abc';
    collections.scheduleImportCutover=[{id:'current',data:{mode:'versioned',revision:2}}];
    collections.scheduleImportManifests=[{id:'current',data:{schema:1,sequence:7,families:{roster:{version}}}}];
    collections.scheduleDatasets=[{id:version,data:{status:'committed',family:'roster'}}];
    collections[`scheduleDatasets/${version}/rosterDailyCoverage`]=[{id:`${date}_cc`,data:{date,rosterType:'cc',orienteeStaff:[trainee],onDutyStaffDay:[{...trainerA,employeeName:'Committed Trainer A'}]}}];
    collections.traineeEventTrainerCoverage=[];
    const r=await call('manager'); assert.equal(r.items[0].trainer.name,'Committed Trainer A');
    collections.scheduleDatasets[0].data.status='staging';
    await assert.rejects(()=>call('manager'),err=>err.code==='SCHEDULE_GENERATION_UNAVAILABLE');
  });
  console.log('PASS EVENT_EFFECTIVE_PRECEPTOR_AUTHORITY=' + passing.length);
})().catch(e=>{console.error(e);process.exitCode=1;});
