'use strict';
// Read-only fail-closed review proof for Dashboard Patch01: NOT emulator or production approval.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const gate=require('./firebase-production-release-gate');
const root=path.resolve(__dirname,'..');
const sha=data=>crypto.createHash('sha256').update(data).digest('hex').toUpperCase();
// BEGIN REVIEWED OC2 DASHBOARD R3 INVERSE - fail closed
function reviewedDashboardR3Original(bytes) {
  const CURRENT = "0F2AA7943BC2091E8973D3615D001D412036F5F4DDE9ADED0E3717059B76F337";
  const HISTORICAL = "EEFEADE91D71C90D67CAE0C0C3EB31FF70F8EDFC70D5180EB7F585BE831A5768";
  bytes=require('./helpers/b137-approved18-source-provenance.cjs').beforeProtected('app/OperationsDashboardScreen.tsx',bytes);
  assert.equal(sha(bytes), CURRENT, 'Unreviewed Dashboard display source');
  let text = bytes.toString('utf8');
  const approvedInverse = Object.freeze([
  [
    "  extractTrainerNumber,\n  linkedOrienteeDisplayCode,\n  formatOrienteeAreaLabel,\n",
    "  extractTrainerNumber,\n  formatOrienteeAreaLabel,\n"
  ],
  [
    "                <Text style={[s.orienteeBadgeNames, s.orienteeBadgeNamesDense]} numberOfLines={2}>\n                  {memberOrientees.map((entry) => `${entry.employeeName} (${linkedOrienteeDisplayCode(entry.orienteeCode || 'O', member.shiftCode, true)})`).join(', ')}\n                </Text>\n",
    "                <Text style={[s.orienteeBadgeNames, s.orienteeBadgeNamesDense]} numberOfLines={2}>\n                  {memberOrientees.map((entry) => `${entry.employeeName} (${entry.orienteeCode || 'O'})`).join(', ')}\n                </Text>\n"
  ],
  [
    "                <Text style={s.orienteeBadgeNames} numberOfLines={2}>\n                  {memberOrientees.map((entry) => `${entry.employeeName} (${linkedOrienteeDisplayCode(entry.orienteeCode || 'O', member.shiftCode, true)})`).join(', ')}\n                </Text>\n",
    "                <Text style={s.orienteeBadgeNames} numberOfLines={2}>\n                  {memberOrientees.map((entry) => `${entry.employeeName} (${entry.orienteeCode || 'O'})`).join(', ')}\n                </Text>\n"
  ],
  [
    "                            <Text style={[s.loadAreaName, isEducationTile && s.educationMatchName]} numberOfLines={2}>{index + 1}. {row.orienteeName} - {linkedOrienteeDisplayCode(row.orienteeCode, row.trainerCode, row.hasTrainer && (row.status === 'matched' || row.status === 'manual'))}</Text>\n",
    "                            <Text style={[s.loadAreaName, isEducationTile && s.educationMatchName]} numberOfLines={2}>{index + 1}. {row.orienteeName} - {row.orienteeCode}</Text>\n"
  ],
  [
    "                    <Text style={s.orienteePickerMeta}>{linkedOrienteeDisplayCode(assignOrientee.orienteeCode, assignOrientee.trainerCode, assignOrientee.hasTrainer && (assignOrientee.status === 'matched' || assignOrientee.status === 'manual'))} \u00b7 {assignOrientee.targetAreaLabel} {assignOrientee.targetShiftLabel}</Text>\n",
    "                    <Text style={s.orienteePickerMeta}>{assignOrientee.orienteeCode} \u00b7 {assignOrientee.targetAreaLabel} {assignOrientee.targetShiftLabel}</Text>\n"
  ],
  [
    "                        <Text style={s.trainerConfirmValue}>{pendingOrienteeAssignment.row.orienteeName || 'Orientee'} ({linkedOrienteeDisplayCode(pendingOrienteeAssignment.row.orienteeCode || '-', pendingOrienteeAssignment.trainer.shiftCode, true)})</Text>\n",
    "                        <Text style={s.trainerConfirmValue}>{pendingOrienteeAssignment.row.orienteeName || 'Orientee'} ({pendingOrienteeAssignment.row.orienteeCode || '-'})</Text>\n"
  ]
]);
  for (const [postimage, preimage] of approvedInverse) {
    assert.equal(text.split(postimage).length - 1, 1, 'Approved Dashboard inverse not unique');
    text = text.replace(postimage, preimage);
  }
  const original = Buffer.from(text, 'utf8');
  assert.equal(sha(original), HISTORICAL, 'Reviewed Dashboard historical bytes changed');
  return original;
}
// END REVIEWED OC2 DASHBOARD R3 INVERSE
const read=rel=>fs.readFileSync(path.join(root,rel));
const c=JSON.parse(read('scripts/firebase-production-release-gate.contract.json').toString('utf8').replace(/^\uFEFF/,''));
let count=0;
function pass(cond,label){assert.ok(cond,label);++count;console.log('PASS '+label);}
const protectedPins={
 'app/OperationsDashboardScreen.tsx':'EEFEADE91D71C90D67CAE0C0C3EB31FF70F8EDFC70D5180EB7F585BE831A5768',
 'app/dashboard/dashboardCoverageService.ts':'458136019627C96245F684A76FCED4F6156AF1F66515D5388A0B71429432654E',
 'functions/traineeAttendance.js':'3B95FB2CF818357CB0A58F3E1A64780131FC24BC36D5EBE9853475FFD9E15F10',
 'scripts/dashboard-patch01-isolated-smoke.cjs':'FA12B553E4B3244781219A21B7AEEEFA1F714EBD2E7ED9782C6DDD47232086AA',
 'scripts/coverage-final-closure-smoke.cjs':'2043D44A53F7574B623D7CC8625D7AEE72F19B831E372A592D536D179A3AB336'
};
for(const [rel,hash] of Object.entries(protectedPins)){
 const historical=rel==='app/OperationsDashboardScreen.tsx' ? reviewedDashboardR3Original(read(rel))
  : rel==='functions/traineeAttendance.js' ? require('./helpers/reviewed-hanin-faisal-coverage-delta.cjs').undo(rel,read(rel)) : read(rel);
 pass(sha(historical)===hash,'reviewed source bytes '+rel);
 pass(c.protectedFiles[rel]===sha(read(rel)),'active gate attestation '+rel);
}
pass(c.protectedFiles['scripts/dashboard-patch01-gate-reviewed-smoke.cjs']===sha(read('scripts/dashboard-patch01-gate-reviewed-smoke.cjs')),'review smoke is itself protected');
const events=read('app/events/eventScheduleContext.ts').toString('utf8');
const before="loadDashboardCoverageProjection(slots, true)";
const after="loadDashboardCoverageProjection(slots, true, 'events')";
pass(events.split(after).length===2,'Events consumer change occurs once');
// Nov 9 fully recovered owner source already included later reviewed Events
// changes; it is NOT identical to the older pre-R3 receipt. A separate B137
// source SHA fixes this later state and the one-call inverse exactly.
pass(sha(read('app/events/eventScheduleContext.ts'))==='16BC0C0D40E44FF0A116D312176F5F9178DBFF2A99E251083BE035F7D65AEF10',
 'Current Events schedule source exact recovery receipt');
