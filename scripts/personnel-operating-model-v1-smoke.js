'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(process.argv[2] || process.cwd());
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8').replace(/\r\n/g, '\n');
const screen = read('app/StaffPersonnelFileLookupScreen.tsx');
const serviceSource = read('app/personnelControlCenterService.ts');
const backendSource = read('functions/personnelSubmission.js');
const platformSource = read('functions/personnelFilePlatform.js');
const presentation = read('app/personnelPresentation.ts');
const submissionModule = require(path.join(root, 'functions/personnelSubmission.js'));

let checks = 0;
function check(name, condition) {
  assert.ok(condition, name);
  checks += 1;
  console.log(`PASS ${String(checks).padStart(2, '0')} ${name}`);
}

check('four top-level workspaces have the reviewed operational names',
  screen.includes("type TabKey = 'action' | 'reports' | 'admin' | 'activity'")
  && screen.includes("['action', 'Action Center'")
  && screen.includes("['reports', 'Reports'")
  && screen.includes("['admin', 'Administration'")
  && screen.includes("['activity', 'History'")
  && !screen.includes("['records', 'Activity Records'"));
check('Action Center is one unified operational workspace without the old duplicate queue shell',
  screen.includes('function ActionCenterTab(')
  && screen.includes('Review & Approval')
  && screen.includes('Booking decisions')
  && screen.includes('Approved certificates ready for filing')
  && !screen.includes("TODAY'S PRIORITIES")
  && !screen.includes('TEAM QUEUES')
  && !screen.includes('What needs action'));
check('active booking register keeps pending and confirmed bookings visible',
  backendSource.includes('async function listBookingRegister')
  && backendSource.includes('.where("status", "==", "needs_review")')
  && backendSource.includes('.where("bookingDate", ">=", todayDateKey)')
  && backendSource.includes('activeStatuses = new Set(["needs_review", "approved"])')
  && screen.includes("pending ? 'Awaiting Review' : 'Confirmed'"));
check('booking register stays bounded and cursor-paginated without a composite status-date query',
  backendSource.includes('const MAX_BOOKING_REGISTER_PAGE = 120')
  && backendSource.includes('upcomingQuery.limit(MAX_BOOKING_REGISTER_PAGE + 1).get()')
  && backendSource.includes('upcomingQuery = upcomingQuery.startAfter(cursorSnap)')
  && !backendSource.includes('.where("status", "==", "approved").where("bookingDate"'));
check('staff search is server-authoritative and bounded by name or KFMC ID',
  platformSource.includes('const CONTROL_EMPLOYEE_SEARCH_LIMIT = 16')
  && platformSource.includes('directory.orderBy("fullNameKey")')
  && platformSource.includes('directory.orderBy("employeeIdNormalized")')
  && platformSource.includes('directory.where("searchTokens", "array-contains"')
  && serviceSource.includes("action: 'search_employees'")
  && screen.includes('placeholder="Employee name or KFMC ID"'));
check('Action Center staff search is keyboard-aware on iOS and Android',
  screen.includes('<KeyboardAvoidingView style={s.screenFlex}')
  && screen.includes('keyboardShouldPersistTaps="handled"')
  && screen.includes("keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}")
  && screen.includes('returnKeyType="search"'));
check('employee file and upload-on-behalf remain in the unified Action Center',
  screen.includes('Find a staff member')
  && screen.includes('Open File')
  && screen.includes('submitPersonnelCredentialForEmployee')
  && screen.includes('Upload a certificate on behalf of this employee'));
check('actor-specific acknowledgement remains separate across review booking filing and employee file activity',
  backendSource.includes('function acknowledgementKey(employeeId)')
  && backendSource.includes('controlAcknowledgements')
  && backendSource.includes('async function hydrateCurrentFileItems')
  && screen.includes('CurrentRecordAcknowledgement')
  && screen.includes('Acknowledge this item')
  && screen.includes('Acknowledge filing record'));
