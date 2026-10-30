'use strict';
// Produces an isolated policy experiment, never a deployable Rules replacement.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),output=path.resolve(process.argv[2]||'');
const downloads=path.resolve(process.env.USERPROFILE||'C:/Users/abdul','Downloads')+path.sep;
if(!process.argv[2]||!output.startsWith(downloads)||!fs.statSync(output).isDirectory())throw Error('Existing external Downloads evidence directory required');
const bytes=fs.readFileSync(path.join(root,'firestore.rules'));
const hash=crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
if(hash!=='FF5BF82F668415EC3B248AF59A7974BF13CDF4751F8CDE901F3F2399349367C0'){
  // The historic transformation must never run twice. A current candidate may
  // only be copied after its exact bytes pass the real allow/deny matrix.
  // This is a local rehearsal receipt, never Production authorization.
  const proofPath=process.env.DUTYSYNC_REVIEWED_RULES_EVIDENCE;
  if(!proofPath||!path.resolve(proofPath).startsWith(downloads))throw Error('Reviewed local Rules baseline drift; matching external Emulator evidence required');
  const proof=JSON.parse(fs.readFileSync(proofPath,'utf8'));
  if(proof.testedRulesSha256!==hash)throw Error('Rules receipt belongs to different source bytes');
  // Apply the same stronger reviewed policy contract as every UI/source gate:
  // full matrix + current bridge + the eight expanded ownership boundaries.
  require('./helpers/scoped-rules-contract.cjs')();
  fs.writeFileSync(path.join(output,'manpower-prospective.rules'),bytes);
  fs.writeFileSync(path.join(output,'rules-rehearsal-receipt.json'),JSON.stringify({sourceSha256:hash,source:'exact_bytes_tested_local_candidate',productionApproved:false},null,2));
  console.log('Copied tested local candidate for isolated rehearsal; no deployment authorization.');
  process.exit(0);
}
let rules=bytes.toString('utf8').replace(/\r\n/g,'\n');
function replace(before,after){if(rules.split(before).length!==2)throw Error('Policy anchor must occur exactly once');rules=rules.replace(before,()=>after);}
replace('    match /employees/{employeeId} {',`    // REHEARSAL ONLY. Remaining wildcard paths are not security-certified.
    function rehearsalAccess() {
      let p = currentAccessPrincipal().data;
      return signedIn() && p.uid == request.auth.uid
        && p.isActive == true && p.accessApproved == true
        && p.get('manuallyDisabled', false) != true
        && (p.get('accessStartsAt', null) == null || request.time >= p.accessStartsAt)
        && (p.get('accessEndsAt', null) == null || request.time < p.accessEndsAt)
        && ((p.get('sourceAccessRequired', true) == false && p.get('legacyAccessAllowed', false) == true)
          || (p.get('sourceAccessRequired', false) == true && p.get('sourceRecordEligible', false) == true));
    }
    function rehearsalScope(employeeId) {
      let p = currentAccessPrincipal().data;
      return rehearsalAccess() && (p.role in ['owner', 'operation']
        || (p.role == 'line_manager'
          && rehearsalManagerContains(p.employeeId, employeeId)));
    }
    function rehearsalManagerContains(managerId, employeeId) {
      let indexPath = /databases/$(database)/documents/employeeAccessScopes/$(managerId);
      return exists(indexPath)
          && get(indexPath).data.get('managedScopeReady', false) == true
          && get(indexPath).data.get('managedEmployeeIds', null) is list
        ? employeeId in get(indexPath).data.managedEmployeeIds
        : managerId in get(/databases/$(database)/documents/employeeAccessScopes/$(employeeId)).data.managerIds;
    }
    function rehearsalNotificationOwner() {
      let p = currentAccessPrincipal().data;
      let uid = resource.data.get('recipientAuthUid', '');
      let documentId = resource.data.get('recipientEmployeeDocumentId', '');
      let exactId = resource.data.get('recipientEmployeeIdExact', '');
      return rehearsalAccess() && (uid == request.auth.uid
        || ((uid == '' || uid == null)
          && (documentId == p.employeeDocumentId
            || ((documentId == '' || documentId == null)
              && (exactId == p.get('employeeIdExact', p.employeeId)
                || ((exactId == '' || exactId == null)
                  && resource.data.get('recipientIdentitySchemaVersion', 1) < 2
                  && resource.data.get('recipientEmployeeId', resource.data.get('userId', '')) == p.employeeId))))));
    }
    function rehearsalLinkedNotification() {
      let d = request.resource.data;
      let source = d.type == 'booking'
        ? getAfter(/databases/$(database)/documents/bookings/$(d.entityId)).data
        : getAfter(/databases/$(database)/documents/requests/$(d.entityId)).data;
      return rehearsalScope(source.employeeId)
        && d.recipientEmployeeId == source.employeeId
        && d.employeeId == source.employeeId && d.userId == source.employeeId
        && d.recipientAuthUid == null && d.recipientEmployeeDocumentId == null
        && d.recipientEmployeeIdExact == '' && d.recipientIdentitySchemaVersion == 1
        && d.entityType == d.type && d.targetType == d.type
        && d.targetId == d.entityId && d.relatedId == d.entityId
        && d.isRead == false && d.read == false && d.hiddenFromAlerts == false
        && d.title is string && d.body is string && d.message == d.body
        && d.createdAt is timestamp
        && ((d.type == 'booking' && d.bookingId == d.entityId && d.requestId == '')
          || (d.type == 'request' && d.requestId == d.entityId && d.bookingId == ''
            && ((source.status == 'Approved' && d.status == 'approved')
              || (source.status == 'Rejected' && d.status == 'rejected'))))
        && d.swapId == '' && d.eventId == '' && d.activityId == '' && d.sessionId == '';
    }
    match /notifications/{notificationId} {
      allow get: if rehearsalNotificationOwner();
      // A LIST must prove the authenticated UID for every possible result.
      // Historical alias queries require the separate migration before release.
      allow list: if rehearsalAccess() && resource.data.recipientAuthUid == request.auth.uid;
      allow update: if rehearsalNotificationOwner()
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['isRead', 'readAt'])
        && request.resource.data.isRead == true;
      // Existing Request/Booking writers retain their source-linked path.
      // getAfter also validates the Booking created in the same client batch.
      allow create: if rehearsalAccess()
        && request.resource.data.type in ['request', 'booking']
        && request.resource.data.keys().hasOnly(['userId', 'employeeId',
          'recipientEmployeeId', 'recipientAuthUid', 'recipientEmployeeDocumentId',
          'recipientEmployeeIdExact', 'recipientIdentitySchemaVersion', 'type',
          'title', 'message', 'body', 'status', 'entityType', 'entityId', 'targetType',
          'targetId', 'targetRoute', 'relatedId', 'requestId', 'bookingId', 'swapId',
          'eventId', 'activityId', 'sessionId', 'read', 'isRead', 'hiddenFromAlerts', 'createdAt'])
        && rehearsalLinkedNotification();
      allow delete: if false;
    }
    match /rosterDailyCoverage/{coverageId} {
      allow read: if rehearsalAccess();
      // Preserve the existing management importer, not employee writes.
      // A client coverage document is still NOT a protected roster attestation.
      allow create, update: if rehearsalAccess()
        && currentAccessPrincipal().data.role in ['owner', 'operation']
        && request.resource.data.date is string
        && request.resource.data.date.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
        && request.resource.data.rosterType in ['admin', 'cc', 'gc', 'ambulatory']
        && coverageId == request.resource.data.date + '_' + request.resource.data.rosterType
        && request.resource.data.summaryHash is string
        && request.resource.data.summaryHash.size() > 0
        && request.resource.data.totalRows is int && request.resource.data.totalRows >= 0
        && request.resource.data.uploadedAt == request.time;
      allow delete: if false;
    }
    match /employees/{employeeId} {`);
