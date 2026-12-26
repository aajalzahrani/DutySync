'use strict';

const assert = require('node:assert/strict');
require('tsx/cjs');
const {eventBulkActionsForItem} = require('../app/events/eventBulkActions.ts');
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
const admin = {firestore:{FieldValue:{serverTimestamp:()=>SERVER_TIMESTAMP}}};
const functions = {https:{HttpsError:FakeHttpsError}};
let activeRole='operation';
let actorUid='operator-uid';
function trustActor(role) {
 db.store.set('employees/operator-doc',{employeeId:'101',employeeIdNormalized:'101',authUid:actorUid,role,isActive:true});
 db.store.set(`employeeAccessPrincipals/${actorUid}`,{
  uid:actorUid,employeeDocumentId:'operator-doc',employeeId:'101',employeeIdExact:'101',employeeIdNormalized:'101',
  role,isActive:true,accessApproved:true,sourceAccessRequired:true,sourceRecordEligible:true,
 });
}
trustActor(activeRole);
let runCount=0;
const originalRun=db.runTransaction.bind(db);
db.runTransaction=async (fn)=>{runCount+=1;return originalRun(fn);};
const handler=createShiftEventMutationHandler({
 functions,admin,db,
 resolveAuthenticatedEmployee:async ()=>({id:'operator-doc',callerUid:actorUid,data:{role:activeRole,employeeId:'101',fullName:'Operator'}}),
 normalizeRole:(v)=>String(v||'').trim().toLowerCase(),
 canonicalEmployeeId:(v)=>String(v||'').trim(),
});
function event(id,type='overtime',extra={}){
 return {
  id,eventType:type,employeeId:'201',employeeIdNormalized:'201',employeeName:'Synthetic',
  status:'approved_schedule_pending_update',operationalRevision:2,
  eventTypeLabel:'Event',startDate:'2026-10-20',endDate:'2026-10-20',
  affectedDates:['2026-10-20'],durationDays:1,shift:'day',area:'cc',code:'D01',
  hours:8,createdAt:'2026-10-19T00:00:00Z',updatedAt:'2026-10-19T05:00:00Z',
  ...extra
 };
}
function item(e){return {eventId:e.id,expectedRevision:e.operationalRevision,expectedStatus:e.status};}
const batch = (id,action,events) => handler({action:'bulk',batchId:id,bulkAction:action,items:events.map(item)}, {auth:{uid:actorUid}});
async function errorIs(promise,code){let caught;try{await promise;}catch(error){caught=error;}ok(caught,'error expected '+code);equal(caught.details?.mutationCode,code,'correct failure '+code);}
async function main(){
 const one=event('r2-ot-1'),two=event('r2-ot-2','time_owing',{
   status:'schedule_updated_pending_operation_closure',source:'time_balance_coverage',coverageLinkMode:'atomic_event',
   coverageEndAt:'2026-10-20T14:00:00.000Z',coverageClaimId:'claim-1',hours:4
 }),three=event('r2-not-due','overtime',{startDate:'2099-01-01',endDate:'2099-01-01',affectedDates:['2099-01-01']});
 for(const e of [one,two,three])db.store.set('shiftEvents/'+e.id,e);
 let result=await batch('test_batch_id_20261028_01','operation_close',[one,two,three]);
 equal(result.ok,true,'bulk server ACK');
 equal(result.completed,2,'two commits');equal(result.needsAttention,1,'one not-ready');
 equal(result.results.map(x=>x.ok),[true,true,false],'per-item deterministic order');
 equal(result.results[2].reason,'not_ready','safe failure reason');
 for(const e of [one,two]){
  const changed=db.store.get('shiftEvents/'+e.id);
  equal(changed.status,'operation_closed','closed '+e.id);
  equal(changed.operationalRevision,3,'one revision '+e.id);
  equal(changed.updatedAt,e.updatedAt,'no movement reprioritization '+e.id);
  equal(changed.hours,e.hours,'hours unchanged '+e.id);
  const audit=db.store.get('shiftEvents/'+e.id+'/revisions/000003');
  equal(audit.bulkRequestId,'test_batch_id_20261028_01','audit idempotency identity '+e.id);
  equal(audit.bulkActorKey,require('node:crypto').createHash('sha256').update('operator-uid').digest('hex'),'hashed actor identity '+e.id);
 }
 equal(db.store.get('shiftEvents/r2-ot-2').coverageClaimId,'claim-1','coverage reference not modified');
 equal(db.store.get('shiftEvents/r2-not-due').operationalRevision,2,'failed event untouched');
 const beforeRetry=runCount;
 result=await batch('test_batch_id_20261028_01','operation_close',[one,two,three]);
 equal(result.completed,2,'retry retains successful outcome');
 equal(result.results[0].replayed,true,'first event replay from revision');
 equal(result.results[1].replayed,true,'second event replay from revision');
 equal(db.store.get('shiftEvents/r2-ot-1').operationalRevision,3,'no repeat write or revision');
 ok(runCount>beforeRetry,'new transactions check prior audit');
 db.store.set('shiftEvents/r2-ot-1',{...db.store.get('shiftEvents/r2-ot-1'),operationalRevision:4,status:'operation_closed'});
 result=await batch('test_batch_id_20261028_01','operation_close',[one]);
 equal(result.completed,1,'historical receipt still recognized after later revision');
 equal(result.results[0].revision,3,'original committed revision reported');
 activeRole='owner';
 trustActor(activeRole);
 result=await batch('test_batch_id_20261028_01','operation_close',[one]);
 equal(result.completed,0,'role change cannot replay from prior authorization');
 equal(result.needsAttention,1,'role change denied');
 activeRole='supervisor';
 trustActor(activeRole);
 await errorIs(batch('test_batch_id_20261028_02','approve',[one]),'not_allowed');
 activeRole='operation';
 trustActor(activeRole);
 const review=event('r2-review','early_leave',{status:'pending_operation_review',startDate:'2026-10-28',endDate:'2026-10-28'});
 db.store.set('shiftEvents/r2-review',review);
 result=await batch('test_batch_id_20261028_03','approve',[review]);
 equal(result.completed,1,'approve allowed for Operation');
 equal(db.store.get('shiftEvents/r2-review').status,'approved_schedule_pending_update','approval state');
 result=await batch('test_batch_id_20261028_03','approve',[review]);
 equal(result.results[0].replayed,true,'approved replay safe');
 const rejected=event('r2-reject','late_coming',{status:'pending_operation_review'});
 db.store.set('shiftEvents/r2-reject',rejected);
 result=await batch('test_batch_id_20261028_04','reject',[rejected]);
 equal(result.completed,1,'reject operation works');
 equal(db.store.get('shiftEvents/r2-reject').status,'rejected_schedule_pending_update','rejected status');
 const dup=event('r2-dup'); db.store.set('shiftEvents/r2-dup',dup);
 const beforeMalformed=JSON.stringify(db.store.get('shiftEvents/r2-dup'));
 await errorIs(batch('test_batch_id_20261028_05','operation_close',[dup,dup]),'invalid_bulk_request');
 equal(JSON.stringify(db.store.get('shiftEvents/r2-dup')),beforeMalformed,'malformed no writes');
 await errorIs(handler({action:'bulk',batchId:'test_batch_id_20261028_06',bulkAction:'operation_close',items:Array.from({length:26},(_,i)=>({eventId:`event-${i}`,expectedStatus:'approved_schedule_pending_update',expectedRevision:1}))},{auth:{uid:actorUid}}),'invalid_bulk_request');
 // Different nonce on already committed revision cannot silently repeat the action.
 result=await batch('test_batch_id_20261028_07','operation_close',[two]);
 equal(result.completed,0,'different idempotency key not accepted as replay');
 equal(result.results[0].reason,'stale_revision','stale revision is surfaced as attention');
 // Current release policy permits only Owner/Operation bulk actions. Global
 // Event read access must not become Line Manager mutation authority.
 activeRole='line_manager';
 trustActor(activeRole);
 db.store.set('employees/employee-201',{employeeId:'201',employeeIdNormalized:'201',lineManagerId:'101',isActive:true});
 const follow=event('r2-follow','annual_leave',{status:'schedule_updated_pending_line_manager_followup'});
 db.store.set('shiftEvents/r2-follow',follow);
 equal(eventBulkActionsForItem(follow,'line_manager','101',['201']),[], 'UI offers no Line Manager bulk action under current authority');
 await errorIs(batch('test_batch_id_20261028_08','complete_follow_up',[follow]),'not_allowed');
 equal(db.store.get('shiftEvents/r2-follow').operationalRevision,2,'Line Manager bulk denial leaves follow-up unchanged');
 const attendance=event('r2-attendance','early_leave',{status:'schedule_updated_pending_line_manager_closure'});
 db.store.set('shiftEvents/r2-attendance',attendance);
 await errorIs(batch('test_batch_id_20261028_09','close_early_late',[attendance]),'not_allowed');
 equal(db.store.get('shiftEvents/r2-attendance').status,'schedule_updated_pending_line_manager_closure','Line Manager bulk denial leaves attendance unchanged');
 const mismatched=event('r2-mismatch','early_leave',{status:'schedule_updated_pending_line_manager_closure'});
 db.store.set('shiftEvents/r2-mismatch',mismatched);
 await errorIs(batch('test_batch_id_20261028_10','complete_follow_up',[mismatched]),'not_allowed');
 equal(db.store.get('shiftEvents/r2-mismatch').operationalRevision,2,'mixed flow unauthorized has no writes');
 const other=event('r2-outside','annual_leave',{employeeId:'999',employeeIdNormalized:'999',status:'schedule_updated_pending_line_manager_followup'});
 db.store.set('shiftEvents/r2-outside',other);
 await errorIs(batch('test_batch_id_20261028_11','complete_follow_up',[other]),'not_allowed');
 equal(db.store.get('shiftEvents/r2-outside').operationalRevision,2,'global read did not expand mutation authority');
 console.log(`EVENTS PREMIUM R2 BULK SERVER: ${checks} synthetic assertions PASS (not emulator)`);
}
main().catch(error=>{console.error(error);process.exitCode=1;});
