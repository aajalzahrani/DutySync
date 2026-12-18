"use strict";
/* Exact R5.1 --> M13 review. R3/R4 history remains independently checked
   against SHA-pinned preimages; no runtime permission or gate is bypassed. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const ROOT=path.resolve(__dirname,'../..');
const manifest=require('../reviewed-m13-source-manifest.json');
const release=require('../reviewed-m13-production-release.json');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const incident=require('./reviewed-hanin-faisal-coverage-delta.cjs');
const PROMOTED=Object.freeze(['issueManpowerNeededAt1300','reconcileManpowerBookingOnWrite','submitManpowerNeededResponse']);
const PROMOTED_DEFERRED_PINS=Object.freeze({
 issueManpowerNeededAt1300:'23C31A5DFF4424BE9B6278CB8B714B9B2626E06DF52C2516C79AAA3B9F831095',
 reconcileManpowerBookingOnWrite:'B0D95CCBA7798DEE85D7A1B7955F9AF4EEA6BD0CBDFE279086D28A2EE4BC9A5E',
 submitManpowerNeededResponse:'89CBB1E327D810C0D5CA87E0DE14988ACE9C838D232C3F1B37C6681F1E5776CE',
});
const added=new Set(manifest.newPaths);
function normalized(rel){return String(rel).replace(/\\/g,'/');}
function verifyOneDriveLink(bytes){
 // The historical M13 smoke calls this public helper with the current
 // functions/index.js; other callers already provide its Phase4A preimage.
 // Only the EXACT byte-pinned reviewed Phase4A source may be inverted here.
 // The original R5.1 OneDrive SHA remains mandatory in every code path.
 const incidentBefore=sha(bytes)===PRE_P4A_INDEX_SHA ? bytes : incident.undo('functions/index.js',bytes);
 const source=sha(incidentBefore)===P4A_INDEX_SHA ? originalPhase4aIndex(incidentBefore) : incidentBefore;
 let text=source.toString('utf8');
 const replacements=[
  ["const { needsOneDriveCertificationImport } = require('./shared/domain/manpowerOneDriveCertificationGate');\n",''],
  ["    const matchesProcessed = matchesProcessedOneDriveFile(effectiveSettings, rosterType, fileHash, contentHash);\n    const certificationRequired = !forceSync && matchesProcessed\n      && await needsOneDriveCertificationImport({db, rosterType});\n    const importDecision = decideOneDriveQueueImport({\n      forceSync: forceSync || certificationRequired,\n      matchesProcessed,\n    });",
   "    const importDecision = decideOneDriveQueueImport({\n      forceSync,\n      matchesProcessed: matchesProcessedOneDriveFile(effectiveSettings, rosterType, fileHash, contentHash),\n    });"],
  ["        const certificationRequired = isDuplicateFile && !isForceForThisRoster\n          && await needsOneDriveCertificationImport({db, rosterType});\n        if (isDuplicateFile && !isForceForThisRoster && !certificationRequired) {",
   "        if (isDuplicateFile && !isForceForThisRoster) {"],
  ["    const certificationRequired = fileContentBase64 && fileHash && isDuplicateFile && !isForceForThisRoster\n      && await needsOneDriveCertificationImport({db, rosterType});\n    if (fileContentBase64 && fileHash && isDuplicateFile && !isForceForThisRoster && !certificationRequired) {",
   "    if (fileContentBase64 && fileHash && isDuplicateFile && !isForceForThisRoster) {"],
 ];
 // The independently SHA-verified M13 input uses LF. The complete current file
 // is separately byte-pinned; this inverse proof retains its original LF form.
 text=text.replace(/\r\n/g,'\n');
 for(const [after,before]of replacements){assert.equal(text.split(after).length,2,'Unreviewed OneDrive link shape');text=text.replace(after,before);}
 assert.equal(sha(Buffer.from(text)),
  '2A7123FBBD29E801CCD9EED19FD2C52D02346A626311F835F4146172702BA461',
  'Unrelated M13/OneDrive implementation changed');
 return true;
}
// This exact reviewed M13 Acting-only source overlay preserves the live
// OneDrive-certified M13-R1 manifest. New bytes must reconstruct the original
// pinned routing source; no other file or route version is admitted.
const ROUTING_SOURCE = 'functions/shared/domain/manpowerRoutingSnapshot.js';
const ROUTING_RELEASE_SHA = '2C61C4341BB5F88BF4D6D2B0986C2CE3043260A94F2D1A9FA75EF13D5A791B1A';
const ROUTING_INVERSE_HUNKS = Object.freeze([["const chairs = require(\"./manpowerChairpersonAssignments\");\nconst policy = require(\"./manpowerNeededPolicy\");\nconst {classifyScheduleCode} = require(\"./scheduleCodes\");\nconst trim = (value) => String(value == null ? \"\" : value).trim();\nconst eid = (value) => trim(value).replace(/^0+/, \"\") || (trim(value) === \"0\" ? \"0\" : \"\");\n","const chairs = require(\"./manpowerChairpersonAssignments\");\nconst policy = require(\"./manpowerNeededPolicy\");\nconst trim = (value) => String(value == null ? \"\" : value).trim();\nconst eid = (value) => trim(value).replace(/^0+/, \"\") || (trim(value) === \"0\" ? \"0\" : \"\");\n"],["      && trim(row?.shiftCode).toUpperCase() === \"9\"));\n}\n/** A DAY roster occurrence must agree with the central schedule-code contract.\n * The protected OneDrive attestation is checked by the caller BEFORE this pure\n * function executes. Personal employeeRosters are NOT dispatch authority.\n * Chairperson code 9 is verified independently by chairShiftNine().\n */\nfunction rosterPresence(coverageDocs, employeeId, dateKey) {\n  if (!employeeId || !Array.isArray(coverageDocs)) return false;\n  return coverageDocs.some((doc) => {\n    if (!doc || doc.date !== dateKey || ![\"admin\",\"cc\",\"gc\",\"ambulatory\"].includes(trim(doc.rosterType).toLowerCase())) return false;\n    const dayMembers = Array.isArray(doc.onDutyStaffDay) ? doc.onDutyStaffDay : [];\n    const coverageMembers = Array.isArray(doc.coverageStaff) ? doc.coverageStaff : [];\n    return [...dayMembers, ...coverageMembers].some((row) => {\n      if (!sameEmployee(row?.employeeIdNormalized || row?.employeeId, employeeId)) return false;\n      const statedShift = trim(row?.shift).toLowerCase();\n      if (statedShift === \"night\" || statedShift === \"off\") return false;\n      const code = trim(row?.shiftCode);\n      const duty = classifyScheduleCode(code, {rosterType:doc.rosterType});\n      // Do not infer a day from a row's list placement, an unrecognized code,\n      // a six-hour shift, an absence, or a night-shift code.\n      if (duty.recognized !== true || duty.isWorking !== true || duty.shift !== \"day\"\n          || duty.isLeave || duty.isOutOfService || duty.isOrientee\n          || duty.classification === \"short_day\") return false;\n      // Some server-imported coverage entries carry \"admin\" rather than \"day\".\n      // Unlike Chairperson, Acting does NOT require the literal code \"9\";\n      // explicit server-granted delegation and absence checks are still required.\n      return statedShift === \"day\" || statedShift === \"admin\"\n        || (!statedShift && dayMembers.includes(row));\n    });\n  });\n","      && trim(row?.shiftCode).toUpperCase() === \"9\"));\n}\nfunction rosterPresence(coverageDocs, employeeId, dateKey) {\n  if (!employeeId || !Array.isArray(coverageDocs)) return false;\n  return coverageDocs.some((doc) => {\n    if (!doc || doc.date !== dateKey || ![\"admin\",\"cc\",\"gc\",\"ambulatory\"].includes(trim(doc.rosterType).toLowerCase())) return false;\n    return [...(Array.isArray(doc.onDutyStaffDay) ? doc.onDutyStaffDay : []),\n      ...(Array.isArray(doc.coverageStaff) ? doc.coverageStaff : [])].some((row) => {\n      if (!sameEmployee(row?.employeeIdNormalized || row?.employeeId, employeeId)) return false;\n      const shift = trim(row?.shift).toLowerCase();\n      if (shift === \"night\" || shift === \"off\") return false;\n      // A clinic, admin or CC/GC shift may be represented only in coverageStaff.\n      // For those rows the roster exporter must state the DAY shift explicitly.\n      return shift === \"day\" || (shift === \"admin\" && trim(row?.shiftCode).toUpperCase() === \"9\")\n        || (doc.onDutyStaffDay || []).includes(row);\n    });\n  });\n"]]);
function reviewedRoutingSource(bytes) {
 const digest=sha(bytes);
 if(digest===manifest.new[ROUTING_SOURCE]) return bytes;
 assert.equal(digest,ROUTING_RELEASE_SHA,'Unreviewed M13 Acting routing bytes');
 let restored=bytes.toString('utf8');
 for(const [approved,old] of ROUTING_INVERSE_HUNKS) {
  const at=restored.indexOf(approved);
  assert.ok(at>=0 && restored.indexOf(approved,at+approved.length)<0,
   'Approved Acting overlay anchor missing or ambiguous');
  restored=restored.slice(0,at)+old+restored.slice(at+approved.length);
 }
 const original=Buffer.from(restored,'utf8');
 assert.equal(sha(original),manifest.new[ROUTING_SOURCE],
  'Acting overlay does not reconstruct historical approved routing source');
 return original;
}
// M13 Push Exact-ID repair: this is the ONLY admitted dispatcher overlay.
// Byte-perfect inverse reconstruction retains the previous release receipt,
// OneDrive approval and Acting eligibility contract without weakening checks.
const DISPATCHER_SOURCE = 'functions/manpowerOperationalDispatcher.js';
const DISPATCHER_EXACT_SHA = '7B17202620366EA0A4BE128256B43804473C329F076EFF71D9981EE9A329FD7D';
const DISPATCHER_INVERSE_HUNKS = Object.freeze([["async function boundedQuery(tx,query) { return docsOf(await tx.get(query.limit(QUERY_LIMIT+1))); }\n/**\n * Exact identity must come from the verified employee record, not the\n * normalized employee number used by the operational roster and grants.\n * Keep the two IDs distinct: 0007 and 7 represent the same employee for\n * staffing decisions but are NOT interchangeable in UID-bound Push history.\n * There is no extra Firestore read: employees were fetched in this transaction.\n */\nfunction verifiedRecipientExactId(recipient, employee) {\n  if (!recipient || !employee || typeof employee.authUid !== \"string\"\n      || employee.authUid.trim() !== recipient.authUid) return \"\";\n  const source = employee.employeeIdExact || employee.employeeIdRaw || employee.employeeId;\n  if (typeof source !== \"string\" && !(typeof source === \"number\" && Number.isSafeInteger(source))) return \"\";\n  const exact = String(source).trim().normalize(\"NFKC\").replace(/\\s+/g, \"\").toUpperCase();\n  // The current employee ID matches the operational ID; the historical exact\n  // representation may legitimately include leading zeros or different formatting.\n  if (!exact || exact.length > 160\n      || !safety.sameEmployee(employee.employeeIdNormalized || employee.employeeId, recipient.employeeId)) return \"\";\n  return exact;\n}\n", "async function boundedQuery(tx,query) { return docsOf(await tx.get(query.limit(QUERY_LIMIT+1))); }\n"], ["    const resolved = safety.resolveDepartment({config,department,dateKey:requestDate,\n      coverageDocs,events,bookings,grants,employees,principals,now:resolutionNow});\n    if (![\"chairperson\",\"acting\"].includes(resolved.kind)) {\n      recipients[department] = resolved;\n      continue;\n    }\n    // The already verified employee document, UID and principal are the only\n    // source of the exact identifier used by notificationIdentityConsistency.\n    const employee = employees[resolved.employeeDocumentId];\n    const exactId = verifiedRecipientExactId(resolved, employee);\n    recipients[department] = exactId ? {...resolved,employeeIdExact:exactId}\n      : {kind:\"recipient_exact_identity_unverified\",employeeId:null};\n", "    recipients[department] = safety.resolveDepartment({config,department,dateKey:requestDate,\n      coverageDocs,events,bookings,grants,employees,principals,now:resolutionNow});\n"], ["  // Even a direct caller cannot fabricate an Exact ID from a normalized roster ID.\n  // The verified employee record is required for every new M13 Push binding.\n  if (typeof recipient.employeeIdExact !== \"string\" || !recipient.employeeIdExact.trim()\n      || recipient.employeeIdExact.length > 160) {\n    return {id,document:null};\n  }\n  return {id,document:buildNotificationDocument({admin,notificationId:id,eventKey,\n    recipientEmployeeId:recipient.employeeId,type:\"manpower_needed\",title,body,pushBody:body,\n", "  return {id,document:buildNotificationDocument({admin,notificationId:id,eventKey,\n    recipientEmployeeId:recipient.employeeId,type:\"manpower_needed\",title,body,pushBody:body,\n"], ["      recipientEmployeeIdExact:recipient.employeeIdExact,recipientIdentitySchemaVersion:2,\n", "      recipientEmployeeIdExact:recipient.employeeId,recipientIdentitySchemaVersion:2,\n"], ["module.exports = {QUERY_LIMIT,COVERAGE_GROUPS,REQUEST_TITLES,docsOf,verifiedRecipientExactId,\n  loadDispatchAuthority,requestDocument,notificationForRequest,issueRequests};\n", "module.exports = {QUERY_LIMIT,COVERAGE_GROUPS,REQUEST_TITLES,docsOf,\n  loadDispatchAuthority,requestDocument,notificationForRequest,issueRequests};\n"]]);
// Patch 01+02 direct-entry overlay: require the exact new source digest,
// reverse ONLY the seven approved lines, then prove the already reviewed
// historical Exact-ID dispatcher is reconstructed before its own M13 inverse.
// Do not modify M13 source manifests or accept a generalized hash rebase.
const DISPATCHER_DIRECT_ENTRY_SHA = 'AEF7582098B963C2DCD17023DAC44A9968586FAF253A42452319F9CF5CE1ECEE';
const DISPATCHER_DIRECT_ENTRY_INSERT = "      const priorDirect=await tx.get(db.collection(\"manpowerNeededDirectEntries\").doc(slot.target.id));\n      if (priorDirect.exists) {\n        // Direct submission can precede the scheduled notification. Never\n        // create a redundant request when a protected direct record exists.\n        results.push({targetId:slot.target.id,state:\"direct_response_exists\"});\n        continue;\n      }\n";
function reviewedDispatcherSource(bytes) {
  let digest=sha(bytes);
  if(digest===DISPATCHER_DIRECT_ENTRY_SHA){
    const current=bytes.toString('utf8');
    assert.equal(current.split(DISPATCHER_DIRECT_ENTRY_INSERT).length,2,
      'Direct-entry dispatcher hunk is missing or duplicated');
    bytes=Buffer.from(current.replace(DISPATCHER_DIRECT_ENTRY_INSERT,''),'utf8');
    digest=sha(bytes);
    assert.equal(digest,DISPATCHER_EXACT_SHA,
      'Direct-entry dispatcher overlay does not reconstruct approved Exact-ID source');
  }
  if(digest===manifest.new[DISPATCHER_SOURCE])return bytes;
  assert.equal(digest,DISPATCHER_EXACT_SHA,'Unreviewed M13 Push dispatcher bytes');
  let restored=bytes.toString('utf8');
  for(const [approved,old] of DISPATCHER_INVERSE_HUNKS){
    const at=restored.indexOf(approved);
    assert.ok(at>=0 && restored.indexOf(approved,at+approved.length)<0,
      'Push Exact-ID overlay anchor missing or ambiguous');
    restored=restored.slice(0,at)+old+restored.slice(at+approved.length);
  }
  const historical=Buffer.from(restored,'utf8');
  assert.equal(sha(historical),manifest.new[DISPATCHER_SOURCE],
    'Push overlay cannot reconstruct historical approved dispatcher');
  return historical;
}
// Dashboard Needs R2: exact, invertible clinics read-model overlay. The M13
// source manifest is historical evidence and MUST NOT be rewritten. This
// review layer accepts only the SHA-pinned Clinics implementation and proves
// that reversing precisely the reviewed hunks recovers original M13 bytes.
const READ_MODEL_SOURCE = 'functions/manpowerOperationalReadModel.js';
const READ_MODEL_CLINICS_SHA = '8D42DC878C37B4B7F74E757967383C91CDEFF1E538F528F55E7A441D139C74F9';
const READ_MODEL_VIEWER_SHA = 'FCA7B85A92BA0E4F46AF0332CAD6AE22887B63447482DBE5A7A24BE7AF51DAFB';
// New review layer: reverse only the bounded Dashboard-read authority delta,
// then let the immutable M13/Clinics inverse reconstruct the historical source.
const READ_MODEL_VIEWER_INVERSE_HUNKS = Object.freeze([
  [
    "const {principalHasCurrentAccess} = require(\"./employeeDirectoryRead\");\nconst {canonicalEmployeeId,evaluateEmployeeAccess,todayIsoRiyadh} = require(\"./employeeIdentity\");\nconst {resolveActingSupervisorEffectiveAccess} = require(\"./actingSupervisorAccess\");\nconst roleAliases = require(\"./shared/roleAliases.json\");\n",
    "const {principalHasCurrentAccess} = require(\"./employeeDirectoryRead\");\n"
  ],
  [
    "/** Read authority is identical to the live Dashboard role boundary.\n * Never grant mutation, request response, roster export or Acting role rights.\n * The verified principal's exact employeeDocumentId avoids a new collection\n * query and preserves the reviewed 75-query Firestore surface.\n */\nfunction dashboardViewerRole(rawRole) {\n  const key=String(rawRole||\"\").trim().toLowerCase().replace(/[^a-z0-9]+/g,\"_\").replace(/^_|_$/g,\"\");\n  return Object.keys(roleAliases).find(role=>roleAliases[role].includes(key))||\"\";\n}\nasync function verifiedDashboardViewer({db,principal,uid,now}) {\n  const viewerRole=dashboardViewerRole(principal?.role);\n  if(![\"owner\",\"operation\",\"supervisor\",\"line_manager\",\"employee\"].includes(viewerRole)) return false;\n  const employeeDocumentId=typeof principal?.employeeDocumentId===\"string\" ? principal.employeeDocumentId.trim() : \"\";\n  if(!employeeDocumentId || employeeDocumentId.includes(\"/\") || employeeDocumentId.length>200) return false;\n  const employeeSnap=await db.collection(\"employees\").doc(employeeDocumentId).get();\n  if(!employeeSnap.exists) return false;\n  const employee=employeeSnap.data()||{};\n  if(employee.authUid!==uid || dashboardViewerRole(employee.role)!==viewerRole) return false;\n  try {\n    const id=canonicalEmployeeId(employee.employeeIdNormalized||employee.employeeId);\n    if(!id || canonicalEmployeeId(employee.employeeId)!==id || canonicalEmployeeId(principal.employeeId)!==id) return false;\n    if(!evaluateEmployeeAccess(employee,todayIsoRiyadh(now)).allowed) return false;\n    if(viewerRole!==\"employee\") return true;\n    // Only a current, server-resolved Acting assignment enables this\n    // additional read. Mutation and export scopes are unchanged.\n    return !!(await resolveActingSupervisorEffectiveAccess({db,employeeId:id,\n      employeeName:employee.fullName||employee.employeeName||\"\",now}));\n  } catch { return false; }\n}\n\n",
    ""
  ],
  [
    "  if (!principalHasCurrentAccess(principal,uid,now.getTime())\n    || !(await verifiedDashboardViewer({db,principal,uid,now}))) {\n    const err = new Error(\"permission_denied\");err.code=\"permission_denied\";throw err;\n  }\n",
    "  if (!principalHasCurrentAccess(principal,uid)\n    || ![\"owner\",\"operation\"].includes(String(principal.role || \"\").toLowerCase())) {\n    const err = new Error(\"permission_denied\");err.code=\"permission_denied\";throw err;\n  }\n"
  ]
]);
const READ_MODEL_INVERSE_HUNKS = Object.freeze([
 [
  "const MAX_READ_DOCUMENTS = 11; // principal + 3 Load Stats + 3 attestations + up to 3 NIGHT requests or 1 DAY clinic request.\n",
  "const MAX_READ_DOCUMENTS = 11; // principal + calendar + 3 Load Stats + 3 protected attestations + up to 3 requests.\n"
 ],
 [
  "  });\n}\n\n/**\n * Accepted Clinics staffing need, keyed to the target CLINIC date. The 13:00\n * request was issued on its PREVIOUS certified workday, not target day.\n * Read exactly one protected request document; never derive staffing demand\n * from a notification or a client-owned Load Stats row.\n */\nfunction projectedClinicResponse({target,request,calendar,now}) {\n  const unavailable = Object.freeze({dateKey:target.dateKey,state:\"unresolved\",source:\"none\"});\n  if (!request || request.service !== \"ambulatory_clinics\"\n    || request.dateKey !== target.dateKey || request.shift !== \"CLINIC\"\n    || request.targetId !== target.id || request.schemaVersion !== cycle.REQUEST_SCHEMA\n    || request.serverAuthorized !== true || request.verifiedRecipient !== true\n    || request.state !== \"issued\" || ![\"chairperson\",\"acting\"].includes(request.recipientKind)\n    || typeof request.requestDate !== \"string\" || request.requestDate >= target.dateKey\n    || cycle.workdayForDate(calendar,request.requestDate) !== true\n    || cycle.nextCertifiedClinicDate(calendar,request.requestDate) !== target.dateKey\n    || request.deliverySlot?.dateKey !== request.requestDate\n    || request.deliverySlot?.shift !== \"DAY\") return unavailable;\n  const begin = Date.parse(`${request.requestDate}T13:00:00+03:00`);\n  const end = Date.parse(`${request.requestDate}T16:00:00+03:00`);\n  if (!Number.isFinite(begin) || !Number.isFinite(end)\n    || !Number.isFinite(request.issuedAtMillis)\n    || request.issuedAtMillis < begin || request.issuedAtMillis >= begin + 3600000\n    || request.deadlineAtMillis !== end) return unavailable;\n  const accepted = cycle.extractAcceptedResponse({target,requestDate:request.requestDate,request,now});\n  const parts = accepted?.breakdown;\n  if (!parts || ![parts.PFT,parts.PR,parts.BRONCH].every(\n    value => Number.isSafeInteger(value) && value >= 0)) return unavailable;\n  if (parts.PFT + parts.PR + parts.BRONCH !== accepted.total) return unavailable;\n  return Object.freeze({\n    dateKey:target.dateKey,state:\"ready\",source:\"department_chairperson\",\n    value:accepted.total,\n    breakdown:Object.freeze({PFT:parts.PFT,PR:parts.PR,BRONCH:parts.BRONCH}),\n",
  ""
 ],
 [
  "  // DAY reads may serve a single Clinics target on that calendar date.\n  // NIGHT reads keep their original read budget and unchanged response shape.\n  let clinicNeed;\n  if (slot.shift === \"DAY\") {\n    const target = policy.createTarget({service:\"ambulatory_clinics\",dateKey:slot.dateKey,shift:\"CLINIC\"});\n    const clinicSnapshot = await db.collection(cycle.requestsCollection).doc(target.id).get();\n    const clinicRequest = clinicSnapshot.exists ? clinicSnapshot.data() || {} : null;\n    clinicNeed = projectedClinicResponse({target,request:clinicRequest,calendar,now});\n  }\n",
  ""
 ],
 [
  "    areas,...(clinicNeed ? {clinicNeed} : {})});\n",
  "    areas});\n"
 ],
 [
  "module.exports = {AREA_SERVICE,MAX_READ_DOCUMENTS,cleanDateShift,readPlan,projectedDayWithoutReply,projectedClinicResponse,runRead,createManpowerOperationalReadModelHandler};\n",
  "module.exports = {AREA_SERVICE,MAX_READ_DOCUMENTS,cleanDateShift,readPlan,projectedDayWithoutReply,runRead,createManpowerOperationalReadModelHandler};\n"
 ]
]);
// Premium Patch01+02: only the exact DAY-derived/NIGHT-direct/Clinics-direct
// read-model overlay is accepted here. Its six reviewed replacement hunks
// must reconstruct the byte-pinned previously reviewed Dashboard viewer source
// BEFORE the existing viewer -> Clinics -> M13 history proofs execute.
// Do not revise the M13 receipt or weaken other historical release guards.
const READ_MODEL_DIRECT_ENTRY_SHA = '38EB3904036F2936DD8FCD2EDE1B5F9767417A6C73CCF9202B738016D40FBFF3';
const READ_MODEL_DIRECT_ENTRY_INVERSE_HUNKS = Object.freeze([["const direct = require('./manpowerDirectEntry');\n", ""], ["const MAX_READ_DOCUMENTS = 15; // bounded: DAY 10 exact reads, NIGHT 14 (incl. verified identity).\n", "const MAX_READ_DOCUMENTS = 11; // principal + 3 Load Stats + 3 attestations + up to 3 NIGHT requests or 1 DAY clinic request.\n"], ["  // DAY staffing need is always derived from verified Load Stats. No DAY\n  // Chair documents are fetched or consulted; NIGHT Chair entries remain official.\n  const directDocs = slot.shift === \"NIGHT\"\n    ? await Promise.all(Object.values(AREA_SERVICE).map(service =>\n      db.collection(direct.COLLECTION).doc(policy.createTarget({service,\n        dateKey:slot.dateKey,shift:slot.shift}).id).get())) : [];\n", ""], ["    const officialChairNeed=slot.shift === \"NIGHT\"\n      ? direct.directProjectedNeed({entry:directDocs[i]?.exists\n        ? directDocs[i].data() || {} : null,target,calendar,now}) : null;\n", ""], ["    areas[area] = {...(officialChairNeed || projected),...(hours.valid?{hoursValue:hours.staff}:{})};\n", "    areas[area] = {...projected,...(hours.valid?{hoursValue:hours.staff}:{})};\n"], ["    const directSnap=await db.collection(direct.COLLECTION).doc(target.id).get();\n    const officialClinic=direct.directProjectedNeed({entry:directSnap.exists\n      ? directSnap.data() || {} : null,target,calendar,now});\n    clinicNeed=officialClinic ? {dateKey:target.dateKey,...officialClinic}\n      : projectedClinicResponse({target,request:clinicRequest,calendar,now});\n", "    clinicNeed = projectedClinicResponse({target,request:clinicRequest,calendar,now});\n"]]);
function reviewedDashboardReadModelSource(bytes) {
  let reviewed=bytes;
  if(sha(reviewed)===READ_MODEL_DIRECT_ENTRY_SHA){
    let restored=reviewed.toString('utf8');
    for(const [approved,old] of READ_MODEL_DIRECT_ENTRY_INVERSE_HUNKS){
      const at=restored.indexOf(approved);
      assert.ok(at>=0 && restored.indexOf(approved,at+approved.length)<0,
        'Read-model direct-entry inverse hunk missing or duplicated');
      restored=restored.slice(0,at)+old+restored.slice(at+approved.length);
    }
    reviewed=Buffer.from(restored,'utf8');
    assert.equal(sha(reviewed),READ_MODEL_VIEWER_SHA,
      'Read-model direct-entry overlay cannot reconstruct the exact reviewed Dashboard viewer');
  }
  if(sha(reviewed)===READ_MODEL_VIEWER_SHA){
    let restored=reviewed.toString('utf8');
    for(const [approved,old] of READ_MODEL_VIEWER_INVERSE_HUNKS){
      const at=restored.indexOf(approved);
      assert.ok(at>=0&&restored.indexOf(approved,at+approved.length)<0,
        'Dashboard viewer source inverse hunk missing or ambiguous');
      restored=restored.slice(0,at)+old+restored.slice(at+approved.length);
    }
    reviewed=Buffer.from(restored,'utf8');
    assert.equal(sha(reviewed),READ_MODEL_CLINICS_SHA,
      'Dashboard viewer inverse must reconstruct exact approved Clinics bytes');
  }
  const digest=sha(reviewed);
  if(digest===manifest.new[READ_MODEL_SOURCE])return reviewed;
  assert.equal(manifest.new[READ_MODEL_SOURCE],
    '71A19A6B581E280418B6C8F5C8BA057D494A9537A9F845918BBE5B637C7A06EC',
    'Historical M13 read-model review receipt changed');
  assert.equal(digest, READ_MODEL_CLINICS_SHA,
    'Unreviewed M13 Clinics dashboard read-model bytes');
  let restored=reviewed.toString('utf8');
  for(const [approved,old] of READ_MODEL_INVERSE_HUNKS){
    const at=restored.indexOf(approved);
    assert.ok(at>=0 && restored.indexOf(approved,at+approved.length)<0,
      'Dashboard read-model overlay anchor missing or ambiguous');
    restored=restored.slice(0,at)+old+restored.slice(at+approved.length);
  }
  const historical=Buffer.from(restored,'utf8');
  assert.equal(sha(historical),manifest.new[READ_MODEL_SOURCE],
    'Dashboard overlay cannot reconstruct original M13 reviewed read-model');
  return historical;
}

const P4A_INDEX_SHA='CC1BADA633FAF5A005D3213B91BC0D5069BE22C5477625419127F5CAEF950DD8';
const PRE_P4A_INDEX_SHA='6545700EC78DAD2DFA812FDE3F9A6C6388101F228CCB0D74340120848EA9C8BE';
const P4A_INDEX_INSERTS=Object.freeze(["const historicalAdministrativeClosureReadHandler = require('./historicalAdministrativeClosure')\n  .createAdministrativeClosureReadHandler({\n    db,\n    resolveAuthenticatedEmployee,\n    normalizeRole,\n    canonicalEmployeeId,\n    HttpsError: functions.https.HttpsError,\n  });\n\n","// Phase 4A READ ONLY: server validates immutable source updateTime before\n// reporting an administrative History overlay. No closure writer is exported.\nexports.readShiftEventAdministrativeClosures = functions.https.onCall(async (requestOrData, responseOrContext) => {\n  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);\n  return historicalAdministrativeClosureReadHandler(payload, context);\n});\n\n"]);
function originalPhase4aIndex(bytes){
 bytes=incident.undo('functions/index.js',bytes);
 if(sha(bytes)===PRE_P4A_INDEX_SHA)return bytes;
 assert.equal(sha(bytes),P4A_INDEX_SHA,'Unreviewed Phase4A index source');
 let value=bytes.toString('utf8');
 for(const approved of P4A_INDEX_INSERTS){
  assert.equal(value.split(approved).length,2,'Phase4A index hunk missing/duplicated');
  value=value.replace(approved,'');
 }
 const previous=Buffer.from(value,'utf8');
 assert.equal(sha(previous),PRE_P4A_INDEX_SHA,'Phase4A index inverse failed');
 return previous;
}

function reviewedSource(rel, bytes) {
 rel=normalized(rel);
 if(rel==='functions/index.js')return originalPhase4aIndex(bytes);
 if(rel===READ_MODEL_SOURCE)return reviewedDashboardReadModelSource(bytes);
 if(rel===DISPATCHER_SOURCE)return reviewedDispatcherSource(bytes);
  return rel===ROUTING_SOURCE?reviewedRoutingSource(bytes):bytes;
}

// Premium 01/02 exact historical source compatibility. The two changed backend
// files below remain immutable in the original Node22 corpus. Only the reviewed
// new byte sequence can be inversely reconstructed to its PRE-PATCH byte-pinned
// state. No bypass, broad path exclusion, or weakening of the original Node22 test.
const PREMIUM_NODE22_HISTORICAL_SOURCE = Object.freeze({"functions/manpowerOperationalResponse.js":{"after":"12A4444E1AF400964257AC22053270B392C1395E4FAD3E6CD8732F6AED008EDC","before":"6D05FD9E45009C4185EAD23A52ABF30FAE9DBBCA1D6DE6F8E0E6646F44115BD0","inverse":[["const direct = require(\"./manpowerDirectEntry\");\n",""],["    // A direct Chair submission and a notification reply share the same\n    // authoritative target. Never permit a later Push action to overwrite it.\n    const directSnap = await tx.get(db.collection(direct.COLLECTION).doc(requestId));\n    if (directSnap.exists) {\n      const accepted = direct.visibleEntry(directSnap.data(),target,saved.requestDate,now);\n      if (!accepted) fail(\"direct_entry_conflict\");\n      if (directSnap.data().recipientAuthUid===uid\n          && directSnap.data().recipientEmployeeDocumentId===saved.recipientEmployeeDocumentId\n          && JSON.stringify(cycle.strictResponse(target,accepted.value))===JSON.stringify(value)) {\n        return {ok:true,changed:false,state:\"already_accepted\",requestId};\n      }\n      fail(\"response_already_recorded\");\n    }\n",""],["    try {\n      if (payload?.action === \"direct_status\" || payload?.action === \"direct_submit\") {\n        return await direct.runDirect({db,context,payload,enabled});\n      }\n      return await submitResponse({db,admin,context,payload,enabled});\n    }\n","    try { return await submitResponse({db,admin,context,payload,enabled}); }\n"],["      const category = (payload?.action === \"direct_status\" || payload?.action === \"direct_submit\")\n        ? direct.rejectionCategory(code)\n        : code === \"unauthenticated\" ? \"unauthenticated\"\n","      const category = code === \"unauthenticated\" ? \"unauthenticated\"\n"]]},"functions/traineeAttendance.js":{"after":"3B95FB2CF818357CB0A58F3E1A64780131FC24BC36D5EBE9853475FFD9E15F10","before":"5483D9D70BAE2AE05AD63E876485C4E742D58B077612F8D934121F644D0BC9DB","inverse":[["const { resolveActingSupervisorEffectiveAccess, slotAllowed } = require(\"./actingSupervisorAccess\");\n",""],["    const managementRole = MANAGEMENT_ASSIGNMENT_ROLES.has(currentActor.role);\n    if (!managementRole && (currentActor.role !== \"employee\" || payload?.dashboardAction !== true)) {\n      throw new HttpsError(\"permission-denied\", \"Preceptor assignment requires verified Dashboard authority.\");\n    }\n","    if (!MANAGEMENT_ASSIGNMENT_ROLES.has(currentActor.role)) throw new HttpsError(\"permission-denied\", \"Preceptor assignment requires an operational management role.\");\n"],["    if (!managementRole) {\n      const access = await resolveActingSupervisorEffectiveAccess({\n        db, employeeId: currentActor.employeeId, employeeName: currentActor.name, now: new Date(now()),\n      });\n      if (!slotAllowed(access, {\n        targetDate: dateKey,\n        targetShift: normalizeShift(entry.context.targetShift).toUpperCase(),\n        targetArea: normalizeArea(entry.context.targetArea),\n      })) throw new HttpsError(\"permission-denied\", \"This preceptor assignment is outside the current Acting Supervisor shift.\");\n    }\n",""]]}});
function reviewedPremiumNode22Before(rel,bytes) {
 bytes=incident.undo(rel,bytes);
 const verified = PREMIUM_NODE22_HISTORICAL_SOURCE[rel];
 if(!verified)return bytes;
 const actual=sha(bytes);
 if(actual===verified.before)return bytes;
 assert.equal(actual,verified.after,'Unreviewed Premium backend bytes: '+rel);
 let old=bytes.toString('utf8');
 for(const [current,previous] of verified.inverse){
   assert.ok(current && old.indexOf(current)>=0
     && old.indexOf(current)===old.lastIndexOf(current),
     'Premium inverse anchor missing or ambiguous: '+rel);
   old=old.replace(current,previous);
 }
 const restored=Buffer.from(old,'utf8');
 assert.equal(sha(restored),verified.before,
   'Premium inverse must reconstruct historical exact backend source: '+rel);
 return restored;
}
function before(rel){rel=normalized(rel);assert.ok(Object.hasOwn(manifest.base,rel),'Unknown M13 preimage path: '+rel);
 const data=fs.readFileSync(path.join(ROOT,'scripts/reviewed-m13-preimages',rel.replaceAll('/','__')+'.txt'));
 assert.equal(sha(data),manifest.base[rel],'M13 base preimage tampered: '+rel);return data;}
function original(rel,bytes){rel=normalized(rel);bytes=incident.undo(rel,bytes);if(!Object.hasOwn(manifest.base,rel))return reviewedPremiumNode22Before(rel,bytes);
 assert.equal(sha(reviewedSource(rel,bytes)),manifest.new[rel],'Unreviewed current M13 source: '+rel);
 if(rel==='functions/index.js')verifyOneDriveLink(originalPhase4aIndex(bytes));
 return before(rel);}
// A single new direct-entry implementation was introduced after the M13
// historical baseline. The old corpus receipt must NOT include this file,
// but exclusion is permitted only for its byte-for-byte reviewed source.
// Other unrecognized backend modules still reach the immutable corpus check.
function isAdded(rel){
 rel=normalized(rel);
 if(incident.isAdded(rel))return true;
 if(rel==='functions/manpowerDirectEntry.js'){
  assert.equal(sha(fs.readFileSync(path.join(ROOT,rel))),
   'C7EB264AFD854C454D6C8E60D98720F81E6888778A59A3983FF6F9416CAA2B39',
   'Unreviewed direct-entry backend cannot be omitted from historical Node22 corpus');
  return true;
 }
 return added.has(rel);
}
function historicalDeferred(contract){
 // A read-only R3 snapshot projection, never the active deployment inventory.
 assert.deepEqual(contract.deferredFunctions.map(row=>row.name).sort(),
   ['getManpowerOperationalCoverage','readPublishedSchedulingCalendar']);
 const rows=[...contract.deferredFunctions,...release.onlyNewFunctions.map(metadata=>({
   name:metadata.name,sourceSha256:PROMOTED_DEFERRED_PINS[metadata.name],metadata,
 }))].sort((a,b)=>a.name.localeCompare(b.name,'en'));
 assert.equal(sha(Buffer.from(JSON.stringify(rows))),
   'BA6DA3F606696F48F9FA52DBE6E70B502F440FE682396E420E676D5F0D8A8FA0',
   'Original five deferred R3 source receipts or metadata changed');
 return rows;
}
function verifySource(){assert.deepEqual([...added],['functions/shared/domain/manpowerImportedWorkweek.js','functions/shared/domain/manpowerOneDriveCertificationGate.js']);
 for(const [rel,expected] of Object.entries(manifest.new)){
  const current=fs.readFileSync(path.join(ROOT,rel));
  assert.equal(sha(reviewedSource(rel,current)),expected,'M13 source must match reviewed hash: '+rel);
  if(Object.hasOwn(manifest.base,rel))before(rel);
 }return true;}
function verifyContract(contract){
 assert.equal(contract.projectId,release.projectId);
 assert.equal(release.schemaVersion,1);
 assert.equal(release.originalExpectedFunctionsCount,164);
 assert.equal(release.postReleaseExpectedFunctionsCount,167);
 assert.deepEqual(PROMOTED,release.onlyNewFunctions.map(row=>row.name));
 const all=contract.expectedFunctions;
 assert.equal(all.length,167,'Only 3 M13 exports may be added');
 assert.equal(new Set(all.map(row=>row.name)).size,167);
 const historical=all.filter(row=>!PROMOTED.includes(row.name));
 // v1.0.2 sorts expectedFunctions by name. The previous 164 rows are byte-for-
 // byte identical individually; only array order differs from the R5.1 receipt.
 // Preserve that historical receipt and pin its independently reviewed sorted
 // representation, rather than accepting an arbitrary newly calculated digest.
 assert.equal(release.originalFunctionsJsonSha256,
   '47D37C279D1BCC6ACCBCE0BCADE51CB3379C3A09BE6F4F58FD4DF2A6DAC3D208',
   'Original R5.1 inventory receipt changed');
 const canonicalHistorical=historical.slice().sort((a,b)=>a.name.localeCompare(b.name,'en'));
 assert.equal(sha(Buffer.from(JSON.stringify(canonicalHistorical))),
   '1DDF8A4F82FB1B46E4F85B41600F6D4ECE8196731985A40CE1A65FB1B26D2E3C',
   'The complete previous 164 Functions and metadata changed');
 for(const row of release.onlyNewFunctions){
  assert.deepEqual(all.find(x=>x.name===row.name),row,'M13 promoted Function metadata drift: '+row.name);
 }
 assert.equal(contract.stagedRelease?.activeExpectedCount,164,'Historical R3 snapshot must remain pinned');
 assert.deepEqual(contract.m13OperationalRelease,release,'M13 review-layer changed');
 assert.equal(contract.stagedRelease?.productionRulesApproved,false);
 assert.equal(contract.stagedRelease?.productionOtaApproved,false);
 assert.equal(contract.managementRelease?.operationalDispatchApproved,false,'Historical release approval rewritten');
 assert.equal(contract.coverageClosureRelease?.operationalDispatchApproved,false,'Historical coverage approval rewritten');
 assert.ok(contract.deferredFunctions.every(x=>!PROMOTED.includes(x.name)||x.sourceSha256),'Historical deferred evidence removed');
 historicalDeferred(contract);
 const expectedChecks=['M13 released policy 37','M13 released transaction 22'];
 for(const label of expectedChecks)assert.ok(contract.requiredSmokeChecks.some(x=>x.label===label && x.command==='node'),'Missing M13 live source regression: '+label);
 return historical;
}
module.exports={before,original,reviewedPremiumNode22Before,originalPhase4aIndex,isAdded,historicalDeferred,verifyOneDriveLink,verifySource,verifyContract,PROMOTED,release,sha};