replace('    match /settings/{settingId} {', `    match /appControlRuntime/{runtimeId} {
      allow read: if rehearsalAccess() && runtimeId == 'current';
      allow write: if false;
    }
    match /appControlAdvertisements/{advertisementId} {
      allow read: if rehearsalAccess() && resource.data.status == 'published'
        && (resource.data.get('allowedRoles', []).size() == 0
          || 'all' in resource.data.allowedRoles
          || currentAccessPrincipal().data.role in resource.data.allowedRoles);
      allow write: if false;
    }
    match /accessRequests/{requestId} {
      allow read: if rehearsalAccess() && currentAccessPrincipal().data.role == 'owner';
      allow write: if false;
    }
    match /notificationDevices/{document=**} { allow read, write: if false; }
    match /pushDeliveryReceipts/{document=**} { allow read, write: if false; }
    match /broadcasts/{document=**} { allow read, write: if false; }
    match /appControlDrafts/{document=**} { allow read, write: if false; }
    match /appControlPolicyHistory/{document=**} { allow read, write: if false; }
    match /appControlKnownReleases/{document=**} { allow read, write: if false; }
    match /appControlAdvertisementDrafts/{document=**} { allow read, write: if false; }
    match /appControlAdvertisementHistory/{document=**} { allow read, write: if false; }
    match /appControlAuditLogs/{document=**} { allow read, write: if false; }
    match /settings/{settingId} {`);
