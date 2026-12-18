'use strict';

const assert = require('node:assert/strict');
const {
  createShiftEventMutationHandler,
  processDueEventLifecycle,
  periodLabelForDate,
} = require('../functions/shiftEventMutation');

let checks = 0;
function equal(actual, expected, message) {
  assert.equal(actual, expected, message);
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
  constructor(db, collectionPath, filters = [], limitCount = 0, orders = [], afterDoc = null) {
    this.db = db;
    this.collectionPath = collectionPath;
    this.filters = filters;
    this.limitCount = limitCount;
    this.orders = orders;
    this.afterDoc = afterDoc;
  }
  where(field, op, value) {
    return new FakeQuery(this.db, this.collectionPath, [...this.filters, { field, op, value }], this.limitCount, this.orders, this.afterDoc);
  }
  orderBy(field, direction = 'asc') {
    assert.equal(typeof field, 'string', 'FakeQuery supports explicit Firestore field paths');
    assert.ok(direction === 'asc' || direction === 'desc', 'Unknown fake query ordering direction');
    return new FakeQuery(this.db, this.collectionPath, this.filters, this.limitCount, [...this.orders, { field, direction }], this.afterDoc);
  }
  startAfter(snapshot) {
    assert.ok(snapshot instanceof FakeDocSnapshot, 'Cursor must be a document snapshot');
    assert.ok(snapshot.ref.path.startsWith(`${this.collectionPath}/`), 'Cursor must belong to the queried collection');
    return new FakeQuery(this.db, this.collectionPath, this.filters, this.limitCount, this.orders, snapshot);
  }
  limit(count) {
    assert.ok(Number.isInteger(count) && count > 0, 'FakeQuery limit must be a positive integer');
    return new FakeQuery(this.db, this.collectionPath, this.filters, count, this.orders, this.afterDoc);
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
    const queryField = (doc, field) => field === '__name__' ? doc.id : valueAt(doc._value, field);
    const scalarCompare = (a, b) => {
      if (a === b) return 0;
      if (a === undefined) return -1;
      if (b === undefined) return 1;
      if (typeof a !== typeof b) throw new Error('Unsupported mixed-type FakeQuery ordering');
      if (['number', 'string', 'boolean'].includes(typeof a)) return a < b ? -1 : 1;
      if (typeof a?.toMillis === 'function' && typeof b?.toMillis === 'function') {
        const av = a.toMillis(), bv = b.toMillis();
        return av === bv ? 0 : av < bv ? -1 : 1;
      }
      throw new Error('Unsupported FakeQuery order value');
    };
    const compareDocs = (a, b) => {
      for (const { field, direction } of query.orders) {
        const value = scalarCompare(queryField(a, field), queryField(b, field));
        if (value) return direction === 'desc' ? -value : value;
      }
      // Firestore uses document ID as the deterministic final tie-breaker.
      return a.id === b.id ? 0 : a.id < b.id ? -1 : 1;
    };
    const docs = [];
    for (const [path, data] of this.store.entries()) {
      if (!path.startsWith(prefix)) continue;
      if (path.split('/').length !== expectedSegments) continue;
      if (!query.filters.every((filter) => matchesFilter(data, filter))) continue;
      const doc = new FakeDocSnapshot(new FakeDocRef(this, path), data);
      if (query.orders.some(({ field }) => queryField(doc, field) === undefined)) continue;
      docs.push(doc);
    }
    docs.sort(compareDocs);
    const pastCursor = query.afterDoc ? docs.filter((doc) => compareDocs(doc, query.afterDoc) > 0) : docs;
    return new FakeQuerySnapshot(query.limitCount ? pastCursor.slice(0, query.limitCount) : pastCursor);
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
const functions = { https: { HttpsError: FakeHttpsError } };
const admin = { firestore: { FieldValue: { serverTimestamp: () => SERVER_TIMESTAMP }, FieldPath: { documentId: () => '__name__' } } };
const canonicalEmployeeId = (value) => {
  const text = String(value || '').trim();
  if (!/^\d+$/.test(text)) return text;
  return text.replace(/^0+(?=\d)/, '');
};
const actors = {
  owner: { id: 'owner-doc', data: { employeeId: '0001', fullName: 'Owner', role: 'owner', authUid:'synthetic-owner', isActive:true, staffActive:true } },
  manager: { id: 'manager-doc', data: { employeeId: '2001', fullName: 'Line Manager', role: 'line_manager', authUid:'synthetic-manager-2001', isActive:true } },
};
// Production now verifies the authenticated Manager again inside the commit.
// Model the existing verified identity faithfully; expectations below stay intact.
db.store.set('employees/owner-doc',actors.owner.data);
db.store.set('employees/manager-doc',actors.manager.data);
const trustPrincipal=(uid,docId,employeeId,role)=>({
  uid,employeeDocumentId:docId,employeeId,employeeIdExact:employeeId,
  employeeIdNormalized:employeeId,role,isActive:true,accessApproved:true,
  sourceAccessRequired:true,sourceRecordEligible:true,
});
db.store.set('employeeAccessPrincipals/synthetic-owner',trustPrincipal('synthetic-owner','owner-doc','1','owner'));
db.store.set('employeeAccessPrincipals/synthetic-manager-2001',trustPrincipal('synthetic-manager-2001','manager-doc','2001','line_manager'));
let activeActor = actors.owner;
const serverHandler = createShiftEventMutationHandler({
  functions,
  admin,
  db,
  resolveAuthenticatedEmployee: async () => activeActor,
  normalizeRole: (value) => String(value || '').trim().toLowerCase(),
  canonicalEmployeeId,
});
const handler=(payload,context)=>serverHandler(payload,{...context,auth:{uid:activeActor.data.authUid || 'synthetic-owner'}});

function seedBaseRoster(employeeId, code, area = 'cc', date = '2026-08-17', shift = 'night') {
  const normalized = canonicalEmployeeId(employeeId);
  db.store.set(`employeeRosters/${area}_${normalized}_${date}`, {
    employeeId,
    employeeIdNormalized: normalized,
    rosterType: area,
    importedAt: { toMillis: () => Date.parse('2026-08-16T12:00:00Z') },
    shifts: {
      [date]: { code, rosterType: area, year: Number(date.slice(0, 4)), period: 6 },
    },
  });
  const coveragePath = `rosterDailyCoverage/${date}_${area}`;
  const current = db.store.get(coveragePath) || { date, rosterType: area, onDutyStaffDay: [], onDutyStaffNight: [], coverageStaff: [] };
  const member = {
    employeeId,
    employeeIdNormalized: normalized,
    employeeName: `Employee ${employeeId}`,
    rosterType: area,
    sourceRosterType: area,
    area,
    category: area,
    shift,
    shiftCode: code,
    date,
  };
  const primaryField = shift === 'night' ? 'onDutyStaffNight' : 'onDutyStaffDay';
  current[primaryField] = [...(current[primaryField] || []), member];
  current.coverageStaff = [...(current.coverageStaff || []), member];
  db.store.set(coveragePath, current);
}

function eventPayload(employeeId, eventType, extras = {}) {
  return {
    employeeId,
    employeeName: `Employee ${employeeId}`,
    eventType,
    eventTypeLabel: eventType,
    startDate: '2026-08-17',
    endDate: '2026-08-17',
    affectedDates: ['2026-08-17'],
    durationDays: 1,
    shift: 'night',
    area: 'cc',
    reason: '',
    notes: '',
    ...extras,
  };
}

async function main() {
  // These checks exercise the fake query independently of the lifecycle tests.
  // In particular, an Event whose ID sorts first must not leap ahead of an
  // earlier lifecycleDueAt, and startAfter must cross an equal-time page boundary.
  const queryFixture = new FakeFirestore();
  for (const [id, dueAt] of [
    ['z-tied', '2026-09-02T00:00:00.000Z'],
    ['a-tied', '2026-09-02T00:00:00.000Z'],
    ['a-later', '2026-09-03T00:00:00.000Z'],
    ['z-earliest', '2026-09-01T00:00:00.000Z'],
  ]) queryFixture.store.set(`shiftEvents/${id}`, { lifecycleDueAt: dueAt });
  queryFixture.store.set('shiftEvents/missing-due', { status: 'pending' });
  const q = queryFixture.collection('shiftEvents')
    .where('lifecycleDueAt', '<=', '2026-09-30T00:00:00.000Z')
    .orderBy('lifecycleDueAt', 'asc')
    .orderBy(admin.firestore.FieldPath.documentId(), 'asc')
    .limit(2);
  const q1 = await q.get();
  assert.deepEqual(q1.docs.map((d) => d.id), ['z-earliest', 'a-tied']); checks += 1;
  const q2 = await q.startAfter(q1.docs[q1.docs.length - 1]).get();
  assert.deepEqual(q2.docs.map((d) => d.id), ['z-tied', 'a-later']); checks += 1;
  const q3 = await q.startAfter(q2.docs[q2.docs.length - 1]).get();
  equal(q3.empty, true, 'Cursor pagination ends without duplicate pages');
  const desc = await queryFixture.collection('shiftEvents')
    .orderBy('lifecycleDueAt', 'desc').orderBy('__name__', 'desc').limit(2).get();
  assert.deepEqual(desc.docs.map((d) => d.id), ['a-later', 'z-tied']); checks += 1;

  // 205 sealed historical Events must not starve the one legitimate modern B
  // transition. Uses the *real* lifecycle function against the ordered fake DB.
  const pagedDb = new FakeFirestore();
  for (let i = 0; i < 205; i += 1) {
    const id = `sealed-${String(i).padStart(4, '0')}`;
    pagedDb.store.set(`shiftEvents/${id}`, {
      eventType: 'sick_leave', status: 'line_manager_approved',
      lifecycleDueAt: '2026-09-01T00:00:00.000Z', operationalRevision: 1,
    });
    pagedDb.store.set(`shiftEventAdministrativeClosures/${id}`, { sealed: true });
  }
  pagedDb.store.set('shiftEvents/current-followup', {
    id: 'current-followup', ...eventPayload('00991', 'sick_leave', {
      shift: 'day', startDate: '2026-09-28', endDate: '2026-09-28',
      affectedDates: ['2026-09-28'],
    }),
    status: 'line_manager_approved', scheduleImpactStatus: 'active',
    lifecycleDueAt: '2026-09-29T07:00:00.000Z', lifecycleStage: 'follow_up_scheduled',
    lifecycleAutomationVersion: 'events_wave2_v1', operationalRevision: 4,
  });
  const pagedTransitions = await processDueEventLifecycle({
    admin, db: pagedDb, now: new Date('2026-09-30T00:00:00.000Z'), limit: 1,
  });
  assert.deepEqual(pagedTransitions.map((x) => [x.eventId, x.kind]), [['current-followup', 'follow_up_due']]); checks += 1;
  equal(pagedDb.store.get('shiftEvents/sealed-0000').operationalRevision, 1,
    'Sealed historical Events remain untouched while the query advances pages');
  equal(pagedDb.store.get('shiftEvents/current-followup').operationalRevision, 5,
    'Eligible modern Event still receives its one real lifecycle revision');
  ok(![...pagedDb.store.keys()].some((p) => p.startsWith('notifications/')),
    'No notification documents are manufactured by the lifecycle fixture');

  // Base-roster truth used by the callable must match the client eligibility/availability contract.
  // Isolated fixture: fully seeded daily authority for every date exercised.
  // Production remains fail-closed when any area lacks its roster snapshot.
  for (let day = Date.parse('2026-08-17T00:00:00Z'); day <= Date.parse('2026-09-30T00:00:00Z'); day += 86400000) {
    const date = new Date(day).toISOString().slice(0,10);
    for (const rosterType of ['admin','cc','gc','ambulatory']) {
      const key = `rosterDailyCoverage/${date}_${rosterType}`;
      if (!db.store.has(key)) db.store.set(key, {date,rosterType,onDutyStaffDay:[],onDutyStaffNight:[],coverageStaff:[]});
    }
  }
  seedBaseRoster('00123', 'N12');
  seedBaseRoster('00456', 'N22');
  seedBaseRoster('00789', 'N30');
  seedBaseRoster('000999', 'N10');
  seedBaseRoster('00561', 'N26');
  seedBaseRoster('00600', 'N35');
  seedBaseRoster('00601', 'N34');
  seedBaseRoster('00602', 'N36');
  seedBaseRoster('00603', 'N37');
  seedBaseRoster('00604', 'N38');
  seedBaseRoster('00605', 'N39');
  seedBaseRoster('00580', 'D17', 'cc', '2026-09-10', 'day');
  seedBaseRoster('00581', 'D18', 'cc', '2026-09-10', 'day');
  db.store.get('rosterDailyCoverage/2026-09-10_cc').orienteeStaff = [{
    employeeId:'00590', employeeIdNormalized:'590',employeeName:'Orientee Test',
    sourceRosterType:'cc',rosterType:'cc',orienteeCode:'O17',shiftCode:'O17',
    sourceShift:'day',targetShift:'day', date:'2026-09-10',
  }];

  equal(periodLabelForDate('2026-08-17'), 'Period 6 2026', 'server booking-period resolver matches the current roster period contract');

  const coverageStartMs = Date.parse('2026-08-17T16:00:00.000Z');
  const coverageEndMs = Date.parse('2026-08-18T04:00:00.000Z');
  const coverageTimestamp = (ms) => ({ toMillis: () => ms, toDate: () => new Date(ms), seconds: Math.floor(ms / 1000) });
  db.store.set('coverageOpportunities/coverage-opp-atomic', {
    status: 'filled',
    date: '2026-08-17',
    employeesNeeded: 1,
  });
  db.store.set('coverageClaims/coverage-claim-atomic', {
    opportunityId: 'coverage-opp-atomic',
    employeeDocumentId: 'employee-562',
    employeeId: '00562',
    employeeIdNormalized: '562',
    employeeName: 'Employee 00562',
    startAt: coverageTimestamp(coverageStartMs),
    endAt: coverageTimestamp(coverageEndMs),
    minutes: 720,
    settlement: 'time_balance',
    coverageType: 'shift',
    status: 'approved',
    scheduleStatus: 'pending_event',
    decidedAt: coverageTimestamp(Date.parse('2026-08-17T14:00:00.000Z')),
    decidedByEmployeeId: '0001',
    decidedByName: 'Owner',
  });

  const linkedCoverageEvent = await handler({
    action: 'create',
    event: eventPayload('00562', 'time_owing', {
      source: 'time_balance_coverage',
      coverageClaimId: 'coverage-claim-atomic',
      coverageOpportunityId: 'coverage-opp-atomic',
      coverageStartAt: new Date(coverageStartMs).toISOString(),
      coverageEndAt: new Date(coverageEndMs).toISOString(),
      timeBalanceCoverageType: 'shift',
      code: 'N28',
      hours: 12,
      reason: 'Open Coverage · Shift',
    }),
  }, {});
  equal(linkedCoverageEvent.event.status, 'schedule_updated_pending_operation_closure', 'approved coverage Event skips duplicate Operation review after atomic schedule link');
  equal(linkedCoverageEvent.event.requiresOperationApproval, false, 'linked coverage Event does not request a second Operation approval');
  equal(linkedCoverageEvent.event.approvalSource, 'coverage_claim', 'linked Event records the approved Coverage Claim as its approval source');
  equal(linkedCoverageEvent.event.coverageLinkMode, 'atomic_event', 'linked Event records atomic coverage linkage');
  equal(linkedCoverageEvent.event.coverageClaimId, 'coverage-claim-atomic', 'linked Event preserves canonical Coverage Claim identity');
  equal(linkedCoverageEvent.event.coverageOpportunityId, 'coverage-opp-atomic', 'linked Event preserves canonical Coverage opportunity identity');
  equal(linkedCoverageEvent.event.scheduleLinkedByName, 'DutySync', 'automatic schedule linkage is explicitly attributed to DutySync');
  ok(typeof linkedCoverageEvent.event.scheduleLinkedAt === 'string' && linkedCoverageEvent.event.scheduleLinkedAt.includes('T'), 'linked Event exposes a persisted schedule-linked timestamp');
  const linkedClaimAfterCreate = db.store.get('coverageClaims/coverage-claim-atomic');
  equal(linkedClaimAfterCreate?.status, 'confirmed', 'Event creation confirms the approved Coverage Claim in the same transaction');
  equal(linkedClaimAfterCreate?.scheduleStatus, 'confirmed_event', 'Coverage Claim records Event-backed schedule confirmation');
  equal(linkedClaimAfterCreate?.linkedEventId, linkedCoverageEvent.eventId, 'Coverage Claim links to the created Event atomically');
  equal(linkedClaimAfterCreate?.linkedEventRevision, 1, 'Coverage Claim starts linked at Event revision 1');
  equal(linkedClaimAfterCreate?.scheduleConfirmationSource, 'shift_event', 'Coverage Claim makes the schedule-confirmation source visible');

  const amendedLinkedCoverageEvent = await handler({
    action: 'amend',
    eventId: linkedCoverageEvent.eventId,
    expectedRevision: linkedCoverageEvent.event.operationalRevision,
    event: eventPayload('00562', 'time_owing', {
      source: 'time_balance_coverage',
      coverageClaimId: 'coverage-claim-atomic',
      coverageOpportunityId: 'coverage-opp-atomic',
      code: 'N29',
      hours: 12,
      reason: 'Open Coverage · Shift · assignment corrected',
    }),
  }, {});
  equal(amendedLinkedCoverageEvent.event.operationalRevision, 2, 'linked coverage Event amendment keeps normal Event revision semantics');
  equal(db.store.get('coverageClaims/coverage-claim-atomic')?.linkedEventRevision, 2, 'Coverage Claim follows linked Event revision after amendment');

  let mismatchedCoverageAmend = null;
  try {
    await handler({
      action: 'amend',
      eventId: linkedCoverageEvent.eventId,
      expectedRevision: amendedLinkedCoverageEvent.event.operationalRevision,
      event: eventPayload('00562', 'time_owing', {
        source: 'time_balance_coverage',
        coverageClaimId: 'coverage-claim-atomic',
        coverageOpportunityId: 'coverage-opp-atomic',
        code: 'N29',
        hours: 6,
      }),
    }, {});
  } catch (error) {
    mismatchedCoverageAmend = error;
  }
  equal(mismatchedCoverageAmend?.details?.mutationCode, 'coverage_link_conflict', 'linked coverage amendment rejects hours that no longer match the approved Claim');
  equal(db.store.get(`shiftEvents/${linkedCoverageEvent.eventId}`)?.operationalRevision, 2, 'failed linked coverage amendment leaves Event revision unchanged atomically');
  equal(db.store.get('coverageClaims/coverage-claim-atomic')?.linkedEventRevision, 2, 'failed linked coverage amendment leaves Claim linkage unchanged atomically');

  const cancelledLinkedCoverageEvent = await handler({
    action: 'decision',
    eventId: linkedCoverageEvent.eventId,
    expectedStatus: amendedLinkedCoverageEvent.event.status,
    expectedRevision: amendedLinkedCoverageEvent.event.operationalRevision,
    decision: 'cancel',
  }, {});
  equal(cancelledLinkedCoverageEvent.event.status, 'cancelled', 'linked coverage Event can be explicitly cancelled through the normal Event decision boundary');
  const linkedClaimAfterCancel = db.store.get('coverageClaims/coverage-claim-atomic');
  equal(linkedClaimAfterCancel?.status, 'approved', 'cancelling linked Event restores the Coverage Claim to approved');
  equal(linkedClaimAfterCancel?.scheduleStatus, 'pending_event', 'cancelling linked Event makes schedule placement required again');
  equal(linkedClaimAfterCancel?.linkedEventId, '', 'cancelling linked Event clears active Claim linkage');
  ok(!!linkedClaimAfterCancel?.scheduleUnlinkedAt, 'cancelling linked Event records an explicit unlink timestamp');

  const relinkedCoverageEvent = await handler({
    action: 'create',
    event: eventPayload('00562', 'time_owing', {
      source: 'time_balance_coverage',
      coverageClaimId: 'coverage-claim-atomic',
      coverageOpportunityId: 'coverage-opp-atomic',
      code: 'N31',
      hours: 12,
    }),
  }, {});
  equal(db.store.get('coverageClaims/coverage-claim-atomic')?.linkedEventId, relinkedCoverageEvent.eventId, 'Coverage Claim can be safely relinked after explicit Event cancellation');

  let duplicateCoverageLink = null;
  try {
    await handler({
      action: 'create',
      event: eventPayload('00562', 'time_owing', {
        source: 'time_balance_coverage',
        coverageClaimId: 'coverage-claim-atomic',
        coverageOpportunityId: 'coverage-opp-atomic',
        code: 'N32',
        hours: 12,
      }),
    }, {});
  } catch (error) {
    duplicateCoverageLink = error;
  }
  equal(duplicateCoverageLink?.details?.mutationCode, 'coverage_link_conflict', 'an approved Coverage Claim cannot silently create a second linked Event');

  db.store.set('coverageClaims/coverage-claim-atomic', {
    ...db.store.get('coverageClaims/coverage-claim-atomic'),
    status: 'completed',
  });
  let completedCoverageCancel = null;
  try {
    await handler({
      action: 'decision',
      eventId: relinkedCoverageEvent.eventId,
      expectedStatus: relinkedCoverageEvent.event.status,
      expectedRevision: relinkedCoverageEvent.event.operationalRevision,
      decision: 'cancel',
    }, {});
  } catch (error) {
    completedCoverageCancel = error;
  }
  equal(completedCoverageCancel?.details?.mutationCode, 'coverage_link_conflict', 'completed linked Coverage cannot be silently invalidated by Event cancellation');
  equal(db.store.get(`shiftEvents/${relinkedCoverageEvent.eventId}`)?.status, relinkedCoverageEvent.event.status, 'blocked completed-coverage cancellation leaves the linked Event unchanged');

  const moveA = await handler({
    action: 'create',
    event: eventPayload('00123', 'code_change', { originalShiftCode: 'N12', newShiftCode: 'N18' }),
  }, {});
  equal(moveA.ok, true, 'Code Change create succeeds');
  equal(moveA.event.employeeIdNormalized, '123', 'server canonicalizes employee ID');
  equal(moveA.event.status, 'approved_schedule_pending_update', 'Code Change is direct apply');
  equal(moveA.event.operationalRevision, 1, 'create starts at revision 1');
  ok(typeof moveA.event.createdAt === 'string' && moveA.event.createdAt.includes('T'), 'callable response returns persisted timestamp value');
  equal(db.store.get('shiftEventOperationalLocks/employee__123__2026-08-17__night')?.reservedCode, 'N18', 'employee lock reserves N18');
  equal(db.store.get('shiftEventOperationalLocks/code__cc__N18__2026-08-17__night')?.employeeIdNormalized, '123', 'code lock reserves N18 for employee A');
  ok(db.store.has(`shiftEvents/${moveA.eventId}/revisions/000001`), 'create writes revision 1 history');

  const leaveA = await handler({
    action: 'create',
    event: eventPayload('000123', 'sick_leave'),
  }, {});
  equal(leaveA.ok, true, 'Leave may overlay an existing Code Change');
  const lockAfterLeave = db.store.get('shiftEventOperationalLocks/employee__123__2026-08-17__night');
  equal(lockAfterLeave.underlyingReservedCode, 'N18', 'Leave preserves N18 as underlying assignment');
  equal(lockAfterLeave.reservedCode, '', 'Leave releases N18 from effective occupancy');
  equal(db.store.has('shiftEventOperationalLocks/code__cc__N18__2026-08-17__night'), false, 'Leave deletes the N18 code lock');

  const moveB = await handler({
    action: 'create',
    event: eventPayload('00456', 'code_change', { originalShiftCode: 'N22', newShiftCode: 'N18' }),
  }, {});
  equal(moveB.ok, true, 'another employee can take a code released by Leave');
  equal(db.store.get('shiftEventOperationalLocks/code__cc__N18__2026-08-17__night')?.employeeIdNormalized, '456', 'N18 is now reserved by employee B');

  let restoreConflict = null;
  try {
    await handler({
      action: 'decision',
      eventId: leaveA.eventId,
      expectedStatus: leaveA.event.status,
      expectedRevision: leaveA.event.operationalRevision,
      decision: 'cancel',
    }, {});
  } catch (error) {
    restoreConflict = error;
  }
  ok(restoreConflict instanceof FakeHttpsError, 'Leave cancellation fails through the callable contract when restoration conflicts');
  equal(restoreConflict?.code, 'failed-precondition', 'restoration conflict maps to failed-precondition');
  equal(restoreConflict?.details?.mutationCode, 'code_slot_conflict', 'restoration reports the exact code-slot conflict');
  equal(db.store.get(`shiftEvents/${leaveA.eventId}`)?.status, leaveA.event.status, 'failed cancellation leaves Event unchanged atomically');

  const amendedB = await handler({
    action: 'amend',
    eventId: moveB.eventId,
    expectedRevision: moveB.event.operationalRevision,
    event: eventPayload('000456', 'code_change', {
      originalShiftCode: 'N22',
      newShiftCode: 'NS',
      reason: 'Acting supervisor assignment',
      // Malicious/server-owned fields must be ignored by the whitelist.
      status: 'cancelled',
      operationalRevision: 999,
      createdBy: 'spoofed',
    }),
  }, {});
  equal(amendedB.event.operationalRevision, 2, 'Amend increments revision server-side');
  equal(amendedB.event.amendmentCount, 1, 'Amend increments amendment count');
  equal(amendedB.event.status, 'approved_schedule_pending_update', 'Amend cannot spoof status');
  equal(amendedB.event.createdBy, '0001', 'Amend cannot spoof createdBy');
  equal(amendedB.event.newShiftCode, 'NS', 'Amend applies the new Supervisor code');
  equal(db.store.has('shiftEventOperationalLocks/code__cc__N18__2026-08-17__night'), false, 'Amend releases the previous N18 lock');
  equal(db.store.get('shiftEventOperationalLocks/code__cc__NS__2026-08-17__night')?.employeeIdNormalized, '456', 'Amend reserves CC Supervisor NS');
  ok(db.store.has(`shiftEvents/${moveB.eventId}/revisions/000002`), 'Amend writes revision 2 history');

  const secondMoveB = await handler({
    action: 'create',
    event: eventPayload('456', 'code_change', { originalShiftCode: 'NS', newShiftCode: 'N25' }),
  }, {});
  equal(secondMoveB.ok, true, 'a second Code Change is allowed for the same employee and operational shift');
  equal(secondMoveB.event.originalShiftCode, 'NS', 'second Code Change is chained from the current effective assignment');
  equal(secondMoveB.event.codeChangeSequence, 2, 'second Code Change receives the next authoritative movement sequence');
  equal(db.store.has('shiftEventOperationalLocks/code__cc__NS__2026-08-17__night'), false, 'second Code Change releases the prior Supervisor code lock');
  equal(db.store.get('shiftEventOperationalLocks/code__cc__N25__2026-08-17__night')?.employeeIdNormalized, '456', 'second Code Change reserves its final target');

  let staleSource = null;
  try {
    await handler({
      action: 'create',
      event: eventPayload('456', 'code_change', { originalShiftCode: 'NS', newShiftCode: 'N24' }),
    }, {});
  } catch (error) {
    staleSource = error;
  }
  equal(staleSource?.details?.mutationCode, 'code_change_source_changed', 'stale Code Change source is rejected instead of silently forking movement history');
  equal(staleSource?.code, 'failed-precondition', 'stale Code Change source maps to failed-precondition');

  const earlierReasonOnlyAmend = await handler({
    action: 'amend',
    eventId: moveB.eventId,
    expectedRevision: amendedB.event.operationalRevision,
    event: eventPayload('456', 'code_change', {
      originalShiftCode: amendedB.event.originalShiftCode,
      newShiftCode: amendedB.event.newShiftCode,
      reason: 'Documentation correction only',
    }),
  }, {});
  equal(earlierReasonOnlyAmend.event.originalShiftCode, 'N22', 'reason-only amendment of an earlier Code Change preserves its historical source');
  equal(earlierReasonOnlyAmend.event.newShiftCode, 'NS', 'reason-only amendment of an earlier Code Change preserves its movement target');
  equal(earlierReasonOnlyAmend.event.codeChangeSequence, 1, 'reason-only amendment preserves the earlier movement sequence');

  let historicalMoveAmend = null;
  try {
    await handler({
      action: 'amend',
      eventId: moveB.eventId,
      expectedRevision: earlierReasonOnlyAmend.event.operationalRevision,
      event: eventPayload('456', 'code_change', { originalShiftCode: 'N22', newShiftCode: 'N19' }),
    }, {});
  } catch (error) {
    historicalMoveAmend = error;
  }
  equal(historicalMoveAmend?.details?.mutationCode, 'code_change_history_locked', 'an earlier Code Change cannot be structurally amended after a later movement exists');

  const latestMoveChangedToLeave = await handler({
    action: 'amend',
    eventId: secondMoveB.eventId,
    expectedRevision: secondMoveB.event.operationalRevision,
    event: eventPayload('456', 'sick_leave', { reason: 'Converted after review' }),
  }, {});
  equal(latestMoveChangedToLeave.event.eventType, 'sick_leave', 'Event Type can be changed during Amend');
  equal(latestMoveChangedToLeave.event.eventTypeLabel, 'Sick Leave', 'server recalculates the canonical Event Type label');
  equal(latestMoveChangedToLeave.event.status, 'pending_operation_review', 'changing from Code Change to a reviewable type restarts workflow');
  equal(latestMoveChangedToLeave.event.codeChangeSequence, 0, 'changing away from Code Change clears movement sequence metadata');
  equal(latestMoveChangedToLeave.event.newShiftCode, '', 'changing away from Code Change clears stale movement target metadata');
  equal(db.store.get('shiftEventOperationalLocks/employee__456__2026-08-17__night')?.underlyingReservedCode, 'NS', 'converted Leave preserves the preceding Code Change as its underlying assignment');
  equal(db.store.get('shiftEventOperationalLocks/employee__456__2026-08-17__night')?.reservedCode, '', 'converted Leave releases effective occupancy');

  const leaveC = await handler({ action: 'create', event: eventPayload('00789', 'annual_leave') }, {});
  ok(leaveC.ok, 'Annual Leave create succeeds');
  let blockedMove = null;
  try {
    await handler({
      action: 'create',
      event: eventPayload('789', 'code_change', { originalShiftCode: 'N30', newShiftCode: 'N31' }),
    }, {});
  } catch (error) {
    blockedMove = error;
  }
  equal(blockedMove?.details?.mutationCode, 'employee_unavailable', 'Code Change cannot be created over an active Leave');

  // Legacy Code Change without employeeIdNormalized or sequence still participates in the movement chain.
  db.store.set('shiftEvents/legacy-leading-zero', {
    ...eventPayload('000999', 'code_change', { originalShiftCode: 'N10', newShiftCode: 'N11' }),
    status: 'approved_schedule_pending_update',
    scheduleImpactStatus: 'active',
    affectedDates: ['2026-08-17'],
    operationalRevision: 1,
  });
  const legacyChainedMove = await handler({
    action: 'create',
    event: eventPayload('999', 'code_change', { originalShiftCode: 'N11', newShiftCode: 'N13' }),
  }, {});
  equal(legacyChainedMove.event.employeeIdNormalized, '999', 'legacy leading-zero Code Change is canonicalized before sequencing');
  equal(legacyChainedMove.event.originalShiftCode, 'N11', 'new movement starts from the legacy movement target');
  equal(legacyChainedMove.event.codeChangeSequence, 2, 'legacy movement without an explicit sequence is followed by sequence 2');

  const legacyLeave = await handler({ action: 'create', event: eventPayload('000999', 'sick_leave') }, {});
  ok(legacyLeave.ok, 'normal Event may overlay a Code Change history for the same employee');
  let legacyDuplicate = null;
  try {
    await handler({ action: 'create', event: eventPayload('999', 'sick_leave') }, {});
  } catch (error) {
    legacyDuplicate = error;
  }
  equal(legacyDuplicate?.details?.mutationCode, 'duplicate_event', 'same normal Event type is still unique for canonical employee + operational date + shift');

  // Line Manager scope must mirror the app: raw stored references for queries, canonical comparison only at the boundary.
  db.store.set('employees/direct-lm', { employeeId: '00123', isActive: true, lineManagerId: 'LM01' });
  db.store.set('employees/second-level', { employeeId: '000777', isActive: true, lineManagerId: '00123' });
  const managerFixture={id:'lm-doc',data:{employeeId:'LM01',fullName:'Line Manager',role:'line_manager',isActive:true,authUid:'synthetic-lm01'}};
  db.store.set('employees/lm-doc',managerFixture.data);
  db.store.set('employeeAccessPrincipals/synthetic-lm01',trustPrincipal('synthetic-lm01','lm-doc','LM01','line_manager'));
  const lineManagerServerHandler = createShiftEventMutationHandler({
    functions,
    admin,
    db,
    resolveAuthenticatedEmployee: async () => managerFixture,
    normalizeRole: (value) => String(value || '').trim().toLowerCase(),
    canonicalEmployeeId,
  });
  const lineManagerHandler=(payload,context)=>lineManagerServerHandler(payload,{...context,auth:{uid:managerFixture.data.authUid}});
  const managedCreate = await lineManagerHandler({
    action: 'create',
    event: { ...eventPayload('000777', 'sick_leave'), startDate: '2026-08-18', endDate: '2026-08-18', affectedDates: ['2026-08-18'] },
  }, {});
  ok(managedCreate.ok, 'Line Manager can create for a second-level managed employee using the current raw-reference scope semantics');
  const globalCreate = await lineManagerHandler({
    action: 'create',
    event: { ...eventPayload('00888', 'sick_leave'), startDate: '2026-08-18', endDate: '2026-08-18', affectedDates: ['2026-08-18'] },
  }, {});
  ok(globalCreate.ok, 'Line Manager can create for any employee without widening review or decision scope');

  db.store.set('shiftEvents/lm-managed-decision', {
    ...eventPayload('000777', 'annual_leave'),
    startDate: '2026-08-19',
    endDate: '2026-08-19',
    affectedDates: ['2026-08-19'],
    status: 'pending_line_manager_approval',
    scheduleImpactStatus: 'active',
    employeeIdNormalized: '777',
    operationalRevision: 1,
  });
  let managedManagerDecisionDenied=null;
  try { await lineManagerHandler({
    action:'decision',eventId:'lm-managed-decision',
    expectedStatus:'pending_line_manager_approval',expectedRevision:1,decision:'approve',
  },{}); } catch(error){managedManagerDecisionDenied=error;}
  equal(managedManagerDecisionDenied?.details?.mutationCode,'not_allowed','Line Manager cannot approve even own managed Event');
  equal(db.store.get('shiftEvents/lm-managed-decision')?.status,'pending_line_manager_approval','denied Line Manager decision produces no Event writes');
  const managedDecision=await handler({
    action:'decision',eventId:'lm-managed-decision',
    expectedStatus:'pending_line_manager_approval',expectedRevision:1,decision:'approve',
  },{});
  equal(managedDecision.event.status,'line_manager_approved','Owner alone may approve the pending Line Manager phase');

  db.store.set('shiftEvents/lm-outside-decision', {
    ...eventPayload('00888', 'annual_leave'),
    startDate: '2026-08-20',
    endDate: '2026-08-20',
    affectedDates: ['2026-08-20'],
    status: 'pending_line_manager_approval',
    scheduleImpactStatus: 'active',
    employeeIdNormalized: '888',
    operationalRevision: 1,
  });
  let outsideDecision = null;
  try {
    await lineManagerHandler({
      action: 'decision',
      eventId: 'lm-outside-decision',
      expectedStatus: 'pending_line_manager_approval',
      expectedRevision: 1,
      decision: 'approve',
    }, {});
  } catch (error) {
    outsideDecision = error;
  }
  equal(outsideDecision?.details?.mutationCode, 'not_allowed', 'Line Manager cannot decide any Event through the callable');
  equal(db.store.get('shiftEvents/lm-outside-decision')?.status, 'pending_line_manager_approval', 'failed out-of-scope decision leaves the Event unchanged');

  const reviewable = await handler({
    action: 'create',
    event: { ...eventPayload('00570', 'sick_leave'), startDate: '2026-08-23', endDate: '2026-08-23', affectedDates: ['2026-08-23'] },
  }, {});
  const approvedReviewable = await handler({
    action: 'decision',
    eventId: reviewable.eventId,
    expectedStatus: reviewable.event.status,
    expectedRevision: reviewable.event.operationalRevision,
    decision: 'approve',
  }, {});
  equal(approvedReviewable.event.status, 'approved_schedule_pending_update', 'Owner approval fixture reaches approved state before Event Type change');
  ok(!!approvedReviewable.event.approvedBy, 'approved fixture records decision metadata');

  const changedReviewable = await handler({
    action: 'amend',
    eventId: reviewable.eventId,
    expectedRevision: approvedReviewable.event.operationalRevision,
    event: { ...eventPayload('00570', 'emergency_leave'), startDate: '2026-08-23', endDate: '2026-08-23', affectedDates: ['2026-08-23'] },
  }, {});
  equal(changedReviewable.event.eventType, 'emergency_leave', 'approved Event can be corrected to another recognized Event Type');
  equal(changedReviewable.event.status, 'pending_operation_review', 'Event Type correction never inherits the prior type approval');
  equal(changedReviewable.event.approvedBy, '', 'Event Type correction clears prior approval actor metadata');
  equal(changedReviewable.event.approvedAt, null, 'Event Type correction clears prior approval timestamp');
  equal(changedReviewable.event.requiresHrEntry, true, 'Event Type correction recalculates HR follow-up metadata');
  equal(changedReviewable.event.closurePath, 'line_manager_rms_mawared_followup', 'Event Type correction recalculates closure path');
  const revisionAfterTypeChange = db.store.get(`shiftEvents/${reviewable.eventId}/revisions/000003`);
  equal(revisionAfterTypeChange?.before?.eventType, 'sick_leave', 'revision history preserves the previous Event Type');
  equal(revisionAfterTypeChange?.after?.eventType, 'emergency_leave', 'revision history records the corrected Event Type');

  db.store.set('shiftEvents/type-change-duplicate-fixture', {
    ...eventPayload('00570', 'annual_leave'),
    startDate: '2026-08-23',
    endDate: '2026-08-23',
    affectedDates: ['2026-08-23'],
    employeeIdNormalized: '570',
    status: 'pending_operation_review',
    scheduleImpactStatus: 'active',
    operationalRevision: 1,
  });
  let duplicateTypeAmend = null;
  try {
    await handler({
      action: 'amend',
      eventId: reviewable.eventId,
      expectedRevision: changedReviewable.event.operationalRevision,
      event: { ...eventPayload('00570', 'annual_leave'), startDate: '2026-08-23', endDate: '2026-08-23', affectedDates: ['2026-08-23'] },
    }, {});
  } catch (error) {
    duplicateTypeAmend = error;
  }
  equal(duplicateTypeAmend?.details?.mutationCode, 'duplicate_event', 'changing Event Type is rejected when that same active type already exists for the employee operational slot');

  let unknownType = null;
  try {
    await handler({ action: 'create', event: eventPayload('555', 'invented_event_type') }, {});
  } catch (error) {
    unknownType = error;
  }
  equal(unknownType?.details?.mutationCode, 'invalid_event_type', 'server rejects unknown Event types even if a client bypasses UI validation');

  db.store.set('shiftEvents/cancelled-amend-fixture', {
    ...eventPayload('556', 'code_change', { originalShiftCode: 'N20', newShiftCode: 'N21' }),
    status: 'cancelled',
    scheduleImpactStatus: 'active',
    employeeIdNormalized: '556',
    operationalRevision: 3,
  });
  let cancelledAmend = null;
  try {
    await handler({
      action: 'amend',
      eventId: 'cancelled-amend-fixture',
      expectedRevision: 3,
      event: eventPayload('556', 'code_change', { originalShiftCode: 'N20', newShiftCode: 'N22' }),
    }, {});
  } catch (error) {
    cancelledAmend = error;
  }
  equal(cancelledAmend?.details?.mutationCode, 'not_allowed', 'server rejects Amend for cancelled/rejected Events even if UI is bypassed');

  let supportSupervisor = null;
  try {
    await handler({
      action: 'create',
      event: eventPayload('557', 'overtime', { code: 'NS', hours: 4 }),
    }, {});
  } catch (error) {
    supportSupervisor = error;
  }
  equal(supportSupervisor?.details?.mutationCode, 'target_code_invalid', 'Supervisor targets cannot leak into Overtime/Time Owing server mutations');

  let ambiguousTarget = null;
  try {
    await handler({
      action: 'create',
      event: eventPayload('558', 'code_change', { area: '', originalShiftCode: 'N5', newShiftCode: 'N6' }),
    }, {});
  } catch (error) {
    ambiguousTarget = error;
  }
  equal(ambiguousTarget?.details?.mutationCode, 'target_code_invalid', 'ambiguous numeric codes require an operational group and cannot bypass code locks');

  // Base roster occupancy is now part of the authoritative transaction, not just a client-side picker check.
  let baseOccupied = null;
  try {
    await handler({
      action: 'create',
      event: eventPayload('00601', 'code_change', { originalShiftCode: 'N34', newShiftCode: 'N35' }),
    }, {});
  } catch (error) {
    baseOccupied = error;
  }
  equal(baseOccupied?.details?.mutationCode, 'code_slot_conflict', 'server rejects a target occupied in rosterDailyCoverage');
  equal(baseOccupied?.details?.source, 'rosterDailyCoverage', 'base-roster conflict identifies its authoritative source');

  // Excluded roster rows are not on-duty occupants. The client picker already
  // excludes these rows; server must use the exact same occupancy rule.
  const excludedCoverage = db.store.get('rosterDailyCoverage/2026-08-17_cc');
  for (const field of ['onDutyStaffNight', 'coverageStaff']) {
    for (const member of excludedCoverage[field] || []) {
      if (member.employeeIdNormalized === '605') member.isExcluded = true;
    }
  }
  const excludedFreeTarget = await handler({
    action: 'create',
    event: eventPayload('00604', 'code_change', { originalShiftCode: 'N38', newShiftCode: 'N39' }),
  }, {});
  equal(excludedFreeTarget.event.newShiftCode, 'N39',
    'isExcluded base roster members do not falsely block a free code in the server transaction');

  // A staff Event for a trainer with an orientee MUST first preview the
  // authoritative affected training days, then atomically commit the selected
  // replacement. No client can omit or invent coverage for this transaction.
  const trainerEvent = eventPayload('00580', 'code_change', {
    startDate:'2026-09-10',endDate:'2026-09-10',affectedDates:['2026-09-10'],
    shift:'day',area:'cc',originalShiftCode:'D17',newShiftCode:'D19',
  });
  const trainerPreview = await handler({action:'trainer_coverage_preview',event:trainerEvent},{});
  equal(trainerPreview.required, true, 'trainer change previews affected orientee from authoritative roster');
  equal(trainerPreview.items.length, 1, 'one affected orientee-day is discovered');
  equal(trainerPreview.items[0].currentTrainerEmployeeId, '580', 'preview identifies original trainer');
  ok(trainerPreview.items[0].candidates.some((item)=>item.employeeId==='581'),
    'replacement trainer is a verified candidate from the same day');
  let omittedCoverageError=null;
  try {
    await handler({action:'create',event:trainerEvent},{});
  } catch(error) { omittedCoverageError=error; }
  equal(omittedCoverageError?.details?.mutationCode, 'trainee_coverage_required',
    'missing per-orientee replacement is rejected before commit');
  const assignedTrainerEvent = await handler({action:'create',event:{
    ...trainerEvent,
    traineeCoveragePlan:trainerPreview.items.map((item)=>({
      itemKey:item.itemKey,date:item.date,orienteeKey:item.orienteeKey,
      traineeEmployeeId:item.traineeEmployeeId,replacementTrainerEmployeeId:'581',
    })),
  }},{});
  equal(assignedTrainerEvent.event.traineeCoverageAssignments?.length,1,
    'trainer change commits one linked coverage assignment');
  const persistedRow=assignedTrainerEvent.event.traineeCoverageAssignments[0];
  equal(persistedRow.displacedTrainerEmployeeId,'580','Event records original trainer');
  equal(persistedRow.replacementTrainerEmployeeId,'581','Event records replacement trainer');
  const layered=db.store.get(`traineeEventTrainerCoverage/${persistedRow.coverageDocumentId}`);
  ok(layered?.layers?.some((item)=>item.sourceEventId===assignedTrainerEvent.eventId && item.replacementTrainerEmployeeId==='581'),
    'same transaction materializes trainer coverage layer for Home authority');
  const cancelledTrainerEvent=await handler({
    action:'decision', eventId:assignedTrainerEvent.eventId,
    expectedStatus:assignedTrainerEvent.event.status,
    expectedRevision:assignedTrainerEvent.event.operationalRevision,decision:'cancel',
  },{});
  equal(cancelledTrainerEvent.event.status,'cancelled','cancel restores trainer coverage workflow');
  ok(!db.store.get(`traineeEventTrainerCoverage/${persistedRow.coverageDocumentId}`),
    'cancellation removes Event-owned trainer layer in the authoritative transaction');

  const leave600 = await handler({ action: 'create', event: eventPayload('00600', 'sick_leave') }, {});
  ok(leave600.ok, 'Leave can release a base-roster code without needing a prior Code Change');
  const takeReleasedBase = await handler({
    action: 'create',
    event: eventPayload('00601', 'code_change', { originalShiftCode: 'N34', newShiftCode: 'N35' }),
  }, {});
  equal(takeReleasedBase.event.newShiftCode, 'N35', 'another employee can atomically take a base code released by active Leave');

  let baseRestoreConflict = null;
  try {
    await handler({
      action: 'decision',
      eventId: leave600.eventId,
      expectedStatus: leave600.event.status,
      expectedRevision: leave600.event.operationalRevision,
      decision: 'cancel',
    }, {});
  } catch (error) {
    baseRestoreConflict = error;
  }
  equal(baseRestoreConflict?.details?.mutationCode, 'code_slot_conflict', 'cancelling Leave cannot restore a base code that another Event has taken');
  equal(db.store.get(`shiftEvents/${leave600.eventId}`)?.status, leave600.event.status, 'failed base-code restoration leaves the Leave unchanged atomically');

  db.store.set('bookings/confirmed-booking-602', {
    employeeId: '00602',
    employeeIdNormalized: '602',
    employeeName: 'Employee 00602',
    status: 'confirmed',
    periodLabels: ['Period 6 2026'],
    segments: [{ vacationType: 'Annual Leave', from: '2026-08-17', to: '2026-08-17', shift: 'night' }],
  });
  const takeBookingReleased = await handler({
    action: 'create',
    event: eventPayload('00603', 'code_change', { originalShiftCode: 'N37', newShiftCode: 'N36' }),
  }, {});
  equal(takeBookingReleased.event.newShiftCode, 'N36', 'confirmed Booking Leave releases base occupancy inside the server transaction');

  let bookingBlockedMove = null;
  try {
    await handler({
      action: 'create',
      event: eventPayload('00602', 'code_change', { originalShiftCode: 'N36', newShiftCode: 'N38' }),
    }, {});
  } catch (error) {
    bookingBlockedMove = error;
  }
  equal(bookingBlockedMove?.details?.mutationCode, 'employee_unavailable', 'confirmed Booking Leave blocks Code Change server-side even if a client bypasses UI checks');

  let offCodeChange = null;
  db.store.set('employeeRosters/cc_604_2026-08-17', {
    employeeId: '00604', employeeIdNormalized: '604', rosterType: 'cc',
    shifts: { '2026-08-17': { code: 'OFF', rosterType: 'cc', year: 2026, period: 6 } },
  });
  try {
    await handler({
      action: 'create',
      event: eventPayload('00604', 'code_change', { originalShiftCode: 'OFF', newShiftCode: 'N38' }),
    }, {});
  } catch (error) {
    offCodeChange = error;
  }
  equal(offCodeChange?.details?.mutationCode, 'employee_not_working', 'OFF employee cannot Code Change through a bypassed client');

  const canonicalDates = await handler({
    action: 'create',
    event: {
      ...eventPayload('559', 'annual_leave'),
      startDate: '2026-08-20',
      endDate: '2026-09-30',
      durationDays: 3,
      affectedDates: ['2026-08-20', '2026-09-30'],
    },
  }, {});
  equal(canonicalDates.event.endDate, '2026-08-22', 'server derives endDate from canonical start + duration instead of trusting client endDate');
  assert.deepEqual(canonicalDates.event.affectedDates, ['2026-08-20', '2026-08-21', '2026-08-22']); checks += 1;

  let invalidHours = null;
  try {
    await handler({
      action: 'create',
      event: { ...eventPayload('560', 'overtime', { area: 'cc', code: 'N25', hours: 0 }), durationDays: 1 },
    }, {});
  } catch (error) {
    invalidHours = error;
  }
  equal(invalidHours?.details?.mutationCode, 'invalid_hours', 'server enforces positive Hours for Overtime/Time Owing');

  const forcedSingleShift = await handler({
    action: 'create',
    event: { ...eventPayload('561', 'code_change', { originalShiftCode: 'N26', newShiftCode: 'N27' }), durationDays: 9, endDate: '2026-08-25' },
  }, {});
  equal(forcedSingleShift.event.durationDays, 1, 'server forces Code Change to exactly one operational shift even with stale client duration');
  equal(forcedSingleShift.event.endDate, '2026-08-17', 'Code Change endDate is normalized to its single service date');

  // Wave 2 lifecycle automation is persisted through the same Event + revision audit contract.
  db.store.set('shiftEvents/wave2-code-auto', {
    id: 'wave2-code-auto',
    ...eventPayload('00990', 'code_change', {
      shift: 'day',
      startDate: '2026-09-14',
      endDate: '2026-09-14',
      affectedDates: ['2026-09-14'],
      originalShiftCode: 'D11',
      newShiftCode: 'D12',
    }),
    status: 'approved_schedule_pending_update',
    scheduleImpactStatus: 'active',
    lifecycleDueAt: '2026-09-14T16:00:00.000Z',
    lifecycleStage: 'auto_close_scheduled',
    lifecycleAutomationVersion: 'events_wave2_v1',
    operationalRevision: 2,
  });
  db.store.set('shiftEvents/wave2-leave-followup', {
    id: 'wave2-leave-followup',
    ...eventPayload('00991', 'sick_leave', {
      shift: 'day',
      startDate: '2026-09-14',
      endDate: '2026-09-14',
      affectedDates: ['2026-09-14'],
    }),
    status: 'line_manager_approved',
    scheduleImpactStatus: 'active',
    lifecycleDueAt: '2026-09-28T07:00:00.000Z',
    lifecycleStage: 'follow_up_scheduled',
    lifecycleAutomationVersion: 'events_wave2_v1',
    followUpDueDate: '2026-09-28',
    operationalRevision: 4,
  });
  db.store.set('shiftEvents/wave3-early-closure', {
    id: 'wave3-early-closure',
    ...eventPayload('00993', 'early_leave', {
      shift: 'day',
      startDate: '2026-09-14',
      endDate: '2026-09-14',
      affectedDates: ['2026-09-14'],
    }),
    status: 'approved_schedule_pending_update',
    scheduleImpactStatus: 'active',
    lifecycleDueAt: '2026-09-14T16:00:00.000Z',
    lifecycleStage: 'line_manager_closure_scheduled',
    lifecycleAutomationVersion: 'events_wave3_v1',
    operationalRevision: 2,
  });

  const lifecycleTransitions = await processDueEventLifecycle({
    admin,
    db,
    now: new Date('2026-09-28T07:10:00.000Z'),
    limit: 200,
  });
  ok(lifecycleTransitions.some((item) => item.eventId === 'wave2-code-auto' && item.kind === 'code_change_closed'), 'Wave 2 scheduler closes due Code Change through a deterministic system transition');
  ok(lifecycleTransitions.some((item) => item.eventId === 'wave2-leave-followup' && item.kind === 'follow_up_due'), 'Wave 2 scheduler moves due Leave only to the human follow-up state');
  ok(lifecycleTransitions.some((item) => item.eventId === 'wave3-early-closure' && item.kind === 'line_manager_closure_due'), 'Wave 3 scheduler moves due Early Leave to the existing Line Manager closure state');
  const autoClosedCode = db.store.get('shiftEvents/wave2-code-auto');
  equal(autoClosedCode?.status, 'operation_closed', 'system Code Change transition persists the existing operation_closed status');
  equal(autoClosedCode?.operationalRevision, 3, 'system Code Change transition advances operational revision exactly once');
  equal(autoClosedCode?.lastAutomatedByName, 'DutySync', 'system Code Change transition persists visible DutySync attribution');
  ok(db.store.has('shiftEvents/wave2-code-auto/revisions/000003'), 'system Code Change transition writes an immutable revision record');

  const dueLeave = db.store.get('shiftEvents/wave2-leave-followup');
  equal(dueLeave?.status, 'schedule_updated_pending_line_manager_followup', 'due Leave waits for a human Line Manager follow-up decision');
  equal(dueLeave?.operationalRevision, 5, 'follow-up due transition advances revision exactly once');
  equal(dueLeave?.lastAutomatedByName, 'DutySync', 'follow-up due transition is visibly attributed to DutySync');
  ok(db.store.has('shiftEvents/wave2-leave-followup/revisions/000005'), 'follow-up due transition writes an immutable revision record');

  const dueEarlyClosure = db.store.get('shiftEvents/wave3-early-closure');
  equal(dueEarlyClosure?.status, 'schedule_updated_pending_line_manager_closure', 'Early Leave waits for human Line Manager closure after shift end');
  equal(dueEarlyClosure?.operationalRevision, 3, 'Early Leave closure-ready transition advances revision exactly once');
  equal(dueEarlyClosure?.lastAutomatedByName, 'DutySync', 'Early Leave closure-ready transition is visibly attributed to DutySync');
  ok(db.store.has('shiftEvents/wave3-early-closure/revisions/000003'), 'Early Leave closure-ready transition writes an immutable revision record');

  db.store.set('employees/wave2-target-991', {
    employeeId: '00991',
    employeeIdNormalized: '991',
    fullName: 'Employee 00991',
    lineManagerEmployeeId: '2001',
    isActive: true,
  });
  activeActor = actors.manager;
  let deniedManagerFollowUp=null;
  try { await handler({action:'follow_up_complete',eventId:'wave2-leave-followup',expectedRevision:dueLeave.operationalRevision},{}); }
  catch(error){ deniedManagerFollowUp=error; }
  equal(deniedManagerFollowUp?.details?.mutationCode,'not_allowed','Line Manager cannot finalize due follow-up');
  equal(db.store.get('shiftEvents/wave2-leave-followup')?.operationalRevision,dueLeave.operationalRevision,'denied completion commits no revision');
  activeActor=actors.owner;
  const completedFollowUp = await handler({
    action: 'follow_up_complete',
    eventId: 'wave2-leave-followup',
    expectedRevision: dueLeave.operationalRevision,
  }, {});
  equal(completedFollowUp.event.status, 'line_manager_followup_completed', 'Owner completes due follow-up through the canonical Event mutation callable');
  equal(completedFollowUp.event.followUpStatus, 'completed', 'completed follow-up persists an explicit completion status');
  equal(completedFollowUp.event.followUpCompletedByName, 'Owner', 'follow-up completion records the authorized human actor');
  equal(completedFollowUp.event.operationalRevision, 6, 'human follow-up completion advances operational revision');
  ok(db.store.has('shiftEvents/wave2-leave-followup/revisions/000006'), 'human follow-up completion writes an immutable revision record');

  let duplicateFollowUp = null;
  try {
    await handler({
      action: 'follow_up_complete',
      eventId: 'wave2-leave-followup',
      expectedRevision: 5,
    }, {});
  } catch (error) {
    duplicateFollowUp = error;
  }
  equal(duplicateFollowUp?.details?.mutationCode, 'stale_revision', 'stale or duplicate follow-up completion is rejected by revision guard');

  db.store.set('employees/wave3-target-993', {
    employeeId: '00993',
    employeeIdNormalized: '993',
    fullName: 'Employee 00993',
    lineManagerEmployeeId: '2001',
    isActive: true,
  });
  const completedAttendanceClosure = await handler({
    action: 'follow_up_complete',
    eventId: 'wave3-early-closure',
    expectedRevision: dueEarlyClosure.operationalRevision,
  }, {});
  equal(completedAttendanceClosure.event.status, 'line_manager_closed', 'Owner closes due Early Leave through the canonical Event mutation callable');
  equal(completedAttendanceClosure.event.lineManagerClosedByName, 'Owner', 'attendance closure records the authorized human actor');
  equal(completedAttendanceClosure.event.operationalRevision, 4, 'attendance closure advances operational revision exactly once');
  ok(db.store.has('shiftEvents/wave3-early-closure/revisions/000004'), 'attendance closure writes an immutable revision record');

  let duplicateAttendanceClosure = null;
  try {
    await handler({
      action: 'follow_up_complete',
      eventId: 'wave3-early-closure',
      expectedRevision: 3,
    }, {});
  } catch (error) {
    duplicateAttendanceClosure = error;
  }
  equal(duplicateAttendanceClosure?.details?.mutationCode, 'stale_revision', 'stale or duplicate attendance closure is rejected by revision guard');

  db.store.set('shiftEvents/wave2-out-of-scope-followup', {
    ...eventPayload('00992', 'absence', { shift: 'day' }),
    status: 'schedule_updated_pending_line_manager_followup',
    scheduleImpactStatus: 'active',
    employeeIdNormalized: '992',
    operationalRevision: 2,
  });
  activeActor=actors.manager;
  let outOfScopeFollowUp = null;
  try {
    await handler({
      action: 'follow_up_complete',
      eventId: 'wave2-out-of-scope-followup',
      expectedRevision: 2,
    }, {});
  } catch (error) {
    outOfScopeFollowUp = error;
  }
  equal(outOfScopeFollowUp?.details?.mutationCode, 'not_allowed', 'Line Manager cannot complete follow-up irrespective of managed scope');
  equal(db.store.get('shiftEvents/wave2-out-of-scope-followup')?.status, 'schedule_updated_pending_line_manager_followup', 'scope denial leaves Event unchanged atomically');
  activeActor = actors.owner;

  console.log(`events-operational-mutation-transaction-smoke: ${checks} assertions passed`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
