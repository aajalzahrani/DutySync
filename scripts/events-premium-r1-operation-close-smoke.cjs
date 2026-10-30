'use strict';

const assert = require('node:assert/strict');
const {
  createShiftEventMutationHandler,
  processDueEventLifecycle,
  periodLabelForDate,
  assertOperationCloseAllowed,
  operationCloseDueAt,
  dueLifecycleTransition,
  buildEmployeeSlotState,
} = require('../functions/shiftEventMutation');

let checks = 0;
function equal(actual, expected, message) {
  assert.deepEqual(actual, expected, message);
  checks += 1;
}
function ok(value, message) {
  assert.ok(value, message);
  checks += 1;
}

const SERVER_TIMESTAMP = Object.freeze({ __serverTimestamp: true });
let clock = Date.parse('2026-08-17T14:30:00.000Z');
function resolveServerValues(value) {
  if (value === SERVER_TIMESTAMP || value?.__serverTimestamp === true) {
    const date = new Date(clock += 1_000);
    return { toDate: () => date, toMillis: () => date.getTime(), seconds: Math.floor(date.getTime() / 1000) };
  }
  if (Array.isArray(value)) return value.map(resolveServerValues);
  if (value && typeof value === 'object') {
    const output = {};
    Object.entries(value).forEach(([key, item]) => { output[key] = resolveServerValues(item); });
    return output;
  }
  return value;
}

class FakeDocSnapshot {
  constructor(ref, value) {
    this.ref = ref;
    this.id = ref.id;
    this.exists = value !== undefined;
    this._value = value;
  }
  data() {
    return this._value === undefined ? undefined : structuredClonePreservingTimestamps(this._value);
  }
}

function structuredClonePreservingTimestamps(value) {
  if (Array.isArray(value)) return value.map(structuredClonePreservingTimestamps);
  if (value && typeof value === 'object') {
    if (typeof value.toDate === 'function' || typeof value.toMillis === 'function') return value;
    const output = {};
    Object.entries(value).forEach(([key, item]) => { output[key] = structuredClonePreservingTimestamps(item); });
    return output;
  }
  return value;
}

class FakeQuerySnapshot {
  constructor(docs) {
    this.docs = docs;
    this.empty = docs.length === 0;
    this.size = docs.length;
  }
}

class FakeDocRef {
  constructor(db, path) {
    this.db = db;
    this.path = path;
    this.id = path.split('/').pop();
  }
  collection(name) {
    return new FakeCollectionRef(this.db, `${this.path}/${name}`);
  }
  async get() {
    return new FakeDocSnapshot(this, this.db.store.get(this.path));
  }
}

class FakeQuery {
  constructor(db, collectionPath, filters = [], limitCount = 0) {
    this.db = db;
    this.collectionPath = collectionPath;
    this.filters = filters;
    this.limitCount = limitCount;
  }
  where(field, op, value) {
    return new FakeQuery(this.db, this.collectionPath, [...this.filters, { field, op, value }], this.limitCount);
  }
  limit(count) {
    return new FakeQuery(this.db, this.collectionPath, this.filters, count);
  }
  async get() {
    return this.db.querySnapshot(this);
  }
}

class FakeCollectionRef extends FakeQuery {
  constructor(db, collectionPath) {
    super(db, collectionPath);
    this.path = collectionPath;
  }
  doc(id) {
    const resolved = id || `auto-${String(++this.db.autoId).padStart(4, '0')}`;
    return new FakeDocRef(this.db, `${this.collectionPath}/${resolved}`);
  }
}

function valueAt(data, field) {
  return String(field).split('.').reduce((current, key) => current == null ? undefined : current[key], data);
}

function matchesFilter(data, filter) {
  const actual = valueAt(data, filter.field);
  const expected = filter.value;
  if (filter.op === '==') return actual === expected;
  if (filter.op === '<=') return actual !== undefined && actual <= expected;
  if (filter.op === '>=') return actual !== undefined && actual >= expected;
  if (filter.op === 'in') return Array.isArray(expected) && expected.includes(actual);
  if (filter.op === 'array-contains') return Array.isArray(actual) && actual.includes(expected);
  if (filter.op === 'array-contains-any') return Array.isArray(actual) && Array.isArray(expected) && expected.some((item) => actual.includes(item));
  throw new Error(`Unsupported fake query operator ${filter.op}`);
}

