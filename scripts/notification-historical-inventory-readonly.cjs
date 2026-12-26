'use strict';
// Explicitly authorized, bounded Production inventory. No writes or raw export.
const cp = require('node:child_process');
const { principalHasCurrentAccess } = require('../functions/employeeDirectoryRead');
const { evaluateEmployeeAccess, todayIsoRiyadh } = require('../functions/employeeIdentity');
const PROJECT = 'staff-request-app', MAX_READS = 7502, MAX_ROWS = 5000, MAX_IDENTITIES = 500;
function scalar(v) { return v?.stringValue ?? v?.integerValue ?? v?.booleanValue ?? null; }
function decode(fields = {}) { return Object.fromEntries(Object.entries(fields).map(([k, v]) => [k,
  v.mapValue ? decode(v.mapValue.fields) : v.timestampValue ? new Date(v.timestampValue) :
    v.integerValue ? Number(v.integerValue) : scalar(v)])); }
async function inventory(request, now = Date.now(), limits = {}) {
  const maxRows = limits.remainingVerification === true ? 990 : MAX_ROWS;
  const maxIdentities = limits.remainingVerification === true ? 150 : MAX_IDENTITIES;
  const maxReads = limits.remainingVerification === true ? 1740 : MAX_READS;
  let reserved = 0, requests = 0, rows = 0, finished = false, cursor = null;
  const refs = new Map(), counts = { uid: 0, documentId: 0, exactId: 0, legacy: 0, noIdentity: 0,
    schema2: 0, unread: 0, verifiedReferenceRows: 0, unresolvedReferenceRows: 0, outsideReferenceBoundRows: 0 };
  function reserve(n) { if (reserved + n > maxReads) throw Error('Hard read ceiling reached before request'); reserved += n; requests++; }
  async function query(collection, field, value, limit, select, after) {
    reserve(limit);
    const structuredQuery = { from: [{ collectionId: collection }], limit,
      select: { fields: select.map(fieldPath => ({ fieldPath })) } };
    if (field) structuredQuery.where = { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { stringValue: value } } };
    if (collection === 'notifications') { structuredQuery.orderBy = [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }];
      if (after) structuredQuery.startAt = { before: false, values: [{ referenceValue: after }] }; }
    const response = await request(':runQuery', { structuredQuery });
    return response.filter(r => r.document).map(r => r.document);
  }
  const principalFields = ['uid','employeeId','employeeIdExact','employeeDocumentId','role','isActive','accessApproved',
    'manuallyDisabled','sourceAccessRequired','sourceRecordEligible','legacyAccessAllowed','accessStartsAt','accessEndsAt'];
  const identityFields = ['employeeIdNormalized','employeeIdExact','isActive','accessApproved','manuallyDisabled',
    'accessStartsAt','accessEndsAt','sourceAccessRequired','sourceRecordEligible','legacyAccessAllowed','status','active',
    'identitySyncVersion','staffActive','staffSourceActive','orienteeSourceActive','effectivePersonType',
    'staffProfile.status','staffProfile.lastWorkingDate','orienteeProfileSummary.startDate','orienteeProfileSummary.finishDate',
    'manualOverrides.lastWorkingDate','manualOverrides.startDate','manualOverrides.finishDate'];
  const notificationFields = ['recipientAuthUid','recipientEmployeeDocumentId','recipientEmployeeIdExact','recipientEmployeeId',
    'employeeId','userId','recipientIdentitySchemaVersion','isRead','read'];
  const text = v => typeof v === 'string' ? v.trim() : '';
  const exact = v => text(v).normalize('NFKC').replace(/\s+/g, '').toUpperCase();
  while (rows < maxRows) {
    const pageLimit = Math.min(100, maxRows - rows);
    const docs = await query('notifications', null, null, pageLimit, notificationFields, cursor);
    for (const doc of docs) {
      rows++; const d = decode(doc.fields); if (Number(d.recipientIdentitySchemaVersion) >= 2) counts.schema2++;
      if (d.isRead !== true && d.read !== true) counts.unread++;
      const kind = text(d.recipientAuthUid) ? 'uid' : text(d.recipientEmployeeDocumentId) ? 'documentId' :
        text(d.recipientEmployeeIdExact) ? 'exactId' : text(d.recipientEmployeeId || d.userId || d.employeeId) ? 'legacy' : 'noIdentity';
      counts[kind]++; if (kind === 'noIdentity') { counts.unresolvedReferenceRows++; continue; }
      const value = text(kind === 'uid' ? d.recipientAuthUid : kind === 'documentId' ? d.recipientEmployeeDocumentId :
        kind === 'exactId' ? d.recipientEmployeeIdExact : d.recipientEmployeeId || d.userId || d.employeeId);
      const key = JSON.stringify([kind, value]);
      if (!refs.has(key) && refs.size >= maxIdentities) { counts.outsideReferenceBoundRows++; continue; }
      if (!refs.has(key)) refs.set(key, { kind, value, rows: 0 }); refs.get(key).rows++;
    }
    if (docs.length < pageLimit) { finished = true; break; } cursor = docs.at(-1).name;
  }
  for (const ref of refs.values()) {
    let proven = false;
    if (!ref.value.includes('/') && ref.value.length <= 1500) {
      if (ref.kind === 'uid') {
        reserve(1); const doc = await request('/employeeAccessPrincipals/' + encodeURIComponent(ref.value), null, principalFields);
        if (doc) {
          const principal = decode(doc.fields);
          if (principalHasCurrentAccess(principal, ref.value, now)) {
            const identities = await query('employeeNotificationIdentities','employeeIdNormalized',text(principal.employeeId),3,identityFields);
            const active = identities.filter(d => evaluateEmployeeAccess(decode(d.fields), todayIsoRiyadh(new Date(now))).allowed);
            proven = identities.length < 3 && active.length === 1 && active[0].name.split('/').at(-1) === principal.employeeDocumentId &&
              exact(decode(active[0].fields).employeeIdExact) === exact(principal.employeeIdExact || principal.employeeId);
          }
        }
      } else {
        let identities;
        if (ref.kind === 'documentId') { reserve(1); const d = await request('/employeeNotificationIdentities/' + encodeURIComponent(ref.value), null, identityFields); identities = d ? [d] : []; }
        else identities = await query('employeeNotificationIdentities',ref.kind === 'exactId' ? 'employeeIdExact' : 'employeeIdNormalized',ref.value,3,identityFields);
        const active = identities.filter(d => evaluateEmployeeAccess(decode(d.fields), todayIsoRiyadh(new Date(now))).allowed);
        if (identities.length < 3 && active.length === 1) {
          const id = active[0].name.split('/').at(-1), identity = decode(active[0].fields);
          const principals = await query('employeeAccessPrincipals','employeeDocumentId',id,2,principalFields);
          if (principals.length === 1) {
            const principal = decode(principals[0].fields), uid = principals[0].name.split('/').at(-1);
            proven = principalHasCurrentAccess(principal,uid,now) && exact(principal.employeeIdExact || principal.employeeId) === exact(identity.employeeIdExact);
          }
        }
      }
    }
    counts[proven ? 'verifiedReferenceRows' : 'unresolvedReferenceRows'] += ref.rows;
  }
  const policies = {};
  for (const [name, path, fields] of (limits.remainingVerification === true ? [] : [['runtime','appControlRuntime/current',['schemaVersion','revision','status']],
    ['calendar','manpowerOfficialCalendar/current',['schemaVersion','revision','status','manpowerDeliveryEnabled']]])) {
    reserve(1); const doc = await request('/' + path, null, fields);
    const d = doc ? decode(doc.fields) : {}; policies[name] = { exists: !!doc, schemaVersion: Number(d.schemaVersion) || null,
      revision: Number(d.revision) || null, approved: d.status === 'approved', deliveryEnabled: d.manpowerDeliveryEnabled === true };
  }
  return { scope: 'AUTHORIZED_BOUNDED_AGGREGATE_ONLY', project: PROJECT, inventoryComplete: false,
    enumerationReachedEnd: finished, snapshotConsistent: false, evidence: 'PARTIAL EVIDENCE',
    limitation: 'Paginated live reads do not establish a consistent snapshot or migration completeness',
    scannedNotifications: rows, identityReferencesExamined: refs.size, reservedDocumentReadUpperBound: reserved,
    hardLimit: maxReads, requests, ruleDependentReads: 0, ruleCostReason: 'OAuth Admin REST bypasses client Rules',
    noIndexBillingClaim: true, productionWrites: 0, rawDocumentsSaved: false, counts, policies };
}
async function main() {
  if (process.argv.length !== 3 || !['--authorized-bounded-production-inventory','--authorized-remaining-budget-verification'].includes(process.argv[2])) throw Error('Explicit bounded inventory switch required');
  if (process.versions.node !== '22.23.3') throw Error('Exact Node22.23.3 required');
  const r = cp.spawnSync('cmd.exe',['/d','/s','/c','gcloud auth print-access-token'],{encoding:'utf8',windowsHide:true});
  const token = r.status === 0 ? r.stdout.trim() : ''; if (!token || /\s/.test(token)) throw Error('Read-only authentication unavailable');
  const base = 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents';
  const request = async (suffix, body, fields) => {
    let url = base + suffix;
    if (fields) url += '?' + fields.map(f => 'mask.fieldPaths=' + encodeURIComponent(f)).join('&');
    const result = await fetch(url,{method: body ? 'POST' : 'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      ...(body ? {body:JSON.stringify(body)} : {}),signal:AbortSignal.timeout(30000)});
    if (result.status === 404 && !body) return null;
    if (!result.ok) throw Error('Bounded read failed with HTTP ' + result.status + '; no document content logged');
    return result.json();
  };
  console.log(JSON.stringify(await inventory(request, Date.now(), { remainingVerification: process.argv[2] === '--authorized-remaining-budget-verification' }),null,2));
}
if (require.main === module) main().catch(e => { console.error(e.message); process.exitCode=1; });
module.exports = { inventory, decode };