replace("          || principal.data.role in ['owner', 'operation', 'line_manager']", `          || principal.data.role in ['owner', 'operation']
          || (principal.data.role == 'line_manager'
            && principal.data.employeeId in get(/databases/$(database)/documents/employeeAccessScopes/$(personnelEmployeeId)).data.managerIds)`);
replace("      allow read: if signedIn();\n      allow write: if signedIn() && settingId != 'personnelFile';", `      // Secrets cannot share the employee-readable settings policy.
      allow read: if rehearsalAccess()
        && (settingId != 'oneDriveScheduleSync'
          || currentAccessPrincipal().data.role in ['owner', 'operation']);
      // Only these reviewed legacy operational writers are preserved here.
      // Other settings remain a migration HOLD, not an implicit permission.
      allow create, update: if rehearsalAccess()
        && currentAccessPrincipal().data.role in ['owner', 'operation']
        && settingId in ['coverage', 'loadStatsIdealHours', 'requestPolicy',
          'resource_rcaDirectory', 'resource_leaveCommunication', 'resource_about'];
      allow create: if rehearsalAccess()
        && currentAccessPrincipal().data.role in ['owner', 'operation']
        && settingId == 'oneDriveScheduleSync'
        && request.resource.data.keys().hasOnly(['enabled', 'folderUrl', 'folderName',
          'webhookSecret', 'lastStatus', 'updatedAt', 'updatedBy', 'updatedByName']);
      allow update: if rehearsalAccess()
        && currentAccessPrincipal().data.role in ['owner', 'operation']
        && settingId == 'oneDriveScheduleSync'
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly([
          'enabled', 'folderUrl', 'folderName', 'webhookSecret', 'lastStatus',
          'updatedAt', 'updatedBy', 'updatedByName']);
      allow delete: if false;`);
replace(`    match /bookings/{bookingId} {
      allow read: if signedIn();
      allow create: if signedIn()
        && !request.resource.data.keys().hasAny(['manpowerBookingManaged', 'manpowerDelegationRevision']);
      allow update: if signedIn()
        && !resource.data.keys().hasAny(['manpowerBookingManaged', 'manpowerDelegationRevision'])
        && !request.resource.data.keys().hasAny(['manpowerBookingManaged', 'manpowerDelegationRevision']);
      allow delete: if signedIn()
        && !resource.data.keys().hasAny(['manpowerBookingManaged', 'manpowerDelegationRevision']);
    }`, `    match /bookings/{bookingId} {
      allow read: if rehearsalAccess() && (resource.data.employeeId == currentAccessPrincipal().data.employeeId || rehearsalScope(resource.data.employeeId));
      allow create: if rehearsalScope(request.resource.data.employeeId)
        && !request.resource.data.keys().hasAny(['manpowerBookingManaged', 'manpowerDelegationRevision']);
      allow update: if rehearsalScope(resource.data.employeeId)
        && request.resource.data.employeeId == resource.data.employeeId
        && !resource.data.keys().hasAny(['manpowerBookingManaged', 'manpowerDelegationRevision'])
        && !request.resource.data.keys().hasAny(['manpowerBookingManaged', 'manpowerDelegationRevision']);
      allow delete: if false;
    }`);