class FakeTransaction {
  constructor(db) {
    this.db = db;
    this.writes = [];
    this.hasWritten = false;
  }
  async get(target) {
    if (this.hasWritten) throw new Error('FAKE_READ_AFTER_WRITE');
    if (target instanceof FakeDocRef) return new FakeDocSnapshot(target, this.db.store.get(target.path));
    return this.db.querySnapshot(target);
  }
  create(ref, data) {
    this.hasWritten = true;
    this.writes.push({ type: 'create', ref, data });
  }
  set(ref, data, options) {
    this.hasWritten = true;
    this.writes.push({ type: 'set', ref, data, options });
  }
  update(ref, data) {
    this.hasWritten = true;
    this.writes.push({ type: 'update', ref, data });
  }
  delete(ref) {
    this.hasWritten = true;
    this.writes.push({ type: 'delete', ref });
  }
  commit() {
    for (const write of this.writes) {
      if (write.type === 'delete') {
        this.db.store.delete(write.ref.path);
        continue;
      }
      const incoming = resolveServerValues(write.data);
      const current = this.db.store.get(write.ref.path);
      if (write.type === 'create') {
        if (current !== undefined) throw new Error(`Document already exists: ${write.ref.path}`);
        this.db.store.set(write.ref.path, incoming);
      } else if (write.type === 'update') {
        if (current === undefined) throw new Error(`Document missing: ${write.ref.path}`);
        this.db.store.set(write.ref.path, { ...current, ...incoming });
      } else if (write.type === 'set') {
        this.db.store.set(write.ref.path, write.options?.merge && current ? { ...current, ...incoming } : incoming);
      }
    }
  }
}

class FakeFirestore {
  constructor() {
    this.store = new Map();
    this.autoId = 0;
  }
  collection(name) {
    return new FakeCollectionRef(this, name);
  }
  querySnapshot(query) {
    const prefix = `${query.collectionPath}/`;
    const expectedSegments = query.collectionPath.split('/').length + 1;
    const docs = [];
    for (const [path, data] of this.store.entries()) {
      if (!path.startsWith(prefix)) continue;
      if (path.split('/').length !== expectedSegments) continue;
      if (!query.filters.every((filter) => matchesFilter(data, filter))) continue;
      docs.push(new FakeDocSnapshot(new FakeDocRef(this, path), data));
    }
    docs.sort((a, b) => a.id.localeCompare(b.id, 'en'));
    return new FakeQuerySnapshot(query.limitCount ? docs.slice(0, query.limitCount) : docs);
  }
  async runTransaction(callback) {
    const transaction = new FakeTransaction(this);
    const result = await callback(transaction);
    transaction.commit();
    return result;
  }
}

class FakeHttpsError extends Error {
  constructor(code, message, details) {
    super(message);
    this.code = code;
    this.details = details;
  }
}