check('Action Center keeps decisions out of History',
  !((screen.match(/function AuditTab\([\s\S]*?\nfunction DocumentDetails/) || [''])[0]).includes('Review Now')
  && screen.includes('ReviewQueueRow'));
check('Reports are read-only presentation and no longer open the employee-management modal',
  /function ComplianceRow\(\{ row \}: \{ row: PersonnelComplianceRow \}\)/.test(screen)
  && !/function ComplianceRow\([^)]*onPress/.test(screen));
check('Administration remains present', screen.includes('eyebrow="ADMINISTRATION"') && screen.includes('Requirements & policies'));
check('History supports bounded load-more pagination',
  screen.includes('Load More History')
  && serviceSource.includes("action: 'list_recent_audit'")
  && platformSource.includes('.startAfter(cursorSnap)')
  && platformSource.includes('.limit(CONTROL_AUDIT_LIMIT + 1)'));
check('legacy global approved-record browser was retired instead of hidden behind another tab',
  !serviceSource.includes("action: 'list_approved_submissions'")
  && !backendSource.includes('listApprovedSubmissions')
  && !screen.includes('Activity Records'));
check('Filing queue is bounded and single-field',
  backendSource.includes('const MAX_FILING_QUEUE = 100')
  && backendSource.includes('.where("filingStatus", "==", "pending").limit(MAX_FILING_QUEUE)'));
check('approved certificates enter filing while bookings do not',
  backendSource.includes('filingStatus: submissionKind === "booking" ? "not_required" : "pending"'));
check('superseded credentials cannot remain in the filing queue', backendSource.includes('filingStatus: "superseded"'));
check('filing completion is exposed only through the existing callable surface',
  serviceSource.includes("action: 'mark_submission_filed'")
  && backendSource.includes('action === "mark_submission_filed"')
  && !screen.includes('firebase/firestore')
  && !serviceSource.includes('firebase/firestore'));
check('filing activity has user-facing History presentation',
  presentation.includes("personnel_submission_filed: 'Record filed'")
  && presentation.includes("personnel_submission_filed: 'ok'"));
check('no polling or realtime listener was added',
  !/onSnapshot\s*\(/.test(screen + serviceSource)
  && !/setInterval\s*\(/.test(screen + serviceSource));

class HttpsError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function buildFilingHarness() {
  const stores = {
    personnelCredentialSubmissions: {
      pending1: {
        status: 'approved',
        filingStatus: 'pending',
        employeeId: '1001',
        employeeName: 'Employee One',
        requirementKey: 'bls_certificate',
        requirementName: 'BLS Certificate',
        storagePath: 'personnel/pending1.pdf',
        controlAcknowledgements: {},
      },
      legacy1: {
        status: 'approved',
        employeeId: '1002',
        employeeName: 'Employee Two',
        requirementKey: 'acls_certificate',
        requirementName: 'ACLS Certificate',
        storagePath: 'personnel/legacy1.pdf',
        controlAcknowledgements: {},
      },
    },
    personnelBookingSubmissions: {},
    personnelControlAudit: {},
  };
  let auditWrites = 0;
  let auditSeq = 0;

  function applyPatch(target, patch) {
    Object.assign(target, patch);
  }

  function refFor(collectionName, id) {
    const ref = {
      id,
      parent: { id: collectionName },
      async get() {
        const value = stores[collectionName]?.[id];
        return { id, exists: !!value, data: () => value, ref };
      },
      async set(value, options) {
        stores[collectionName] = stores[collectionName] || {};
        stores[collectionName][id] = options?.merge ? { ...(stores[collectionName][id] || {}), ...value } : value;
      },
      async update(patch) { applyPatch(stores[collectionName][id], patch); },
    };
    return ref;
  }

  function collection(name) {
    return {
      doc(id) { return refFor(name, id || `audit-${++auditSeq}`); },
      where(field, op, expected) {
        assert.equal(op, '==');
        let cap = Infinity;
        const q = {
          limit(value) { cap = value; return q; },
          async get() {
            const docs = Object.entries(stores[name] || {})
              .filter(([, value]) => value?.[field] === expected)
              .slice(0, cap)
              .map(([id, value]) => ({ id, exists: true, data: () => value, ref: refFor(name, id) }));
            return { docs, size: docs.length };
          },
        };
        return q;
      },
    };
  }

  const db = {
    collection,
    async runTransaction(callback) {
      const tx = {
        get: (ref) => ref.get(),
        update(ref, patch) { applyPatch(stores[ref.parent.id][ref.id], patch); },
        set(ref, value) {
          stores[ref.parent.id] = stores[ref.parent.id] || {};
          stores[ref.parent.id][ref.id] = value;
          if (ref.parent.id === 'personnelControlAudit') auditWrites += 1;
        },
      };
      return callback(tx);
    },
  };
  const admin = {
    firestore: {
      FieldValue: { serverTimestamp: () => ({ __serverTimestamp: true }) },
      Timestamp: class Timestamp {},
    },
  };
  const audit = async (actor, action, details, transaction) => {
    const ref = collection('personnelControlAudit').doc();
    const value = { action, actor: { employeeId: actor.employeeId }, targetEmployeeId: details.targetEmployeeId, requirementKey: details.requirementKey, details: details.safeDetails || {} };
    if (transaction) transaction.set(ref, value);
    else { await ref.set(value); auditWrites += 1; }
  };
  const service = submissionModule.createPersonnelSubmissionService({
    admin,
    db,
    HttpsError,
    requirementKey: (value) => String(value || '').trim().toLowerCase(),
    isoDateKey: (value) => String(value || ''),
    resolvePersonnelCredentialStatus: () => ({}),
    builtinRequirements: {},
    loadSettings: async () => ({}),
    listRequirementCatalog: async () => [],
    audit,
  });
  return { service, stores, getAuditWrites: () => auditWrites };
}

(async () => {
  const h = buildFilingHarness();
  const actor = { employeeId: 'FILER1', role: 'operation', accessReason: 'operation' };
  const queue = await h.service.handleControl('list_filing_queue', {}, actor);
  check('legacy approved records are not silently backfilled into filing', queue.submissions.length === 1 && queue.submissions[0].id === 'pending1');
  const before = h.getAuditWrites();
  const filed = await h.service.handleControl('mark_submission_filed', { submissionId: 'pending1' }, actor);
  check('Mark Filed persists actor and filing state', filed.filed === true && h.stores.personnelCredentialSubmissions.pending1.filingStatus === 'filed' && h.stores.personnelCredentialSubmissions.pending1.filedBy === 'FILER1');
  check('Mark Filed writes exactly one audit event', h.getAuditWrites() === before + 1);
  const afterFirst = h.getAuditWrites();
  await h.service.handleControl('mark_submission_filed', { submissionId: 'pending1' }, actor);
  check('Mark Filed is idempotent on retry', h.getAuditWrites() === afterFirst);
  let legacyRejected = false;
  try { await h.service.handleControl('mark_submission_filed', { submissionId: 'legacy1' }, actor); }
  catch (error) { legacyRejected = error?.code === 'failed-precondition'; }
  check('legacy record without filing state fails closed instead of inventing completion', legacyRejected);
  console.log(`DUTYSYNC PERSONNEL OPERATING MODEL v1: ${checks} PASS`);
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