replace("        && collectionId != 'bookings'", "        && collectionId != 'bookings'\n        && collectionId != 'notifications'\n        && collectionId != 'rosterDailyCoverage'");
replace("        && collectionId != 'bookings'", `        && collectionId != 'bookings'
        && !(collectionId in ['appControlRuntime', 'appControlAdvertisements',
          'accessRequests', 'notificationDevices', 'pushDeliveryReceipts', 'broadcasts',
          'appControlDrafts', 'appControlPolicyHistory', 'appControlKnownReleases',
          'appControlAdvertisementDrafts', 'appControlAdvertisementHistory', 'appControlAuditLogs'])`);
replace('    match /employees/{employeeId} {', `    function rehearsalManagedOrSelf(employeeId) {
      return rehearsalAccess() && (employeeId == currentAccessPrincipal().data.employeeId
        || rehearsalScope(employeeId));
    }
    function rehearsalOperationalReader() {
      return rehearsalAccess()
        && currentAccessPrincipal().data.role in ['owner', 'operation', 'supervisor'];
    }
    match /requests/{requestId} {
      allow read: if rehearsalManagedOrSelf(resource.data.employeeId);
      allow create: if rehearsalAccess()
        && request.resource.data.employeeId == currentAccessPrincipal().data.employeeId
        && request.resource.data.status == 'Pending'
        && request.resource.data.keys().hasOnly(['requestType', 'type', 'employeeId',
          'employeeName', 'lineManagerId', 'startDate', 'endDate', 'requestedStartDate',
          'requestedEndDate', 'adjustedToOperationalWeek', 'from', 'to', 'totalDays',
          'notes', 'status', 'period', 'periodYear', 'periodLabel', 'createdAt',
          'updatedAt', 'timeline']);
      allow update: if rehearsalAccess()
        && currentAccessPrincipal().data.role in ['owner', 'operation']
        && resource.data.status == 'Pending'
        && request.resource.data.status in ['Approved', 'Rejected']
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly([
          'status', 'decisionBy', 'decisionDate', 'updatedAt', 'timeline']);
      allow delete: if rehearsalAccess() && currentAccessPrincipal().data.role == 'owner';
    }
    match /swaps/{swapId} {
      allow read: if rehearsalOperationalReader()
        || rehearsalManagedOrSelf(resource.data.fromUserId)
        || rehearsalManagedOrSelf(resource.data.toUserId);
      // Current create/respond/finalize paths use authenticated Callables.
      allow write: if false;
    }
    match /employeeRosters/{rosterId} {
      allow read: if rehearsalOperationalReader()
        || rehearsalManagedOrSelf(resource.data.get('employeeIdNormalized', resource.data.get('employeeId', '')));
      allow create, update: if rehearsalAccess()
        && currentAccessPrincipal().data.role in ['owner', 'operation'];
      allow delete: if false;
    }
    match /summaries/{summaryId} {
      allow read: if rehearsalAccess()
        && currentAccessPrincipal().data.role in ['owner', 'operation', 'supervisor', 'line_manager'];
      allow write: if false;
    }
    match /respiratoryDevices/{deviceId} {
      allow read: if rehearsalAccess();
      allow create: if rehearsalAccess() && currentAccessPrincipal().data.role in ['owner', 'operation'];
      allow update: if rehearsalAccess()
        && (currentAccessPrincipal().data.role in ['owner', 'operation']
          || (currentAccessPrincipal().data.role in ['employee', 'supervisor', 'line_manager']
            && request.resource.data.diff(resource.data).affectedKeys().hasOnly([
              'statusId', 'statusName', 'locationId', 'locationName', 'locationType',
              'soiledRoomId', 'soiledRoomName', 'storeId', 'storeName', 'notes',
              'currentCycleId', 'lastClosedCycleId', 'cycleStatus', 'cycleStartedAt',
              'cycleClosedAt', 'assetTag', 'assetTagNormalized', 'searchKey',
              'searchTokens', 'updatedAt', 'updatedByEmployeeId', 'updatedByName'])));
      allow delete: if false;
    }
    match /respiratoryDeviceLogs/{logId} {
      function emptyOr(value, fallback) {
        return value == null || value == '' ? fallback : value;
      }
      function matchesState(summary, device) {
        return summary is map
          && summary.keys().hasOnly(['statusId', 'statusName', 'locationId',
            'locationName', 'soiledRoomId', 'soiledRoomName', 'storeId',
            'storeName', 'locationType', 'cycleId', 'cycleStatus'])
          && summary.statusId == emptyOr(device.get('statusId', null), null)
          && summary.statusName == emptyOr(device.get('statusName', ''), '')
          && summary.locationId == emptyOr(device.get('locationId', null), null)
          && summary.locationName == emptyOr(device.get('locationName', ''), '')
          && summary.soiledRoomId == emptyOr(device.get('soiledRoomId', null), null)
          && summary.soiledRoomName == emptyOr(device.get('soiledRoomName', ''), '')
          && summary.storeId == emptyOr(device.get('storeId', null), null)
          && summary.storeName == emptyOr(device.get('storeName', ''), '')
          && summary.locationType == emptyOr(device.get('locationType', ''), '')
          && summary.cycleId == emptyOr(device.get('currentCycleId', null), null)
          && summary.cycleStatus == emptyOr(device.get('cycleStatus', ''), '');
      }
      allow read: if rehearsalAccess();
      // Audit creation is accepted only with the real atomic device mutation.
      // UI-provided names are never authorization or immutable identity proof.
      allow create: if rehearsalAccess()
        && currentAccessPrincipal().data.role in ['owner', 'operation', 'line_manager', 'supervisor', 'employee']
        && request.resource.data.changedByEmployeeId == currentAccessPrincipal().data.employeeId
        && request.resource.data.changedAt == request.time
        && getAfter(/databases/$(database)/documents/respiratoryDevices/$(request.resource.data.assetTag)).data.updatedAt == request.time
        && getAfter(/databases/$(database)/documents/respiratoryDevices/$(request.resource.data.assetTag)).data.updatedByEmployeeId == currentAccessPrincipal().data.employeeId
        && ((currentAccessPrincipal().data.role in ['owner', 'operation']
            && request.resource.data.action in ['device_create', 'device_master_update', 'device_retired'])
          || (request.resource.data.action in ['cycle_started', 'cycle_completed', 'device_update']
            && matchesState(request.resource.data.before,
              get(/databases/$(database)/documents/respiratoryDevices/$(request.resource.data.assetTag)).data)
            && matchesState(request.resource.data.after,
              getAfter(/databases/$(database)/documents/respiratoryDevices/$(request.resource.data.assetTag)).data)));
      allow update, delete: if false;
    }
    match /employees/{employeeId} {`);