const db = new FakeFirestore();
const admin = { firestore: { FieldValue: { serverTimestamp: () => SERVER_TIMESTAMP } } };
const functions = { https: { HttpsError: FakeHttpsError } };
let activeRole = 'operation';
const handler = createShiftEventMutationHandler({
  functions, admin, db,
  resolveAuthenticatedEmployee: async () => ({
    id: `${activeRole}-doc`,
    data: {role: activeRole, employeeId:'101',fullName:'Synthetic Operator'},
  }),
  normalizeRole: (r)=>String(r||'').trim().toLowerCase(),
  canonicalEmployeeId: (r)=>String(r||'').trim(),
});
const today = Date.parse('2026-10-28T06:00:00.000Z');
function sample(id,type='overtime',overrides={}) {
  return {
    id, eventType:type, employeeId:'201',employeeIdNormalized:'201',
    employeeName:'Synthetic',eventTypeLabel:'Overtime',
    status:'approved_schedule_pending_update',operationalRevision:2,
    startDate:'2026-10-27',endDate:'2026-10-27', affectedDates:['2026-10-27'],
    durationDays:1,shift:'day',area:'cc',code:'D01', hours:12,
    createdAt:'2026-10-22T08:00:00.000Z',
    updatedAt:'2026-10-25T05:00:00.000Z',
    updatedBy:'prior-actor',updatedByName:'Prior Author',
    source:'app',
    ...overrides,
  };
}
let lastWrites=[];
db.runTransaction = async (fn) => {
  const trx = new FakeTransaction(db);
  const outcome = await fn(trx);
  lastWrites=trx.writes.map(w=>({type:w.type,path:w.ref.path,keys:Object.keys(w.data||{})}));
  trx.commit();
  return outcome;
};
const run = (input)=>handler({action:'operation_close',...input},{auth:{uid:'synthetic-uid'}});
function rejectionCode(error) { return error?.details?.mutationCode || error?.details?.code || error?.code || ''; }
async function expectReject(promise, type, message) {
  let caught;
  try { await promise; } catch(error) { caught=error; }
  ok(caught, message);
  ok(String(rejectionCode(caught)).includes(type), `${message} (${rejectionCode(caught)})`);
}
async function main() {
  // Day shift: exact end 19:00 Riyadh / 16:00 UTC. Readiness uses server clock.
  const day=sample('r1-day');
  equal(operationCloseDueAt(day),Date.parse('2026-10-27T16:00:00.000Z'),'day shift authoritative due');
  equal(assertOperationCloseAllowed(day,'operation',Date.parse('2026-10-27T16:00:00.000Z')),Date.parse('2026-10-27T16:00:00.000Z'),'authoritative at-boundary close');
  assert.throws(()=>assertOperationCloseAllowed(day,'owner',today),{code:'not_allowed'});checks+=1;
  assert.throws(()=>assertOperationCloseAllowed(day,'operation',Date.parse('2026-10-27T15:59:59.999Z')),{code:'not_ready'});checks+=1;
  db.store.set('shiftEvents/r1-day',day);
  let oldSnapshot=buildEmployeeSlotState([day],'201','2026-10-27','day');
  const response=await run({eventId:'r1-day',expectedStatus:day.status,expectedRevision:2});
  equal(response.mutationType,'operation_close','server returns explicit mutation');
  equal(response.event.status,'operation_closed','server closes day overtime');
  const updated=db.store.get('shiftEvents/r1-day');
  equal(updated.operationalRevision,3,'revision increments exactly once');
  equal(updated.updatedAt,day.updatedAt,'original updatedAt stays pinned');
  equal(updated.createdAt,day.createdAt,'createdAt not rewritten');
  equal(updated.updatedByName,day.updatedByName,'earlier update attribution not rewritten');
  ok(updated.operationClosedAt,'operation closed timestamp persisted');
  equal(updated.operationClosedBy,'101','authenticated Operation employee attribution');
  equal(lastWrites.length,2,'exactly event and revision written');
  equal(lastWrites.map(x=>x.path).sort(),['shiftEvents/r1-day','shiftEvents/r1-day/revisions/000003'].sort(),'no roster/claim/other collection writes');
  ok(lastWrites.find(x=>x.type==='update').keys.every(k=>!['updatedAt','createdAt','hours','code','coverageClaimId','scheduleImpactStatus'].includes(k)),'status-only closure write excludes projection and linkage fields');
  ok(db.store.get('shiftEvents/r1-day/revisions/000003')?.mutationType==='operation_close','audit revision exists');
  const newSnapshot=buildEmployeeSlotState([updated],'201','2026-10-27','day');
  equal({code:newSnapshot.effectiveReservedCode,group:newSnapshot.effectiveReservedGroup,owner:newSnapshot.assignmentEvent?.id,conflict:newSnapshot.hasConflict},{code:oldSnapshot.effectiveReservedCode,group:oldSnapshot.effectiveReservedGroup,owner:oldSnapshot.assignmentEvent?.id,conflict:oldSnapshot.hasConflict},'effective slot assignment unchanged by administrative close');
  const earlierAdd=sample('r1-other','time_owing',{
    code:'D02',updatedAt:'2026-10-24T05:00:00.000Z',
  });
  const slotBeforeOverlap=buildEmployeeSlotState([day,earlierAdd],'201','2026-10-27','day');
  const slotAfterOverlap=buildEmployeeSlotState([updated,earlierAdd],'201','2026-10-27','day');
  equal(slotAfterOverlap.assignmentEvent?.id,slotBeforeOverlap.assignmentEvent?.id,'overlapping Add precedence unchanged after closure');
  equal(slotAfterOverlap.effectiveReservedCode,slotBeforeOverlap.effectiveReservedCode,'overlapping Add effective code unchanged');
  const codeChange=sample('r1-code-change','code_change',{
    newShiftCode:'D03',code:'',status:'operation_closed',codeChangeSequence:1,
  });
  const slotBeforeCode=buildEmployeeSlotState([codeChange,day],'201','2026-10-27','day');
  const slotAfterCode=buildEmployeeSlotState([codeChange,updated],'201','2026-10-27','day');
  equal(slotAfterCode.assignmentEvent?.id,slotBeforeCode.assignmentEvent?.id,'overlapping Code Change precedence unchanged');
  equal(slotAfterCode.effectiveReservedCode,slotBeforeCode.effectiveReservedCode,'Code Change effective assignment unaffected');
  await expectReject(run({eventId:'r1-day',expectedStatus:day.status,expectedRevision:2}),'stale_revision','stale retry cannot duplicate revision');
  equal(db.store.get('shiftEvents/r1-day').operationalRevision,3,'stale retry has no second write');
  activeRole='owner';
  db.store.set('shiftEvents/r1-owner',sample('r1-owner'));
  await expectReject(run({eventId:'r1-owner',expectedStatus:day.status,expectedRevision:2}),'not_allowed','Owner cannot substitute for Operation');
  equal(db.store.get('shiftEvents/r1-owner').status,'approved_schedule_pending_update','unauthorized close writes nothing');
  activeRole='operation';
  const tb=sample('r1-tb','time_owing',{
    status:'schedule_updated_pending_operation_closure',
    source:'time_balance_coverage',coverageLinkMode:'atomic_event',
    coverageEndAt:'2026-10-26T14:43:00Z',coverageClaimId:'claim-safe-1',
    coverageOpportunityId:'opp-safe-1',hours:4,code:'D01',
  });
  db.store.set('shiftEvents/r1-tb',tb);
  equal(operationCloseDueAt(tb),Date.parse(tb.coverageEndAt),'linked TimeBalance exact coverageEndAt');
  const tbResponse=await run({eventId:'r1-tb',expectedStatus:tb.status,expectedRevision:2});
  equal(tbResponse.event.status,'operation_closed','linked TimeBalance gets manual Operation closure');
  const tbResult=db.store.get('shiftEvents/r1-tb');
  equal(tbResult.coverageClaimId,tb.coverageClaimId,'claim reference retained');
  equal(tbResult.coverageOpportunityId,tb.coverageOpportunityId,'opportunity reference retained');
  equal(tbResult.hours,tb.hours,'time amount retained');
  equal(tbResult.updatedAt,tb.updatedAt,'linked event precedence retained');
  equal(lastWrites.length,2,'linked close only event/revision writes');
  const notReady=sample('r1-future','overtime',{
    startDate:'2099-12-30',endDate:'2099-12-30',affectedDates:['2099-12-30'],
  });
  db.store.set('shiftEvents/r1-future',notReady);
  await expectReject(run({eventId:'r1-future',expectedStatus:notReady.status,expectedRevision:2}),'not_ready','not-ready future Overtime is denied by server');
  const notSupport=sample('r1-unsupported','code_change');
  db.store.set('shiftEvents/r1-unsupported',notSupport);
  await expectReject(run({eventId:'r1-unsupported',expectedStatus:notSupport.status,expectedRevision:2}),'not_allowed','Code Change cannot use Operation manual closure');
  const night=sample('r1-night','overtime',{shift:'night'});
  equal(operationCloseDueAt(night),Date.parse('2026-10-28T04:00:00Z'),'night exact next-day Riyadh 07');
  equal(operationCloseDueAt({...night,source:'time_balance_coverage',coverageLinkMode:'atomic_event',coverageEndAt:''}),null,'malformed linked end fails closed');
  equal(dueLifecycleTransition(day,'2026-10-30T00:00:00Z'),null,'scheduler has no new Overtime auto close');
  console.log(`EVENTS PREMIUM R1 OPERATION CLOSE: ${checks} checks PASS (synthetic Firebase transaction, not emulator)`);
}
main().catch((error)=>{console.error(error);process.exitCode=1});