pass(sha(Buffer.from(events.replace(after,before),'utf8'))==='A2AB5770AB1D7616B497823C445A5E3746ADD0CCDF967692A212F2DBECB7C8B7',
 'Events one-call inverse preserves the current audited schedule source');
const surface=gate.computeQuerySurface();
pass(surface.fileCount===76,'reviewed query-bearing file count is 76');
pass(surface.overallSha256==='56C7EBFE2B9D1E3A0B7A3E6E8F6AF6A345F3B3250B4064F40D66A0F5F16C4AED','current query fingerprint is exact');
pass(surface.overallSha256===c.querySurface.overallSha256,'contract query digest matches current verified code');
pass(surface.files['app/events/eventScheduleContext.ts']==='61ED95CA74EC8E5625F7B80C2EA69E631FDB447B57CB12722788FBC861DFB33F','exact Events surface rebase');
const reviewedQueryInput=Object.entries(c.querySurface.files).sort(([a],[b])=>a.localeCompare(b,'en',{sensitivity:'case'})).map(([name,hash])=>name+':'+hash).join('\n');
// The official gate's re-computation above is the controlling validation.
pass(Object.keys(c.querySurface.files).length===76,'contract reflects 76 approved query-bearing sources');
pass(sha(read('firestore.indexes.json'))==='8F3F62FF645E89F0F0FB89C1A2C292A4042DAEFF7A9FF4F8183E941615272CD0','Firestore indexes retain approved 52-entry topology');
pass(sha(read('firestore.rules'))===c.protectedFiles['firestore.rules'],'Firestore rules remain pinned unchanged');
pass(sha(read('functions/index.js'))===c.protectedFiles['functions/index.js'],'Function exports remain pinned unchanged');
const src=read('functions/traineeAttendance.js').toString('utf8');
const start=src.indexOf('async function handleAssignmentSave(');
const end=src.indexOf('return async function traineeAttendanceHandler',start);
const handler=src.slice(start,end);
pass(start>=0&&end>start,'backend manual assignment scope exists');
pass(handler.includes('MANAGEMENT_ASSIGNMENT_ROLES.has(currentActor.role)')&&handler.includes('payload?.dashboardAction !== true'),'non-management write requires explicit dashboard action');
pass(handler.includes('resolveActingSupervisorEffectiveAccess')&&handler.includes('slotAllowed(access,'),'server revalidates Acting assignment scope');
pass(handler.includes('db.runTransaction(')&&handler.includes('orienteeManualAssignmentAudits'),'revisioned transaction and audit remain');
const required=['scripts/dashboard-patch01-gate-reviewed-smoke.cjs','scripts/dashboard-patch01-isolated-smoke.cjs','scripts/coverage-final-closure-smoke.cjs'];
for(const file of required)pass(c.requiredSmokeChecks.some(x=>x.command==='node'&&x.args?.length===1&&x.args[0]===file),'official gate requires smoke '+file);
const report=[];gate.verifyProtectedFiles({protectedFiles:Object.fromEntries(Object.keys(protectedPins).map(k=>[k,sha(read(k))]))},{pass:(label)=>report.push(['PASS',label]),fail:(label)=>report.push(['FAIL',label])});
pass(report.length===Object.keys(protectedPins).length&&report.every(x=>x[0]==='PASS'),'official protected verifier accepts exact reviewed bytes');
const negative=[];gate.verifyProtectedFiles({protectedFiles:{'functions/traineeAttendance.js':'0'.repeat(64)}},{pass:()=>negative.push('PASS'),fail:()=>negative.push('FAIL')});
pass(negative.length===1&&negative[0]==='FAIL','official verifier remains fail-closed against server tampering');
console.log('PATCH01 GATE REVIEW: '+count+'/'+count+' PASS; EMULATOR + DEVICE QA + PRODUCTION = HOLD');
