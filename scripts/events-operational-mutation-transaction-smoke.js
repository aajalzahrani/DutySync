'use strict';

const assert = require('node:assert/strict');
const {
  createShiftEventMutationHandler,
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
const functions = { https: { HttpsError: FakeHttpsError } };
const admin = { firestore: { FieldValue: { serverTimestamp: () => SERVER_TIMESTAMP } } };
const canonicalEmployeeId = (value) => {
  const text = String(value || '').trim();
  if (!/^\d+$/.test(text)) return text;
  return text.replace(/^0+(?=\d)/, '');
};
const actors = {
  owner: { id: 'owner-doc', data: { employeeId: '0001', fullName: 'Owner', role: 'owner' } },
};
const handler = createShiftEventMutationHandler({
  functions,
  admin,
  db,
  resolveAuthenticatedEmployee: async () => actors.owner,
  normalizeRole: (value) => String(value || '').trim().toLowerCase(),
  canonicalEmployeeId,
});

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
  // Base-roster truth used by the callable must match the client eligibility/availability contract.
  seedBaseRoster('00123', 'N12');
  seedBaseRoster('00456', 'N22');
  seedBaseRoster('00789', 'N30');
  seedBaseRoster('000999', 'N10');
  seedBaseRoster('00561', 'N26');
  seedBaseRoster('00600', 'N35');
  seedBaseRoster('00601', 'N34');
  seedBaseRoster('00602', 'N36');
  seedBaseRoster('00603', 'N37');

  equal(periodLabelForDate('2026-08-17'), 'Period 6 2026', 'server booking-period resolver matches the current roster period contract');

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
  const lineManagerHandler = createShiftEventMutationHandler({
    functions,
    admin,
    db,
    resolveAuthenticatedEmployee: async () => ({ id: 'lm-doc', data: { employeeId: 'LM01', fullName: 'Line Manager', role: 'line_manager' } }),
    normalizeRole: (value) => String(value || '').trim().toLowerCase(),
    canonicalEmployeeId,
  });
  const managedCreate = await lineManagerHandler({
    action: 'create',
    event: { ...eventPayload('000777', 'sick_leave'), startDate: '2026-08-18', endDate: '2026-08-18', affectedDates: ['2026-08-18'] },
  }, {});
  ok(managedCreate.ok, 'Line Manager can create for a second-level managed employee using the current raw-reference scope semantics');
  let scopeDenied = null;
  try {
    await lineManagerHandler({
      action: 'create',
      event: { ...eventPayload('00888', 'sick_leave'), startDate: '2026-08-18', endDate: '2026-08-18', affectedDates: ['2026-08-18'] },
    }, {});
  } catch (error) {
    scopeDenied = error;
  }
  equal(scopeDenied?.details?.mutationCode, 'scope_denied', 'Line Manager cannot create for an unrelated employee');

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
  const managedDecision = await lineManagerHandler({
    action: 'decision',
    eventId: 'lm-managed-decision',
    expectedStatus: 'pending_line_manager_approval',
    expectedRevision: 1,
    decision: 'approve',
  }, {});
  equal(managedDecision.event.status, 'line_manager_approved', 'Line Manager can decide an in-scope Event through the server mutation boundary');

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
  equal(outsideDecision?.details?.mutationCode, 'scope_denied', 'Line Manager cannot decide an out-of-scope Event through the callable');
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

  console.log(`events-operational-mutation-transaction-smoke: ${checks} assertions passed`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
