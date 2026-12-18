'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = process.env.DUTYSYNC_TRAINEE_EVENTS_BUILD_ROOT || path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const hub = require(path.join(root, 'functions', 'educatorHub.js'));
const viewAsConfig = require(path.join(root, 'functions', 'shared', 'viewAsConfig.json'));
const backend = read('functions/educatorHub.js');
const service = read('app/educatorHub/educatorHubService.ts');
const types = read('app/educatorHub/educatorHubTypes.ts');
const workspace = read('app/educatorHub/TraineeEventsWorkspace.tsx');
const reportExport = read('app/educatorHub/traineeEventsReport.ts');
const hubScreen = read('app/EducatorHubScreen.tsx');
const profile = read('app/EducatorTraineeProfileScreen.tsx');
const home = read('app/HomeScreen.tsx');
const homeLink = read('app/homeRosterLink.ts');
const trainerWorkspace = read('app/educatorHub/EducationTrainerWorkspace.tsx');
const traineeReviews = read('app/educatorHub/TraineeReviewsWorkspace.tsx');
const traineeReviewDetails = read('app/educatorHub/TraineeReviewDetailsView.tsx');
const summativeUi = read('app/educatorHub/SummativeUI.tsx');
const trainingDashboard = read('app/EducatorTrainingDashboardScreen.tsx');
const evaluationCenter = read('app/EducatorEvaluationCenterScreen.tsx');
const evaluationDetails = read('app/EducatorEvaluationDetailsScreen.tsx');
const spotDetails = read('app/EducatorSpotCheckDetailsScreen.tsx');
const spotScreen = read('app/EducatorSpotCheckScreen.tsx');
const summativeScreen = read('app/EducatorSummativeScreen.tsx');
const eventBadge = read('app/educatorHub/TraineeEventBadge.tsx');
const appRoot = read('App.tsx');
let passed = 0;
function check(name, fn) { fn(); passed += 1; console.log(`PASS ${name}`); }
async function checkAsync(name, fn) { await fn(); passed += 1; console.log(`PASS ${name}`); }
class FakeHttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
class FakeDocSnapshot {
  constructor(ref, data) { this.ref = ref; this.id = ref.id; this.exists = data !== undefined; this._data = data; }
  data() { return this._data; }
}
class FakeQuerySnapshot { constructor(docs) { this.docs = docs; this.size = docs.length; this.empty = docs.length === 0; } }
class FakeDocumentRef {
  constructor(db, pathValue) { this.db = db; this.path = pathValue; this.id = pathValue.split('/').at(-1); }
  collection(name) { return new FakeCollectionRef(this.db, `${this.path}/${name}`); }
  async get() { return this.db.snapshot(this); }
}
class FakeQuery {
  constructor(db, collectionPath, filters = [], order = null, max = null, startAfterValue = undefined) { this.db = db; this.collectionPath = collectionPath; this.filters = filters; this.order = order; this.max = max; this.startAfterValue = startAfterValue; }
  where(field, op, value) { assert.ok(['==','array-contains','>=','<='].includes(op), `Unsupported fake op ${op}`); return new FakeQuery(this.db, this.collectionPath, [...this.filters, [field, op, value]], this.order, this.max, this.startAfterValue); }
  orderBy(field, dir = 'asc') { return new FakeQuery(this.db, this.collectionPath, this.filters, [field, dir], this.max, this.startAfterValue); }
  limit(count) { return new FakeQuery(this.db, this.collectionPath, this.filters, this.order, count, this.startAfterValue); }
  startAfter(value) { return new FakeQuery(this.db, this.collectionPath, this.filters, this.order, this.max, value); }
  async get() { return this.db.query(this); }
}
class FakeCollectionRef extends FakeQuery {
  constructor(db, collectionPath) { super(db, collectionPath); this.path = collectionPath; }
  doc(id) { return new FakeDocumentRef(this.db, `${this.collectionPath}/${id}`); }
}
class FakeTransaction {
  constructor(db) { this.db = db; this.ops = []; }
  async get(ref) { return ref.get(); }
  async getAll(...refs) { return Promise.all(refs.map((ref) => this.get(ref))); }
  create(ref, value) { this.ops.push(['create', ref.path, value, {}]); }
  set(ref, value, options) { this.ops.push(['set', ref.path, value, options || {}]); }
  delete(ref) { this.ops.push(['delete', ref.path]); }
  commit() {
    for (const [kind, p] of this.ops) {
      if (kind === 'create' && this.db.store.has(p)) { const error = new Error(`Document already exists: ${p}`); error.code = 'already-exists'; throw error; }
    }
    for (const [kind, p, value, options] of this.ops) {
      if (kind === 'delete') this.db.store.delete(p);
      else if (kind === 'create') this.db.store.set(p, structuredClone(value));
      else if (options && options.merge) this.db.store.set(p, { ...(this.db.store.get(p) || {}), ...structuredClone(value) });
      else this.db.store.set(p, structuredClone(value));
    }
  }
}
class FakeDb {
  constructor(entries = []) { this.store = new Map(entries.map(([k,v]) => [k, structuredClone(v)])); this.transactionCount = 0; this.failNextTransactionCommit = false; }
  collection(name) { return new FakeCollectionRef(this, name); }
  snapshot(ref) { const value = this.store.has(ref.path) ? structuredClone(this.store.get(ref.path)) : undefined; return new FakeDocSnapshot(ref, value); }
  async query(query) {
    const prefix = `${query.collectionPath}/`;
    const depth = query.collectionPath.split('/').length + 1;
    let docs = [];
    for (const [p, raw] of this.store.entries()) {
      if (!p.startsWith(prefix) || p.split('/').length !== depth) continue;
      const data = structuredClone(raw);
      const ok = query.filters.every(([field, op, value]) => {
        const actual = data?.[field];
        if (op === '==') return actual === value;
        if (op === 'array-contains') return Array.isArray(actual) && actual.includes(value);
        if (op === '>=') return actual >= value;
        if (op === '<=') return actual <= value;
        return false;
      });
      if (!ok) continue;
      docs.push(new FakeDocSnapshot(new FakeDocumentRef(this, p), data));
    }
    if (query.order) {
      const [field, dir] = query.order;
      docs.sort((a,b) => { const av=a.data()?.[field] ?? '', bv=b.data()?.[field] ?? ''; const cmp=av<bv?-1:av>bv?1:0; return dir === 'desc' ? -cmp : cmp; });
      if (query.startAfterValue !== undefined) docs = docs.filter((doc) => dir === 'desc' ? doc.data()?.[field] < query.startAfterValue : doc.data()?.[field] > query.startAfterValue);
    }
    if (Number.isFinite(query.max)) docs = docs.slice(0, query.max);
    return new FakeQuerySnapshot(docs);
  }
  async runTransaction(fn) {
    this.transactionCount += 1;
    const tx = new FakeTransaction(this);
    const result = await fn(tx);
    if (this.failNextTransactionCommit) { this.failNextTransactionCommit = false; const error = new Error('Injected transaction failure'); error.code = 'aborted'; throw error; }
    tx.commit();
    return result;
  }
}
function canonicalEmployeeId(value) { return String(value || '').trim().replace(/^0+(?=\d)/, ''); }
function makeAdmin() { return { firestore: { Timestamp: { fromMillis: (ms) => ({ __timestampMs: ms }) }, FieldValue: { serverTimestamp: () => ({ __serverTimestamp: true }) } } }; }
function makeHandler(db) {
  return hub.createEducatorHubHandler({
    admin: makeAdmin(), db, HttpsError: FakeHttpsError, canonicalEmployeeId,
    normalizeRole: (v) => String(v || '').trim().toLowerCase(),
    evaluateEmployeeAccess: () => ({ allowed: true }), todayIsoRiyadh: () => '2026-09-13',
    isEducation9DCode: (v) => /^9D/i.test(String(v || '')), createNotification: async () => ({ created: true }),
    loadEffectivePreceptorAuthority: async (dateKey) => {
      const roster = db.store.get(`rosterDailyCoverage/${dateKey}_cc`);
      const relationships = (roster?.orienteeStaff || []).flatMap((entry) => {
        const trainerId = canonicalEmployeeId(entry.preceptorEmployeeId);
        const trainer = (roster.onDutyStaffDay || []).find((row) => canonicalEmployeeId(row.employeeId) === trainerId);
        if (!trainer) return [];
        return [{ traineeEmployeeId: canonicalEmployeeId(entry.employeeId), trainerEmployeeId: trainerId,
          trainer, attendanceExpected: true, context: { targetArea: entry.targetArea, targetShift: entry.targetShift } }];
      });
      return { relationships };
    },
  });
}
function employeeEntry(uid, role, employeeId, extra = {}) { return [`employees/${employeeId}`, { authUid: uid, role, employeeId, fullName: `${role}-${employeeId}`, email: extra.email || `${employeeId}@example.test`, isActive: true, ...extra }]; }
function orienteeEntry(directoryId='trainee-doc', orienteeId='8001', displayName='Trainee One', startDate='2026-01-01', active=true) { return [`orienteeDirectory/${directoryId}`, { displayName, orienteeId, kfmcEmail: `${orienteeId}@example.test`, level: 'intermediate', startDate, finishDate: '2026-12-31', orienteeActive: active, searchTokens: ['trainee',orienteeId] }]; }
function coverageEntry(date='2026-09-13', code='OC1', preceptorId='42') { return [`rosterDailyCoverage/${date}_cc`, { date, rosterType:'cc', orienteeStaff:[{ employeeId:'8001', employeeIdNormalized:'8001', employeeName:'Trainee One', kfmcEmail:'8001@example.test', orienteeCode:code, targetArea:'cc', targetShift:'day', preceptorEmployeeId:preceptorId, preceptorName:'Trainer 42' }], onDutyStaffDay:[{ employeeId:'42', employeeIdNormalized:'42', employeeName:'Trainer 42', shiftCode:'C1', email:'42@example.test' }, { employeeId:'9000', employeeIdNormalized:'9000', employeeName:'Educator 9D', shiftCode:'9D', email:'9000@example.test' }] }]; }
function baseOwnerDb(extra=[]) { return new FakeDb([employeeEntry('owner-uid','owner','1001',{email:String(viewAsConfig.ownerEmail||'owner@example.test').toLowerCase()}), orienteeEntry(), coverageEntry(), ...extra]); }
function ctx(uid='owner-uid', email=String(viewAsConfig.ownerEmail||'owner@example.test').toLowerCase()) { return { auth:{ uid, token:{ email } } }; }
function eventPath(id) { return `educatorHub/traineeEvents/events/${id}`; }
function auditPath(id, rev) { return `educatorHub/traineeEvents/audits/${id}_${String(rev).padStart(4,'0')}`; }
function lockPath(directoryId, date='2026-09-13') { return `educatorHub/traineeEvents/locks/${hub.stableTraineeKey(directoryId)}_${date}_schedule`; }
async function createEvent(db, overrides={}) {
  const payload = { action:'trainee_event_save', clientRequestId:overrides.clientRequestId || `req_${Math.random()}`, directoryId:'trainee-doc', eventType:'sick_leave', startDate:'2026-09-13', endDate:'2026-09-13', reason:'Operational trainee event', notes:'', ...overrides };
  return makeHandler(db)(payload, ctx());
}
check('Trainee Events exposes exactly the seven approved choices without changing Employee Events', () => {
  const kept = ['sick_leave','emergency_leave','death_leave','absence','code_change','early_leave','late_coming'];
  const removed = ['annual_leave','accompany_leave','overtime','time_owing'];
  const traineeTypeBlock = backend.match(/const TRAINEE_EVENT_TYPES = Object\.freeze\(\{([\s\S]*?)\}\);/)?.[1] || '';
  const traineeTypeUnion = types.match(/export type TraineeEventType =([\s\S]*?);/)?.[1] || '';
  for (const key of kept) { assert.match(traineeTypeBlock, new RegExp(key)); assert.match(traineeTypeUnion, new RegExp(`'${key}'`)); }
  for (const key of removed) { assert.doesNotMatch(traineeTypeBlock, new RegExp(key)); assert.doesNotMatch(traineeTypeUnion, new RegExp(`'${key}'`)); }
  assert.match(workspace, /const TRAINEE_EVENT_KEYS = \['sick_leave', 'emergency_leave', 'death_leave', 'absence', 'code_change', 'early_leave', 'late_coming'\] as const/);
  assert.match(workspace, /EVENT_TYPE_OPTIONS\.map[\s\S]*\.filter/);
  assert.match(backend, /UNAVAILABLE_OPERATIONAL_EVENT_TYPES = new Set\(\['sick_leave', 'emergency_leave', 'annual_leave', 'death_leave', 'accompany_leave', 'absence'\]\)/);
  assert.match(backend, /SUPPORT_OPERATIONAL_EVENT_TYPES = new Set\(\['overtime', 'time_owing'\]\)/);
});
check('Trainee Events is callable-only and introduces no client Firestore mutation', () => {
  assert.match(service, /'trainee_event_save'/); assert.match(service, /'trainee_event_cancel'/); assert.match(service, /'trainee_event_report'/); assert.match(service, /'trainee_event_overview_report'/);
  assert.doesNotMatch(`${service}\n${workspace}\n${profile}`, /setDoc\(|updateDoc\(|deleteDoc\(/);
});
check('Unified DutySync DateRangeCalendar and plus-minus steppers are used', () => {
  assert.match(workspace, /DutySyncDateRangeCalendar/); assert.match(workspace, /function Stepper/); assert.match(workspace, /name="remove"/); assert.match(workspace, /name="add"/);
});
check('Trainee Events stays inside EducatorHub routing without App.tsx route mutation', () => {
  assert.match(hubScreen, /routeMode === 'traineeEvents'/); assert.match(hubScreen, /<TraineeEventsWorkspace/); assert.doesNotMatch(appRoot, /TraineeEventsWorkspace|TraineeEventsScreen/);
});
check('Trainee event state is projected across profile, trainee/trainer Home and trainer workspace', () => {
  assert.match(profile, /Orientee Events/); assert.match(profile, /loadTraineeEvents/);
  assert.match(home, /loadTraineeEventHome\(employeeId, true\)/); assert.match(home, /eventByOrienteeId\.get\(String\(entry\.employeeId/); assert.match(homeLink, /employeeId: memberIdentity\(entry\)/);
  assert.match(trainerWorkspace, /loadTraineeEventDayStatus/); assert.match(trainerWorkspace, /traineeEventPill/);
});
check('Active Trainee Event badge follows the trainee across every Hub identity surface', () => {
  assert.match(eventBadge, /export function TraineeEventBadge/); assert.match(eventBadge, /matchTraineeEvent/);
  assert.match(traineeReviews, /TraineeEventBadge/); assert.match(traineeReviewDetails, /TraineeEventBadge/);
  assert.match(summativeUi, /TraineeEventBadge/); assert.match(trainingDashboard, /TraineeEventBadge/);
  assert.match(evaluationCenter, /loadTraineeEventDayStatus/); assert.match(evaluationDetails, /TraineeEventBadge/);
  assert.match(spotDetails, /TraineeEventBadge/); assert.match(spotScreen, /TraineeEventBadge/); assert.match(summativeScreen, /TraineeEventBadge/);
  assert.match(backend, /handleSpotProgress\(actor\)/); assert.match(backend, /handleTrainerReviewsList\(actor\)[\s\S]*activeEvent/);
});
check('Code Change defaults smart code and effective shift while still allowing an explicit Day/Night change', () => {
  assert.match(workspace, /firstAlternative = \(result\.schedule\.codeSuggestions \|\| \[\]\)\.find\(\(code\) => code !== result\.schedule\.shiftCode\)/);
  assert.match(workspace, /setNewShift\(scheduleShift\)/);
  assert.match(workspace, /Effective shift/);
  assert.match(workspace, /newShift: isCodeChange \? newShift : ''/);
});
check('Reporting is all-trainee by default, multi-period and exports the simplified overview', () => {
  assert.match(backend, /TRAINEE_EVENT_MAX_REPORT_PERIODS = 8/); assert.match(workspace, /MAX_PERIODS = 8/); assert.match(workspace, /loadTraineeEventOverviewReport/);
  assert.match(workspace, /mode === 'manage' && <PremiumCard/); assert.match(workspace, /overview\.rows\.map/); assert.match(workspace, /trainingMonthsLabel/);
  assert.match(reportExport, /exportTraineeEventOverviewWorkbook/); assert.match(reportExport, /Orientees/); assert.match(reportExport, /Summary/); assert.match(reportExport, /Periods/);
  for (const label of ['Sick Leave','Emergency Leave','Death Leave','Absence','Code Change','Early Leave','Late Coming']) assert.match(reportExport, new RegExp(label));
});
check('No polling/listeners were added by Trainee Events client surfaces', () => {
  assert.doesNotMatch(`${service}\n${workspace}\n${profile}\n${trainerWorkspace}`, /onSnapshot|setInterval\(/);
});
check('Server owns audit, conflict locks and View As mutation denial', () => {
  assert.match(backend, /traineeEventAudits/); assert.match(backend, /traineeEventLocks/); assert.match(backend, /transaction\.create\(traineeEventAudits/);
  assert.match(backend, /View As is read-only\. Exit preview mode to manage Orientee Events/);
});
check('Code Change is canonical, single-day and schedule-aware', () => {
  assert.equal(hub.traineeEventImpactKind('code_change'),'code_change');
  assert.deepEqual(hub.enumerateIsoDates('2026-09-13','2026-09-15'),['2026-09-13','2026-09-14','2026-09-15']);
  const suggestions = hub.traineeEventCodeSuggestions('OC1','cc','Day');
  assert.ok(suggestions.includes('OC1')); assert.ok(suggestions.includes('OG1')); assert.ok(suggestions.includes('ONC1'));
  assert.match(backend, /Code Change is limited to one day/); assert.match(backend, /Choose a different code or effective shift/); assert.match(backend, /Choose Day or Night for the effective Code Change shift/);
  assert.match(types, /newShift\?: 'day' \| 'night' \| string/);
});
check('Trainee Event overlay updates code and effective shift while preserving trainee identity', () => {
  const snapshot = { trainees:[{ employeeId:'8001', identities:['8001'], shift:'day', shiftCode:'OC1', sourceMember:{ orienteeCode:'OC1', shiftCode:'OC1', sourceShift:'day' } }], staff:[] };
  const event = { status:'active', orienteeId:'8001', impactKind:'code_change', newShiftCode:'OG1', newShift:'night', updatedAtMs:2 };
  const next = hub.applyTraineeEventsToDutySnapshot(snapshot,[event],canonicalEmployeeId);
  assert.equal(next.trainees[0].employeeId,'8001'); assert.equal(next.trainees[0].shiftCode,'OG1'); assert.equal(next.trainees[0].shift,'night'); assert.equal(next.trainees[0].sourceMember.orienteeCode,'OG1'); assert.equal(next.trainees[0].sourceMember.sourceShift,'night');
});
async function createAuditLockSuite() {
  const db=baseOwnerDb(); const result=await createEvent(db,{clientRequestId:'create-1'}); const id=hub.deterministicTraineeEventId('owner-uid','create-1');
  assert.equal(result.eventId,id); const event=db.store.get(eventPath(id)); assert.equal(event.status,'active'); assert.equal(event.eventType,'sick_leave'); assert.deepEqual(event.affectedDates,['2026-09-13']);
  assert.equal(event.originalShiftCode,'OC1'); assert.equal(event.createdByEmployeeId,'1001'); assert.equal(db.store.has(auditPath(id,1)),true); assert.equal(db.store.has(lockPath('trainee-doc')),true);
  const audit=db.store.get(auditPath(id,1)); assert.equal(audit.action,'create'); assert.equal('reason' in audit,false); assert.equal('notes' in audit,false);
}
async function conflictSuite() {
  const db=baseOwnerDb(); await createEvent(db,{clientRequestId:'conflict-1'});
  await assert.rejects(()=>createEvent(db,{clientRequestId:'conflict-2',eventType:'code_change',newShiftCode:'OG1'}),(e)=>e?.code==='already-exists');
  assert.equal([...db.store.keys()].filter(k=>k.includes('/events/')).length,1);
}
async function coexistSuite() {
  const db=baseOwnerDb(); const a=await createEvent(db,{clientRequestId:'timing-1',eventType:'early_leave',hours:1.25}); const b=await createEvent(db,{clientRequestId:'timing-2',eventType:'late_coming',hours:2.5});
  assert.ok(db.store.has(eventPath(a.eventId))); assert.ok(db.store.has(eventPath(b.eventId))); assert.equal(db.store.has(lockPath('trainee-doc')),false);
  assert.equal(db.store.get(eventPath(a.eventId)).hours,1.25); assert.equal(db.store.get(eventPath(b.eventId)).hours,2.5);
}
async function effectiveShiftCodeChangeSuite() {
  const db=baseOwnerDb();
  const result=await createEvent(db,{clientRequestId:'shift-only-code-change',eventType:'code_change',newShiftCode:'OC1',newShift:'night'});
  const event=db.store.get(eventPath(result.eventId));
  assert.equal(event.newShiftCode,'OC1'); assert.equal(event.shift,'day'); assert.equal(event.newShift,'night');
}
async function validationSuite() {
  const cases=[
    [{eventType:'code_change',newShiftCode:'OG1',endDate:'2026-09-14'},'invalid-argument'],
    [{eventType:'code_change',newShiftCode:'OC1'},'invalid-argument'],
    [{eventType:'code_change',newShiftCode:'D1'},'invalid-argument'],
    [{eventType:'early_leave',hours:0},'invalid-argument'],
    [{eventType:'late_coming',hours:24.25},'invalid-argument'],
    [{eventType:'annual_leave'},'invalid-argument'],
    [{eventType:'accompany_leave'},'invalid-argument'],
    [{eventType:'overtime',hours:2},'invalid-argument'],
    [{eventType:'time_owing',hours:2},'invalid-argument'],
    [{eventType:'sick_leave',reason:'x'.repeat(4001)},'invalid-argument'],
    [{eventType:'sick_leave',notes:'x'.repeat(4001)},'invalid-argument'],
    [{eventType:'sick_leave',endDate:'2027-01-20'},'invalid-argument'],
  ];
  for(const [overrides, code] of cases){const db=baseOwnerDb();const before=structuredClone([...db.store]);await assert.rejects(()=>createEvent(db,{clientRequestId:`bad-${Math.random()}`,...overrides}),(e)=>e?.code===code);assert.deepEqual([...db.store],before,'Invalid input must not mutate Firestore');assert.ok(db.transactionCount<=1,'Validation may perform one read-only schedule context transaction');}
  const db=baseOwnerDb();const ok=await createEvent(db,{clientRequestId:'max-text',reason:'x'.repeat(4000),notes:'y'.repeat(4000)});assert.equal(db.store.get(eventPath(ok.eventId)).reason.length,4000);
}
async function updateRevisionSuite() {
  const db=baseOwnerDb(); const first=await createEvent(db,{clientRequestId:'update-create'}); const id=first.eventId;
  await assert.rejects(()=>createEvent(db,{eventId:id,expectedRevision:99,clientRequestId:'update-stale',eventType:'sick_leave',reason:'stale'}),(e)=>e?.code==='aborted');
  assert.equal(db.store.get(eventPath(id)).revision,1);
  const result=await createEvent(db,{eventId:id,expectedRevision:1,clientRequestId:'update-ok',eventType:'death_leave',reason:'approved update'}); assert.equal(result.eventId,id);
  assert.equal(db.store.get(eventPath(id)).revision,2); assert.equal(db.store.get(eventPath(id)).eventType,'death_leave'); assert.equal(db.store.get(auditPath(id,2)).action,'update');
}
async function cancelSuite() {
  const db=baseOwnerDb(); const created=await createEvent(db,{clientRequestId:'cancel-create'}); const id=created.eventId; assert.equal(db.store.has(lockPath('trainee-doc')),true);
  const result=await makeHandler(db)({action:'trainee_event_cancel',eventId:id,expectedRevision:1,reason:'Schedule corrected after verification.'},ctx());
  assert.equal(result.cancelled,true); const event=db.store.get(eventPath(id)); assert.equal(event.status,'cancelled'); assert.equal(event.revision,2); assert.equal(db.store.has(lockPath('trainee-doc')),false); assert.equal(db.store.get(auditPath(id,2)).action,'cancel');
  await assert.rejects(()=>makeHandler(db)({action:'trainee_event_cancel',eventId:id,expectedRevision:2,reason:'Second cancel must fail.'},ctx()),(e)=>e?.code==='failed-precondition');
}
async function transactionFailureSuite() {
  const db=baseOwnerDb(); db.failNextTransactionCommit=true;
  await assert.rejects(()=>createEvent(db,{clientRequestId:'tx-fail'}),(e)=>e?.code==='aborted');
  const id=hub.deterministicTraineeEventId('owner-uid','tx-fail'); assert.equal(db.store.has(eventPath(id)),false); assert.equal(db.store.has(auditPath(id,1)),false); assert.equal(db.store.has(lockPath('trainee-doc')),false);
}
async function viewAsDeniedSuite() {
  const db=baseOwnerDb();
  await assert.rejects(()=>makeHandler(db)({action:'trainee_event_save',directoryId:'trainee-doc',clientRequestId:'preview',eventType:'sick_leave',startDate:'2026-09-13',endDate:'2026-09-13',viewAsPreview:{mode:'employee',employeeDocumentId:'8994'}},ctx()),(e)=>e?.code==='failed-precondition');
  assert.equal(db.transactionCount,0);
}
async function nonHubDeniedSuite() {
  const db=new FakeDb([employeeEntry('normal-uid','employee','8995'),orienteeEntry(),coverageEntry()]);
  await assert.rejects(()=>makeHandler(db)({action:'trainee_event_list',directoryId:'trainee-doc'},ctx('normal-uid','8995@example.test')),(e)=>e?.code==='permission-denied');
}
async function educator9dAllowedSuite() {
  const db=new FakeDb([employeeEntry('edu-uid','employee','9000'),orienteeEntry(),coverageEntry()]);
  const result=await makeHandler(db)({action:'trainee_event_save',clientRequestId:'edu-create',directoryId:'trainee-doc',eventType:'late_coming',startDate:'2026-09-13',endDate:'2026-09-13',hours:0.5},ctx('edu-uid','9000@example.test'));
  assert.ok(result.eventId); assert.equal(db.store.get(eventPath(result.eventId)).createdByEmployeeId,'9000');
}
async function reportSuite() {
  const db=baseOwnerDb();
  const a=await createEvent(db,{clientRequestId:'report-a',eventType:'sick_leave',startDate:'2026-09-13',endDate:'2026-09-14'});
  await createEvent(db,{clientRequestId:'report-b',eventType:'late_coming',startDate:'2026-09-20',endDate:'2026-09-20',hours:3});
  await makeHandler(db)({action:'trainee_event_cancel',eventId:a.eventId,expectedRevision:1,reason:'Cancelled for report testing.'},ctx());
  const result=await makeHandler(db)({action:'trainee_event_report',directoryId:'trainee-doc',periods:[{id:'p1',startDate:'2026-09-01',endDate:'2026-09-15'},{id:'p2',startDate:'2026-09-16',endDate:'2026-09-30'}],includeCancelled:true},ctx());
  assert.equal(result.items.length,2); assert.equal(result.summary.eventCount,2); assert.equal(result.summary.cancelledCount,1); assert.equal(result.periodSummaries.length,2); assert.equal(result.periodSummaries[0].eventCount,1); assert.equal(result.periodSummaries[1].eventCount,1);
  const filtered=await makeHandler(db)({action:'trainee_event_report',directoryId:'trainee-doc',periods:[{id:'p',startDate:'2026-09-01',endDate:'2026-09-30'}],eventType:'late_coming',includeCancelled:false},ctx()); assert.equal(filtered.items.length,1); assert.equal(filtered.items[0].eventType,'late_coming');
  await assert.rejects(()=>makeHandler(db)({action:'trainee_event_report',directoryId:'trainee-doc',periods:[{id:'p',startDate:'2026-09-01',endDate:'2026-09-30'}],eventType:'overtime'},ctx()),(e)=>e?.code==='invalid-argument');
}
async function overviewReportSuite() {
  const db=baseOwnerDb([
    orienteeEntry('trainee-doc-2','8002','Trainee Zero','2026-06-20',true),
    orienteeEntry('trainee-doc-inactive','8003','Inactive Trainee','2026-02-01',false),
  ]);
  await createEvent(db,{clientRequestId:'overview-sick',eventType:'sick_leave',startDate:'2026-09-10',endDate:'2026-09-10'});
  await createEvent(db,{clientRequestId:'overview-late',eventType:'late_coming',startDate:'2026-09-12',endDate:'2026-09-12',hours:0.5});
  const cancelled=await createEvent(db,{clientRequestId:'overview-cancelled',eventType:'absence',startDate:'2026-08-20',endDate:'2026-08-20'});
  await makeHandler(db)({action:'trainee_event_cancel',eventId:cancelled.eventId,expectedRevision:1,reason:'Cancelled before overview reporting.'},ctx());
  const result=await makeHandler(db)({action:'trainee_event_overview_report',periods:[{id:'sep',startDate:'2026-09-01',endDate:'2026-09-30'},{id:'aug',startDate:'2026-08-01',endDate:'2026-08-31'}]},ctx());
  assert.equal(result.rows.length,2); assert.equal(result.summary.traineeCount,2); assert.equal(result.summary.eventCount,2); assert.equal(result.asOfDate,'2026-09-13');
  const one=result.rows.find((row)=>row.trainee.directoryId==='trainee-doc'); const zero=result.rows.find((row)=>row.trainee.directoryId==='trainee-doc-2');
  assert.ok(one); assert.ok(zero); assert.equal(one.trainingMonths,8); assert.equal(zero.trainingMonths,2); assert.equal(one.eventCount,2); assert.equal(zero.eventCount,0);
  assert.equal(one.typeTotals.sick_leave,1); assert.equal(one.typeTotals.late_coming,1); assert.equal(one.typeTotals.absence,0); assert.equal(result.summary.typeTotals.sick_leave,1); assert.equal(result.summary.typeTotals.late_coming,1);
  assert.deepEqual(Object.keys(one.typeTotals).sort(), ['absence','code_change','death_leave','early_leave','emergency_leave','late_coming','sick_leave'].sort());
  assert.equal(hub.elapsedTrainingMonths('2026-09-13','2026-09-13'),0); assert.equal(hub.elapsedTrainingMonths('2026-08-14','2026-09-13'),0); assert.equal(hub.elapsedTrainingMonths('2026-08-13','2026-09-13'),1);
}
async function trainerHomeSuite() {
  const db=baseOwnerDb(); const created=await createEvent(db,{clientRequestId:'trainer-home',eventType:'sick_leave'}); assert.ok(created.eventId);
  db.store.set('employees/42',{authUid:'trainer-uid',role:'employee',employeeId:'42',fullName:'Trainer 42',email:'42@example.test',isActive:true});
  const result=await makeHandler(db)({action:'trainee_event_home'},ctx('trainer-uid','42@example.test'));
  assert.equal(result.selfEvent,null); assert.equal(result.traineeEvents.length,1); assert.equal(result.traineeEvents[0].orienteeId,'8001'); assert.equal(result.traineeEvents[0].event.eventType,'sick_leave');
}
async function orienteeHomeSuite() {
  const db=baseOwnerDb(); await createEvent(db,{clientRequestId:'orientee-home',eventType:'death_leave'});
  db.store.set('employees/8001',{authUid:'trainee-uid',role:'orientee',effectivePersonType:'orientee',employeeId:'8001',fullName:'Trainee One',email:'8001@example.test',isActive:true});
  const result=await makeHandler(db)({action:'trainee_event_home'},ctx('trainee-uid','8001@example.test'));
  assert.equal(result.selfEvent.eventType,'death_leave'); assert.equal(result.traineeEvents.length,0);
}
async function dayStatusSuite() {
  const db=baseOwnerDb(); await createEvent(db,{clientRequestId:'day-a',eventType:'early_leave',hours:1}); await createEvent(db,{clientRequestId:'day-b',eventType:'late_coming',hours:2});
  const result=await makeHandler(db)({action:'trainee_event_day_status',dateKey:'2026-09-13'},ctx()); assert.equal(result.items.length,2); assert.ok(result.items.every(x=>x.status==='active'));
}
async function formContextSuite() {
  const db=baseOwnerDb(); const result=await makeHandler(db)({action:'trainee_event_form_context',directoryId:'trainee-doc',dateKey:'2026-09-13'},ctx());
  assert.equal(result.schedule.matched,true); assert.equal(result.schedule.shiftCode,'OC1'); assert.ok(result.schedule.codeSuggestions.includes('OG1')); assert.equal(result.trainee.orienteeId,'8001');
}
(async()=>{
  await checkAsync('create writes event immutable audit and deterministic schedule lock atomically', createAuditLockSuite);
  await checkAsync('schedule-impact lock rejects overlapping unavailable/code-change events', conflictSuite);
  await checkAsync('Early Leave and Late Coming can coexist and preserve quarter-hour values', coexistSuite);
  await checkAsync('Code Change may keep the orientee code while explicitly moving Day to Night', effectiveShiftCodeChangeSuite);
  await checkAsync('server validates duration code-change hours and 4000-character boundaries', validationSuite);
  await checkAsync('optimistic revision control rejects stale edit and audits valid update', updateRevisionSuite);
  await checkAsync('cancel is audited, releases locks and duplicate cancellation fails closed', cancelSuite);
  await checkAsync('injected transaction failure leaves no event audit or lock residue', transactionFailureSuite);
  await checkAsync('View As mutation is denied before transaction', viewAsDeniedSuite);
  await checkAsync('ordinary non-Hub employee cannot browse management Trainee Events', nonHubDeniedSuite);
  await checkAsync('current 9D educator can create Trainee Events through server authority', educator9dAllowedSuite);
  await checkAsync('legacy per-trainee multi-period report remains compatible with the seven approved types', reportSuite);
  await checkAsync('overview report returns every active trainee including zero-event rows with training months and seven-type counts', overviewReportSuite);
  await checkAsync('trainer Home receives active events for assigned trainees', trainerHomeSuite);
  await checkAsync('trainee Home receives own active event', orienteeHomeSuite);
  await checkAsync('day status returns active events for educator surfaces', dayStatusSuite);
  await checkAsync('form context auto-loads roster code and smart code suggestions', formContextSuite);
  console.log(`EDUCATOR HUB TRAINEE EVENTS v1.7.0 SMOKE: ${passed} checks passed`);
})().catch((error)=>{console.error(error?.stack||error);process.exit(1);});