replace(`    match /shiftEvents/{document=**} {
      allow read: if signedIn();
      allow write: if false;
    }`, `    match /shiftEvents/{eventId} {
      allow read: if rehearsalOperationalReader()
        || rehearsalManagedOrSelf(resource.data.get('employeeIdNormalized', resource.data.get('employeeId', '')));
      allow write: if false;
    }`);
replace("        && collectionId != 'bookings'", `        && collectionId != 'bookings'
        && !(collectionId in ['requests', 'swaps', 'employeeRosters', 'summaries',
          'respiratoryDevices', 'respiratoryDeviceLogs'])`);
const target=path.join(output,'manpower-prospective.rules');fs.writeFileSync(target,rules);
const evidence={purpose:'ISOLATED REHEARSAL ONLY - NOT PRODUCTION READY',sourceHash:hash,candidateHash:crypto.createHash('sha256').update(rules).digest('hex').toUpperCase(),
  activeRulesModified:false,knownCompatibilityBlocks:['Mixed UID/employee-ID query authorization','Unreviewed collection wildcard remains','Full legacy roster and settings contract remains uncertified']};
fs.writeFileSync(path.join(output,'prospective-rules-manifest.json'),JSON.stringify(evidence,null,2));
console.log(JSON.stringify(evidence,null,2));
